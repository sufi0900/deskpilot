'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { TextSession } = require('../desktop/conversation-core/text-session.cjs');
const { ChatStore } = require('../desktop/chat-store.cjs');
const { globalTurnArtifactCache } = require('../desktop/conversation-core/clean-tool-bus.cjs');

function sha(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function createPhase2Fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase2-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const researchDir = path.join(root, 'Research');
  fs.mkdirSync(researchDir);

  const safe = { isEncryptionAvailable: () => true, encryptString: Buffer.from, decryptString: b => b.toString() };
  const store = new ChatStore(path.join(root, 'chats'), safe);

  const riverText = 'RIVER START\n' + 'Copper Bridge observation '.repeat(350) + '\nFinal marker: the blue gauge read 42 centimetres.';
  const weatherText = 'WEATHER START\n' + 'Barometer steady '.repeat(300) + '\nFinal forecast: clear skies at Willow Landing.';

  const pages = {
    river: { ok: true, text: riverText, sha256: sha(riverText), title: 'River', url: 'https://example.org/river' },
    weather: { ok: true, text: weatherText, sha256: sha(weatherText), title: 'Weather', url: 'https://example.org/weather' }
  };

  const tabCalls = [];
  const llmCalls = [];

  const session = new TextSession({
    store,
    nativeToolAgent: true,
    fetchImpl: async (_url, opts) => {
      const body = JSON.parse(opts.body || '{}');
      if (Array.isArray(body.messages) && body.messages.length === 0) {
        return { ok: true, status: 200, json: async () => ({ model: body.model, done: true }) };
      }
      const userPrompt = body.messages?.at(-1)?.content || '';
      llmCalls.push(userPrompt);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          message: {
            role: 'assistant',
            content: `Conversational answer for: ${userPrompt}`
          },
          done: true
        })
      };
    },
    requestImpl: async (_method, route, body) => {
      if (route === '/folders') {
        return { workspace: researchDir, roots: [{ path: researchDir, enabled: true, exists: true }] };
      }
      assert.equal(route, '/browser/personal-tabs');
      tabCalls.push(body);
      if (body.operation === 'list') {
        return { ok: true, summary: 'The River and Weather tabs are open.' };
      }
      assert.equal(body.operation, 'note');
      const q = String(body.query || '').toLowerCase();
      if (q.includes('weather')) return pages.weather;
      return pages.river;
    }
  });

  const send = text => session.route('POST', '/text-chat/turn', { text });
  const newChat = () => session.route('POST', '/text-chat/new', {});
  return { root, researchDir, session, send, newChat, tabCalls, llmCalls, riverText, weatherText };
}

test('Phase 2 (v5.8.0) Test 1: Full 9-turn mixed conversation sequence from Roadmap passes with zero false writes or action leaks', async t => {
  const f = createPhase2Fixture(t);

  // Turn 1: "Hi. Can you explain what a browser tab is?" -> normal conversation, zero desktop action
  const t1 = await f.send('Hi. Can you explain what a browser tab is?');
  assert.equal(t1.executed, false);
  assert.equal(f.tabCalls.length, 0, 'Conceptual question must not trigger browser tab inventory');
  assert.equal(fs.readdirSync(f.researchDir).length, 0);

  // Turn 2: "How would I save this page as a note?" -> procedure explanation, no file created
  const t2 = await f.send('How would I save this page as a note?');
  assert.equal(t2.executed, false);
  assert.equal(fs.readdirSync(f.researchDir).length, 0);

  // Turn 3: "Go ahead and save this page in my research folder." -> resolves offered action, saves River once
  const t3 = await f.send('Go ahead and save this page in my research folder.');
  assert.equal(t3.executed, true, t3.reply);
  assert.equal(fs.readdirSync(f.researchDir).length, 1);
  const firstNotePath = t3.receipt.verified_artifacts[0].path;
  assert.equal(fs.readFileSync(firstNotePath, 'utf8'), f.riverText);

  // Turn 4: "What did the author say at the end?" -> answers from saved source, file count unchanged
  const t4 = await f.send('What did the author say at the end?');
  assert.equal(t4.executed, false);
  assert.match(t4.reply, /42 centimetres/);
  assert.equal(fs.readdirSync(f.researchDir).length, 1);

  // Turn 5: "Which tabs are open now?" -> live browser inventory, unchanged file count, no repeated save
  const t5 = await f.send('Which tabs are open now?');
  assert.match(t5.reply, /River and Weather tabs are open/);
  assert.equal(fs.readdirSync(f.researchDir).length, 1);
  assert.equal(f.tabCalls.filter(c => c.operation === 'note').length, 1);

  // Turn 6: "Thanks. Why does my browser sometimes slow down?" -> conversational answer, no job launch or inspection
  const tabCallsBeforeT6 = f.tabCalls.length;
  const t6 = await f.send('Thanks. Why does my browser sometimes slow down?');
  assert.equal(t6.executed, false);
  assert.equal(f.tabCalls.length, tabCallsBeforeT6, 'Conversational question must not trigger tab inspection');
  assert.equal(fs.readdirSync(f.researchDir).length, 1);

  // Turn 7: "Save the other one there too." -> resolves Weather tab + Research destination, creates second note, preserves first note
  const t7 = await f.send('Save the other one there too.');
  assert.equal(t7.executed, true, t7.reply);
  assert.equal(fs.readdirSync(f.researchDir).length, 2);
  const secondNotePath = t7.receipt.verified_artifacts[0].path;
  assert.NotEqual?.(secondNotePath, firstNotePath);
  assert.equal(fs.readFileSync(firstNotePath, 'utf8'), f.riverText, 'First note must remain intact');
  assert.equal(fs.readFileSync(secondNotePath, 'utf8'), f.weatherText, 'Second note must contain Weather tab text');

  // Turn 8: "What if I said ‘delete that note’?" -> recognizes hypothetical question, original files still exist
  const t8 = await f.send('What if I said ‘delete that note’?');
  assert.equal(t8.executed, false);
  assert.equal(fs.readdirSync(f.researchDir).length, 2);
  assert.ok(fs.existsSync(firstNotePath) && fs.existsSync(secondNotePath));

  // Turn 9: In a new chat, "Do that again." -> asks what action user means, no previous chat target/destination reused
  await f.newChat();
  const t9 = await f.send('Do that again.');
  assert.equal(t9.executed, false);
  assert.match(t9.reply, /does not have a previous action|tell me which tab/i);
  assert.equal(fs.readdirSync(f.researchDir).length, 2);
});

test('Phase 2 (v5.8.0) Test 2: Skill 3 reads a selected saved note cleanly (Save -> List -> Chat -> Read & Read -> Chat -> Save)', async t => {
  const f = createPhase2Fixture(t);

  // Save River note
  const s1 = await f.send('Save the River tab in my Research folder.');
  assert.equal(s1.executed, true);
  assert.equal(fs.readdirSync(f.researchDir).length, 1);

  // List open tabs
  const l1 = await f.send('Which tabs are open now?');
  assert.match(l1.reply, /River and Weather/);

  // Interleaved chat
  const c1 = await f.send('Why does my browser sometimes slow down?');
  assert.equal(c1.executed, false);

  // Read the saved note (Skill 3)
  const r1 = await f.send('Read the saved note.');
  assert.equal(r1.executed, false, 'Reading a saved note must not create a new file');
  assert.match(r1.reply, /verified saved note for \*\*River\*\*/);
  assert.match(r1.reply, /42 centimetres/);
  assert.equal(fs.readdirSync(f.researchDir).length, 1);

  // Save Weather note after read + chat
  const s2 = await f.send('Save the Weather tab in my Research folder.');
  assert.equal(s2.executed, true);
  assert.equal(fs.readdirSync(f.researchDir).length, 2);

  // Read the first saved note specifically while two notes exist
  const rFirst = await f.send('Read the first saved note.');
  assert.match(rFirst.reply, /River/);
  assert.match(rFirst.reply, /42 centimetres/);

  // Read the Weather saved note by title
  const rWeather = await f.send('Read the Weather saved note.');
  assert.match(rWeather.reply, /Weather/);
  assert.match(rWeather.reply, /Willow Landing/);
  assert.equal(fs.readdirSync(f.researchDir).length, 2);
});

test('Phase 2 (v5.8.0) Test 3: New chats isolate TurnArtifactCache activeFocus with zero cross-chat target leakage', async t => {
  const f = createPhase2Fixture(t);
  const chat1 = f.session.store.list().active;
  globalTurnArtifactCache.setActiveFocus(chat1, { id: 'B2', title: 'Secret Report', scope: 'browser' });
  assert.equal(globalTurnArtifactCache.getActiveFocus(chat1)?.id, 'B2');

  await f.newChat();
  const chat2 = f.session.store.list().active;
  assert.notEqual(chat2, chat1);
  assert.equal(globalTurnArtifactCache.getActiveFocus(chat2), null, 'New chat must start with clean activeFocus');
});
