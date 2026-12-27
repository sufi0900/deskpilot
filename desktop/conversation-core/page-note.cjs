'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const hash = buffer => crypto.createHash('sha256').update(buffer).digest('hex');
const howTo = 'Give me a tab and a destination, for example “Save this tab as a note in my Documents folder.” I’ll read the loaded page, write a UTF-8 note, and check the saved text.';
const pageWords = /\b(?:page|tab|webpage|article)\b/i;
const saveWords = /\b(?:save|export|write|copy|saving)\b/i;

function findHistoryPageNotes(history = []) {
  const list = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m?.role === 'assistant' && m?.execution_receipt?.page_note) {
      list.push({ note: m.execution_receipt.page_note, receipt: m.execution_receipt, text: m.text || '' });
    }
  }
  return list;
}

function extractListedTabNamesFromHistory(history = []) {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m?.role !== 'assistant' || typeof m.text !== 'string') continue;
    const text = m.text;
    // Match "The River and Weather tabs are open." or "The River, Weather, and News tabs are open."
    const sentenceM = /\bThe\s+(.+?)\s+tabs?\s+are\s+open\b/i.exec(text);
    if (sentenceM) {
      const parts = sentenceM[1]
        .split(/\s*(?:,|\band\b)\s*/i)
        .map(s => s.replace(/^the\s+/i, '').trim())
        .filter(Boolean);
      if (parts.length >= 2) return parts;
    }
    // Match numbered/bulleted tab list
    const numbered = [];
    for (const line of text.split(/\r?\n/)) {
      const lm = /^\s*(?:\d+\.|-)\s+(?:\[?[BNW]\d{1,3}\]?\s+)?(.+?)\s*$/.exec(line);
      if (!lm) continue;
      const clean = lm[1]
        .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
        .replace(/\s*\(Saved:[^)]+\)\s*$/i, '')
        .replace(/\s*\(Unsaved[^)]*\)\s*$/i, '')
        .trim();
      if (clean && !/^(?:Window\s+\d+|Tell\s+me|Ask\s+me|Live\s+Vision)/i.test(clean)) numbered.push(clean);
    }
    if (numbered.length >= 2) return numbered;
  }
  return [];
}

function pageNoteIntent(input, history = []) {
  let text = String(input).trim().replace(/[.!?]+$/, '').trim();
  const last = history.filter(m => m.role === 'assistant').at(-1)?.execution_receipt;
  const prior = last?.page_note;
  const allNotes = findHistoryPageNotes(history);
  const savedHistoryNotes = allNotes.map(x => x.note).filter(n => n?.stage === 'saved' && n.path);
  const latestSaved = (prior?.stage === 'saved' ? prior : null) || savedHistoryNotes[0] || null;

  // Hypothetical or negative delete/mutation guard ("What if I said 'delete that note'?", "Do not delete that note")
  if (/^(?:what\s+if|suppose|if\s+i\s+said|do\s+not|don'?t|never)\b[\s\S]*\b(?:delete|remove|erase|overwrite|save)\b/i.test(text)) {
    return {
      kind: 'reply',
      reply: 'That looks like a hypothetical or negative instruction, so I have left all your saved notes and pages untouched.'
    };
  }

  // In a chat with no prior binding, "Do that again" / "Repeat that" must ask what action the user means
  if (/^(?:please\s+)?(?:do\s+(?:that|it)\s+again|repeat\s+that|run\s+that\s+again)$/i.test(text)) {
    if (latestSaved) return { kind: 'receipt', saved: latestSaved };
    const hasAnyBinding = history.some(m => m?.role === 'assistant' && m?.execution_receipt?.task_id);
    if (!hasAnyBinding) {
      return {
        kind: 'reply',
        reply: 'This conversation does not have a previous action or target yet. Please tell me which tab or note you would like me to work with.'
      };
    }
  }

  if (prior?.stage === 'choose' && /^(?:option\s+)?[1-6]$/i.test(text)) {
    const choice = last.tab_choices?.[Number(text.match(/\d/)[0]) - 1];
    return choice ? {kind:'save', destination:prior.destination, choice} : {kind:'reply', reply:'Please choose one of the listed tab numbers.'};
  }
  if (prior?.stage === 'destination' && !/[?]/.test(input) && /^(?:[a-z]:[\\/]|[a-z][:]?\s+drive$|(?:my )?[\p{L}\d _-]+ folder$|workspace$)/iu.test(text)) {
    return {kind:'save', destination:text, query:prior.query};
  }
  if (latestSaved && /^(?:retry|try again|do it again)$/i.test(text)) {
    return {kind:'receipt', saved: latestSaved};
  }
  if (latestSaved && /^(?:what (?:did (?:it|the (?:page|author|article)) say|was (?:in )?(?:the|its) last paragraph)|(?:show|read|quote)(?: me)? (?:the|its) (?:last|final) (?:line|paragraph))/i.test(text) && /\b(?:end|last|final)\b/i.test(text)) {
    return {kind:'ending', saved: latestSaved};
  }

  // Skill 3 (Phase 2): Read a selected saved note cleanly without repeating any save
  const readNoteMatch = /^(?:(?:please|can (?:you|u)|could you)\s+)*(?:read|open|show|review|quote|check)(?:\s+me)?\s+(?:the\s+|my\s+|that\s+)?(?:(first|second|latest|last|previous|other|saved)\s+)?(?:(.+?)\s+)?saved\s+note(?:\s+(?:for|about|from|titled)\s+["“]?(.+?)["”]?)?$/i.exec(text)
    || /^(?:(?:please|can (?:you|u)|could you)\s+)*(?:read|show|review|quote)(?:\s+me)?\s+(?:the\s+|my\s+|that\s+)?(?:(first|second|latest|last|previous|other)\s+)?note(?:\s+(?:for|about|from|titled|we\s+saved)\s+["“]?(.+?)["”]?)?$/i.exec(text);
  if (readNoteMatch && savedHistoryNotes.length > 0 && !/\b(?:save|export|write|create|make)\b/i.test(text)) {
    const ord = String(readNoteMatch[1] || '').toLowerCase();
    const rawName = String(readNoteMatch[3] || readNoteMatch[2] || '').replace(/^["“]|["”]$/g, '').trim();
    const chronological = [...savedHistoryNotes].reverse();
    let targetNote = latestSaved;
    if (ord === 'first' && chronological[0]) targetNote = chronological[0];
    else if (ord === 'second' && chronological[1]) targetNote = chronological[1];
    else if ((ord === 'other' || ord === 'previous') && savedHistoryNotes.length >= 2) targetNote = savedHistoryNotes[1];
    else if (rawName && !/^(?:saved|the|my|that|this)$/i.test(rawName)) {
      const byTitle = savedHistoryNotes.find(n =>
        String(n.title || '').toLowerCase().includes(rawName.toLowerCase()) ||
        String(n.path || '').toLowerCase().includes(rawName.toLowerCase())
      );
      if (byTitle) targetNote = byTitle;
    }
    if (targetNote) return { kind: 'read_note', saved: targetNote };
  }

  // Phase 2 Deictic Cross-Turn Resolution: "Save the other one there too" / "Save the other tab there too"
  const otherThereMatch = /^(?:(?:please|go ahead and|can (?:you|u))\s+)*(?:save|export|copy|write)\s+(?:the\s+)?other\s+(?:one|tab|page|article)(?:\s+(?:there|in\s+(?:that|the\s+same)\s+folder|to\s+the\s+same\s+(?:folder|place|drive)|in\s+(?:my\s+)?([\p{L}\d _-]+\s+folder|[a-z]:[\\/][^\s]+|[a-z][:]?\s+drive)))?(?:\s+(?:too|as\s+well|also))?$/iu.exec(text);
  if (otherThereMatch) {
    const explicitDest = otherThereMatch[1] ? otherThereMatch[1].trim() : '';
    const inheritedDest = explicitDest || latestSaved?.destination || (latestSaved?.path ? path.dirname(path.dirname(latestSaved.path)) : '');
    const listedTabs = extractListedTabNamesFromHistory(history);
    const savedTitles = new Set(savedHistoryNotes.map(n => String(n.title || '').toLowerCase()));
    const remaining = listedTabs.filter(t => {
      const low = t.toLowerCase();
      for (const st of savedTitles) {
        if (st && (st.includes(low) || low.includes(st))) return false;
      }
      return true;
    });
    if (!inheritedDest) {
      return { kind: 'reply', reply: 'Which folder or drive should I save that tab in?' };
    }
    if (remaining.length === 1) {
      return { kind: 'save', query: remaining[0], destination: inheritedDest };
    }
    if (remaining.length > 1) {
      return { kind: 'reply', reply: `I see multiple other open tabs (${remaining.join(', ')}). Which one should I save to ${inheritedDest}?` };
    }
    return { kind: 'reply', reply: 'Which other tab would you like me to save?' };
  }

  // Bare pronouns can inherit a page only from a direct offer in this chat.
  if (prior?.stage === 'offered') {
    text=text.replace(/^(?:(?:yes[, ]*|go ahead and |please )*)(save|copy|export) (?:it|this page|this tab)\b/i,'$1 this page');
    if (/^(?:yes|go ahead)$/i.test(text)) text='save this page';
  }
  // Support "there" / "in the same folder" for destination inheritance on normal save commands
  if (latestSaved && /\b(?:save|export|copy|write)\b/i.test(text) && /\b(?:there(?:\s+too|\s+as\s+well)?|(?:in|to)\s+(?:that|the\s+same)\s+(?:folder|directory|drive))$/i.test(text)) {
    const inheritedDest = latestSaved.destination || (latestSaved.path ? path.dirname(path.dirname(latestSaved.path)) : '');
    if (inheritedDest) {
      text = text.replace(/\b(?:there(?:\s+too|\s+as\s+well)?|(?:in|to)\s+(?:that|the\s+same)\s+(?:folder|directory|drive))$/i, 'in ' + inheritedDest);
    }
  }
  text=text.replace(/^(please )?(?:create|make) (?:a |an? text )?note (?:of|from) /i,'$1save ')
    .replace(/^(please )?save (?:a |a text )?note (?:of|from) /i,'$1save ')
    .replace(/^(please )?(save|copy|export) (?:the )?(?:full |complete )?(?:text|contents?) of /i,'$1$2 ');
  if (!saveWords.test(text) || !pageWords.test(text)) return null;
  if (/\b(?:screenshot|image|bookmark|pdf|video|\.docx)\b/i.test(text)) return null;
  if (/^(?:(?:can|could|would) (?:you|u) (?:tell me|explain) how|how (?:to|do|can|would|should|could)|can (?:i|one)|what if|if|suppose|explain|tell me how|what happens|do not|don.t|never)\b/i.test(text)) {
    if (/^(?:do not|don.t|never)\b/i.test(text)) return {kind:'reply',reply:'Understood. I’ll leave the page as it is.'};
    return {kind:'reply',reply:howTo,context:{stage:'offered'}};
  }
  const command = text.replace(/^(?:(?:please|go ahead and|can (?:you|u)|could you|would you|kindly)\s+)+/i,'');
  if (!/^(?:read|save|export|copy|write)\b/i.test(command)) return null;
  if (/\b(?:do not|don.t|never|without saving|what if)\b/i.test(command)) return {kind:'reply',reply:'I’ll leave the page as it is.'};
  if (/\b(?:and|then)\s+(?!(?:then\s+)?(?:save|export|write|copy)\b)/i.test(command) ||
      /\b(?:tabs|pages|websites)\b/i.test(command)) return null;
  const dest = command.match(/\b(?:in|on|under|into|to)\s+(?:(?:a|its own)\s+(?:separate|new)\s+folder\s+(?:on|in|under)\s+)?(?:the\s+|my\s+)?(.+)$/i);
  const source = dest ? command.slice(0,dest.index).trim() : command;
  const target = source.match(/^(?:read|save|copy|export|write)\s+(?:(?:the|my|this|current|active|open|selected)\s+)*(?:(.+?)\s+)?(?:browser\s+)?(?:tab|webpage|page|article)\b(?:\s+(?:named|titled|called)\s+["“]?(.+?)["”]?)?(?:\s+(?:as\b.*|(?:and|then)\s+(?:then\s+)?(?:save|export|write|copy)\b.*))?$/i);
  if (!target) return null;
  let query = (target[2]||target[1]||'').replace(/^["“]|["”]$/g,'').trim();
  if (/^(?:browser|current browser|active browser)$/i.test(query)) query='';
  if (query.length>200) return {kind:'reply',reply:'Please give me a shorter tab title.'};
  return {kind:'save',query,destination:dest?.[1]?.replace(/^["“]|["”]$/g,'').trim().replace(/\s+(?:too|as\s+well|also)$/i,'').trim()||''};
}

function destinationPath(value, catalog) {
  const name = value.trim().replace(/^my\s+/i,'').replace(/^folder\s+(?=[A-Za-z]:[\\/])/i,'');
  const roots = (catalog?.roots || []).filter(row=>row.enabled && row.exists).map(row=>row.path);
  const drive = /^(?:drive\s+([a-z])|([a-z]):?\s+drive|([a-z]):)$/i.exec(name);
  let destination;
  if (drive) {
    if (process.platform!=='win32') throw Error('The requested Windows drive is unavailable.');
    destination=(drive[1]||drive[2]||drive[3]).toUpperCase()+':\\';
  } else if (path.isAbsolute(name)) destination=name;
  else if (/^(?:the )?workspace(?: folder)?$/i.test(name)) destination=catalog?.workspace;
  else {
    const label=name.replace(/\s+folder$/i,'').toLowerCase();
    const matches=roots.filter(root=>path.basename(root).toLowerCase()===label);
    if(matches.length===1) destination=matches[0];
  }
  if (!destination || !path.isAbsolute(destination)) throw Error('Please give me an existing folder’s full path, a drive letter, or an enabled folder name.');
  if (name.split(/[\\/]/).includes('..') || /[\r\n\0]/.test(destination) || (process.platform==='win32' && (!/^[a-z]:\\/i.test(destination)||destination.slice(2).includes(':')))) throw Error('Please use a local folder path.');
  const blocked = /^(?:windows|program files(?: \(x86\))?|appdata|\.ssh|\.aws|\.config)$/i;
  if(destination.split(/[\\/]/).some(part=>blocked.test(part))) throw Error('Please choose a personal folder for the note.');
  if (!fs.existsSync(destination)||!fs.statSync(destination).isDirectory()) throw Error('The requested destination folder or drive is unavailable.');
  if (path.relative(path.resolve(destination),fs.realpathSync.native(destination))!=='') throw Error('Please choose the real folder path instead of a linked folder.');
  return destination;
}

function writeVerified(file, bytes) {
  const fd=fs.openSync(file,'wx');
  try {
    try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    const actual=fs.readFileSync(file);
    if(!actual.equals(bytes)) throw Error('The saved file did not match its source.');
    return {verified:true,path:file,filename:path.basename(file),bytes:actual.length,sha256:hash(actual),format:'txt'};
  } catch (error) {
    fs.rmSync(file,{force:true});
    throw error;
  }
}

async function handlePageNote(action, request, signal) {
  if (action.kind==='reply') return {reply:action.reply,context:action.context};
  if (action.kind==='receipt') return {reply:'The note is already saved at '+action.saved.path, context:action.saved};
  if (action.kind==='ending') {
    const bytes=fs.readFileSync(action.saved.path);
    if(hash(bytes)!==action.saved.sha256) return {reply:'The saved note has changed. Please specify the file you want me to read.'};
    const last=bytes.toString('utf8').trim().split(/\r?\n/).filter(Boolean).at(-1);
    return {reply:'The saved page ends with:\n\n'+last.slice(-900),context:action.saved};
  }
  if (action.kind==='read_note') {
    if (!action.saved?.path || !fs.existsSync(action.saved.path)) {
      return {reply:'I could not find that saved note file on disk.'};
    }
    const bytes=fs.readFileSync(action.saved.path);
    if (action.saved.sha256 && hash(bytes)!==action.saved.sha256) {
      return {reply:'The saved note has changed on disk since it was verified. Please specify the file you want me to read.'};
    }
    const content=bytes.toString('utf8').trim();
    const lines=content.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
    const firstLine=lines[0]||'';
    const lastLine=lines.at(-1)||'';
    const preview=content.length<=900 ? content : `${firstLine}\n...\n${lastLine}`;
    return {
      reply:`Here is the verified saved note for **${action.saved.title||'Page'}** (\`${action.saved.path}\`, ${bytes.length} bytes):\n\n${preview}`,
      context:action.saved
    };
  }
  if (!action.destination) return {reply:'Which drive or folder should I save the note in?',context:{stage:'destination',query:action.query||''}};
  const catalog=await request('GET','/folders');
  const destination=destinationPath(action.destination,catalog);
  signal.throwIfAborted();
  const page=await request('POST','/browser/personal-tabs',{operation:'note',query:action.query||'',...(action.choice?{choice:action.choice}:{})});
  signal.throwIfAborted();
  if (!page?.ok) return {reply:page?.summary||'I could not read the selected tab.',choices:page?.tab_choices,context:page?.tab_choices?.length?{stage:'choose',destination}:null};
  if(typeof page.text!=='string'||!page.text.trim()||hash(Buffer.from(page.text))!==page.sha256) throw Error('The full page text did not pass verification.');
  const label=String(page.title||'Page').normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu,' ').trim().slice(0,60)||'Page';
  const folder=fs.mkdtempSync(path.join(destination,'Page - '+label+' - '));
  let artifact;
  try {artifact={...writeVerified(path.join(folder,'note.txt'),Buffer.from(page.text,'utf8')),kind:'page_note',title:label};}
  catch(error){fs.rmdirSync(folder);throw error;}
  const links=require('./continuous-vision-engine.cjs').buildClickableOpenLinksMarkdown(artifact.path);
  return {artifact,reply:'Saved the loaded text of **'+label+'** and verified it against the page.\n\n'+links,
    context:{stage:'saved',path:artifact.path,sha256:artifact.sha256,title:label,url:page.url||'',destination}};
}
module.exports={pageNoteIntent,handlePageNote,writeVerified};
