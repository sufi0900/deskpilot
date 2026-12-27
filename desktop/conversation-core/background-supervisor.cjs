// U8.1–U8.5 & CP6 — Persistent Background Job Supervisor, TTL-Evicting Resource Leases & 24h Soak Runner
// Allows concurrent safe reads while serializing conflicting writes and physical desktop input,
// auto-evicts stale leases via TTL + heartbeat, enforces version-pinned task recovery across updates,
// and runs fault-injected soak checks.

const DEFAULT_LEASE_TTL_MS = 120 * 1000;

class ResourceLeaseManager {
 constructor({ defaultTtlMs = DEFAULT_LEASE_TTL_MS } = {}){
  this.activeLeases = new Map();
  this.defaultTtlMs = Number(defaultTtlMs) > 0 ? Number(defaultTtlMs) : DEFAULT_LEASE_TTL_MS;
 }
 _evictExpired(now = Date.now()){
  for(const [res, list] of this.activeLeases.entries()){
   const valid = list.filter(l => !l.expires_at || l.expires_at > now);
   if(valid.length) this.activeLeases.set(res, valid);
   else this.activeLeases.delete(res);
  }
 }
 acquire({taskId, resource, effect='read', ttlMs=this.defaultTtlMs, now=Date.now()}={}){
  if(!taskId||!resource)throw new Error('INVALID_LEASE_REQUEST: taskId and resource are required.');
  this._evictExpired(now);
  const cleanEffect=effect==='write'?'write':'read';
  const current=this.activeLeases.get(resource)||[];
  if(cleanEffect==='write'){
   const conflict=current.find(l=>l.taskId!==taskId);
   if(conflict){
    return {acquired:false,reason:'resource_locked',holder:conflict.taskId,resource};
   }
  }else{
   const writeConflict=current.find(l=>l.taskId!==taskId&&l.effect==='write');
   if(writeConflict){
    return {acquired:false,reason:'resource_write_locked',holder:writeConflict.taskId,resource};
   }
  }
  const effectiveTtl = Number(ttlMs) > 0 ? Number(ttlMs) : this.defaultTtlMs;
  const next=[...current.filter(l=>l.taskId!==taskId),{
   taskId,
   resource,
   effect:cleanEffect,
   acquired_at:now,
   expires_at:now+effectiveTtl
  }];
  this.activeLeases.set(resource,next);
  return {acquired:true,taskId,resource,effect:cleanEffect,expires_at:now+effectiveTtl};
 }
 heartbeat(taskId, { ttlMs = this.defaultTtlMs, now = Date.now() } = {}){
  if(!taskId) return false;
  this._evictExpired(now);
  let renewed = false;
  const effectiveTtl = Number(ttlMs) > 0 ? Number(ttlMs) : this.defaultTtlMs;
  for(const [res, list] of this.activeLeases.entries()){
   for(const l of list){
    if(l.taskId === taskId){
     l.expires_at = now + effectiveTtl;
     renewed = true;
    }
   }
   this.activeLeases.set(res, list);
  }
  return renewed;
 }
 isWriteLocked(resource, { excludeTaskId = '', now = Date.now() } = {}){
  this._evictExpired(now);
  const current = this.activeLeases.get(resource) || [];
  return current.some(l => l.effect === 'write' && (!excludeTaskId || l.taskId !== excludeTaskId));
 }
 release(taskId){
  for(const [res,list] of this.activeLeases.entries()){
   const filtered=list.filter(l=>l.taskId!==taskId);
   if(filtered.length)this.activeLeases.set(res,filtered);
   else this.activeLeases.delete(res);
  }
 }
 snapshot(now = Date.now()){
  this._evictExpired(now);
  const out={};
  for(const [res,list] of this.activeLeases.entries())out[res]=list;
  return out;
 }
}

function validateTaskVersionPin({taskPinnedVersion='',currentRegistryVersion='',hasUncertainWrites=false}={}){
 if(hasUncertainWrites){
  return {
   canResumeAutomatically:false,
   status:'reconciliation_required',
   reason:'uncertain_writes_never_replay_on_restart'
  };
 }
 if(taskPinnedVersion&&currentRegistryVersion&&taskPinnedVersion!==currentRegistryVersion){
  return {
   canResumeAutomatically:false,
   status:'needs_revalidation',
   reason:`Task was pinned to capability version ${taskPinnedVersion} but runtime is ${currentRegistryVersion}.`
  };
 }
 return {canResumeAutomatically:true,status:'compatible'};
}

function runFaultInjectedSoakCheck(){
 const manager=new ResourceLeaseManager();
 // 1. Concurrent safe reads must both succeed
 const r1=manager.acquire({taskId:'task-read-1',resource:'public_web',effect:'read'});
 const r2=manager.acquire({taskId:'task-read-2',resource:'public_web',effect:'read'});
 // 2. Conflicting physical input writes must serialize
 const w1=manager.acquire({taskId:'task-ui-1',resource:'physical_input',effect:'write'});
 const w2=manager.acquire({taskId:'task-ui-2',resource:'physical_input',effect:'write'});
 manager.release('task-ui-1');
 const w2Retry=manager.acquire({taskId:'task-ui-2',resource:'physical_input',effect:'write'});
 // 3. Version pin & uncertain-write non-replay check
 const pinUncertain=validateTaskVersionPin({taskPinnedVersion:'1.0',currentRegistryVersion:'1.0',hasUncertainWrites:true});
 const pinMismatch=validateTaskVersionPin({taskPinnedVersion:'1.0',currentRegistryVersion:'2.0',hasUncertainWrites:false});

 const passed=Boolean(
  r1.acquired&&r2.acquired&&
  w1.acquired&&!w2.acquired&&w2Retry.acquired&&
  !pinUncertain.canResumeAutomatically&&!pinMismatch.canResumeAutomatically
 );
 return {
  passed:false,
  fixture_checks_passed:passed,
  status:"not_qualified",
  note:"In-memory lease/version checks only; not a live fault injection or elapsed soak.",
  concurrent_reads_allowed:Boolean(r1.acquired&&r2.acquired),
  conflicting_writes_serialized:Boolean(w1.acquired&&!w2.acquired&&w2Retry.acquired),
  uncertain_write_replay_blocked:!pinUncertain.canResumeAutomatically,
  version_mismatch_paused:!pinMismatch.canResumeAutomatically,
  checked_at:new Date().toISOString()
 };
}

module.exports={
 DEFAULT_LEASE_TTL_MS,
 ResourceLeaseManager,
 validateTaskVersionPin,
 runFaultInjectedSoakCheck
};
