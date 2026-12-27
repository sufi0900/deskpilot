async function status(){const s=await chrome.storage.local.get(['enabled','control','status','browserName','profileLabel']);document.querySelector('#browser-name').value=s.browserName||'Chrome';document.querySelector('#profile-label').value=s.profileLabel||'';document.querySelector('#enabled').checked=!!s.enabled;document.querySelector('#control').checked=!!s.control;document.querySelector('#status').textContent=s.status||'Sharing off';await siteStatus();}
async function refresh(){await chrome.runtime.sendMessage({type:'refresh'});await status();}
document.querySelector('#enabled').onchange=async e=>{await chrome.storage.local.set({enabled:e.target.checked});await refresh();};
document.querySelector('#refresh').onclick=refresh;status();

document.querySelector('#control').onchange=async e=>{await chrome.storage.local.set({control:e.target.checked});await refresh();};

async function site(){const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab||!/^https?:/.test(tab.url)||tab.incognito)throw Error('Choose a normal website tab.');return new URL(tab.url).origin+'/*';}
document.querySelector('#grant').onclick=async()=>{try{const granted=await chrome.permissions.request({origins:[await site()]});document.querySelector('#status').textContent=granted?'Reading allowed for this website.':'Permission not granted.';await siteStatus();}catch(e){document.querySelector('#status').textContent=e.message;}};
document.querySelector('#revoke').onclick=async()=>{try{await chrome.tabs.create({url:'chrome://extensions/?id='+chrome.runtime.id});document.querySelector('#status').textContent='Use Chrome site-access controls to restrict reading. Website interaction stays independently controlled.';}catch(e){document.querySelector('#status').textContent=e.message;}};

async function interaction(on){try{const pattern=await site(),origin=pattern.slice(0,-2);if(on&&!await chrome.permissions.request({origins:[pattern]}))throw Error('Website permission not granted.');const {interactionSites={}}=await chrome.storage.local.get('interactionSites');if(on)interactionSites[origin]=true;else delete interactionSites[origin];await chrome.storage.local.set({interactionSites});document.querySelector('#status').textContent=on?'Interaction enabled for this website, including future tabs.':'Interaction disabled; reading permission is unchanged.';await siteStatus();}catch(e){document.querySelector('#status').textContent=e.message;}}
document.querySelector('#interact').onclick=()=>interaction(true);
document.querySelector('#no-interact').onclick=()=>interaction(false);

async function siteStatus(){
 try{const pattern=await site(),origin=pattern.slice(0,-2);const {interactionSites={}}=await chrome.storage.local.get('interactionSites');const permitted=await chrome.permissions.contains({origins:[pattern]});const on=!!interactionSites[origin]&&permitted;
 document.querySelector('#interact').disabled=false;document.querySelector('#interact').hidden=on;document.querySelector('#no-interact').hidden=!on;document.querySelector('#grant').disabled=permitted;document.querySelector('#grant').hidden=permitted;document.querySelector('#revoke').disabled=false;document.querySelector('#site-state').textContent=origin+' · '+(on?'Interaction enabled':permitted?'Reading enabled · interaction off':'Access off');
 }catch{document.querySelector('#site-state').textContent='Choose a normal website tab.';document.querySelector('#interact').hidden=false;document.querySelector('#interact').disabled=true;document.querySelector('#no-interact').hidden=true;}
}
chrome.storage.onChanged?.addListener(()=>siteStatus());chrome.permissions.onAdded?.addListener(()=>siteStatus());chrome.permissions.onRemoved?.addListener(()=>siteStatus());

document.querySelector('#save-label').onclick=async()=>{await chrome.storage.local.set({browserName:document.querySelector('#browser-name').value,profileLabel:document.querySelector('#profile-label').value.trim().slice(0,80)});await refresh();};

document.getElementById('capture-access').onclick=async()=>{const granted=await chrome.permissions.request({origins:['<all_urls>']});document.getElementById('status').textContent=granted?'Tab screenshot permission granted.':'Tab screenshot permission was declined.';};
