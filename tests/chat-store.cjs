const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ChatStore,LEGACY}=require('../desktop/chat-store.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'chat-scope-'));
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from('encrypted:'+s),decryptString:b=>{const s=b.toString();if(!s.startsWith('encrypted:'))throw Error('Bad ciphertext');return s.slice(10);}};
try{
 fs.writeFileSync(path.join(root,'recent-conversation.enc'),safe.encryptString(JSON.stringify([{role:'user',text:'legacy project'}])));
 let s=new ChatStore(root,safe);assert.equal(s.history(LEGACY).messages[0].text,'legacy project');const a=s.create().id;s.activate(a);assert.deepEqual(s.history(a).messages,[]);s.write(a,[{role:'user',text:'private alpha keyword'}]);s.addNote('Shared project fact');const b=s.create().id;s.activate(b);
 // An old component's late flush must target its original chat.
 s.write(a,[{role:'user',text:'late alpha history'}]);assert.deepEqual(s.history(b).messages,[]);assert(!JSON.stringify(s.context()).includes('alpha'));assert(s.context().shared_notes.includes('Shared project fact'));
 s=new ChatStore(root,safe);assert.equal(s.list().active,b);s.activate(a);assert.equal(s.context().recent_owner_messages[0],'late alpha history');s.rename(a,'Research');assert.equal(s.chat(a).title,'Research');assert.throws(()=>s.remove(a),/Switch/);s.remove(b);assert.throws(()=>s.chat(b),/not found/);const id=s.list().notes[0].id;s.removeNote(id);assert.deepEqual(s.context().shared_notes,[]);
 assert.throws(()=>s.write(a,[{role:'system',text:'unsafe'}]),/Invalid/);assert.throws(()=>s.addNote('x'.repeat(301)),/1–300/);assert.throws(()=>new ChatStore(root,{isEncryptionAvailable:()=>false}).list(),/unavailable/);
 console.log('Chat storage: migration, restart, per-chat history, late-write identity, shared-note lifecycle and validation passed.');
}finally{fs.rmSync(root,{recursive:true,force:true});}
