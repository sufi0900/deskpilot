const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const {
  refineVoiceTranscript,
  chunkTextForStreamingTTS,
  VoiceBargeInController
} = require('../desktop/transcript-refiner.cjs');

const {
  PiperOutput,
  VOICES
} = require('../desktop/piper-output.cjs');

const {
  extractTargetProjectPath,
  extractImportsAndExportsFromSource,
  buildDependencyGraph,
  buildRepoMap,
  buildAstRepoMap,
  applySearchReplacePatch,
  applyMultiFileAtomicPatchTransaction
} = require('../desktop/conversation-core/coding-agent-engine.cjs');

test('Phase 4.1: Sub-80ms Full-Duplex Voice Barge-In Controller & Clause-Boundary TTS Chunker', () => {
  const controller = new VoiceBargeInController({ minSpeechMs: 120, rmsThreshold: 0.015 });
  let cancelledTTS = false;
  const abortCtrl = new AbortController();

  controller.attachTTSPlayback({
    cancel() { cancelledTTS = true; }
  });
  controller.attachAbortController(abortCtrl);
  assert.equal(controller.isAssistantOutputActive(), true);

  // Frame 1: Speech onset at t=1000ms (0ms sustained -> no interrupt yet)
  const r1 = controller.observeVadFrame({ rms: 0.04, isSpeech: true, nowMs: 1000 });
  assert.equal(r1.interrupted, false);

  // Frame 2: Speech sustained at t=1135ms (135ms >= 120ms -> immediate barge-in interrupt!)
  const r2 = controller.observeVadFrame({ rms: 0.045, isSpeech: true, nowMs: 1135 });
  assert.equal(r2.interrupted, true);
  assert.equal(r2.tts_stopped, true);
  assert.equal(r2.llm_aborted, true);
  assert.equal(cancelledTTS, true);
  assert.equal(abortCtrl.signal.aborted, true);
  assert.ok(r2.interrupt_latency_ms < 80, `Expected <80ms barge-in latency, got ${r2.interrupt_latency_ms}ms`);

  // Verify clause-boundary TTS chunker preserves Dr., v3.1.1, Next.js, and 3.5 while splitting long clauses
  const sampleText = 'Dr. Smith upgraded PC Voice Agent v3.1.1 to qwen3.5:9b in Next.js. First, we locked the context window at 4096 tokens; second, we added zero-VRAM 64-bit dHash delta gating — and finally, we verified 100% test stability across all drives.';
  const chunks = chunkTextForStreamingTTS(sampleText, { maxChunkChars: 110 });
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every(c => c.length <= 110), 'All TTS chunks must respect maxChunkChars');
  assert.ok(chunks[0].includes('Dr. Smith') && chunks[0].includes('v3.1.1') && chunks[0].includes('Next.js'));
});

test('Phase 4.2: Canonical Entity & Universal A:–Z: Drive Path TranscriptRefiner', () => {
  const res = refineVoiceTranscript(
    'please open d colon backslash projects on e drive and check page speed insights with qwen 3 point 5 9b in vs code'
  );
  assert.match(res.refined_text, /D:\\projects/);
  assert.match(res.refined_text, /on E:\\ drive/);
  assert.match(res.refined_text, /PageSpeed Insights/);
  assert.match(res.refined_text, /qwen3\.5:9b/);
  assert.match(res.refined_text, /VS Code/);
  assert.deepEqual(res.detected_drives, ['D:', 'E:']);
  assert.equal(res.is_barge_in_stop, false);

  const stopRes = refineVoiceTranscript('Hold on, wait a second');
  assert.equal(stopRes.is_barge_in_stop, true);
});

test('Phase 4.3: Non-Destructive Piper FIFO Queue & Lookahead Double-Buffered SpeechPlayback', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase4-piper-'));
  try {
    fs.mkdirSync(path.join(root, '.piper-venv/bin'), { recursive: true });
    fs.mkdirSync(path.join(root, '.piper-venv/Scripts'), { recursive: true });
    for (const p of ['bin/python', 'Scripts/python.exe']) fs.writeFileSync(path.join(root, '.piper-venv', p), '');
    fs.mkdirSync(path.join(root, 'models/piper'), { recursive: true });
    for (const id of Object.keys(VOICES)) {
      for (const ext of ['.onnx', '.onnx.json']) fs.writeFileSync(path.join(root, 'models/piper', id + ext), 'fixture');
    }

    let spawnCount = 0;
    const spawnMock = () => {
      spawnCount++;
      const c = new EventEmitter();
      c.stdout = new EventEmitter();
      c.stderr = new EventEmitter();
      c.stdin = new EventEmitter();
      c.stdin.write = (text) => {
        const req = JSON.parse(text);
        setTimeout(() => {
          const wav = Buffer.alloc(48);
          wav.write('RIFF');
          wav.write('WAVE', 8);
          c.stdout.emit('data', Buffer.from(JSON.stringify({ id: req.id, audio: wav.toString('base64') }) + '\n'));
        }, 5);
      };
      c.kill = () => {};
      return c;
    };

    const piper = new PiperOutput({ root, dataRoot: root, spawnImpl: spawnMock, timeoutMs: 2000 });
    const [out1, out2] = await Promise.all([
      piper.enqueueSynthesize({ model: 'piper-onnx', voice: 'en_US-lessac-medium', language: 'English', text: 'First sentence.' }),
      piper.enqueueSynthesize({ model: 'piper-onnx', voice: 'en_US-lessac-medium', language: 'English', text: 'Second sentence.' })
    ]);
    assert.equal(out1.audio[0].mime, 'audio/wav');
    assert.equal(out2.audio[0].mime, 'audio/wav');
    assert.equal(spawnCount, 1, 'Non-destructive FIFO queue must reuse the single warm Piper worker without respawning');

    // Test Lookahead Double-Buffering in ui/speech-playback.js
    const audioInstances = [];
    const requests = [];
    const ctx = {
      Uint8Array,
      Blob,
      atob,
      Date,
      setTimeout,
      clearTimeout,
      URL: { createObjectURL: () => `blob:${audioInstances.length}`, revokeObjectURL() {} },
      Audio: class {
        constructor() {
          this.currentTime = 0;
          this.duration = 2;
          audioInstances.push(this);
        }
        async play() {}
        pause() {}
      },
      speechSynthesis: { cancel() {} }
    };
    vm.createContext(ctx);
    const playbackSrc = fs.readFileSync(path.join(__dirname, '..', 'ui', 'speech-playback.js'), 'utf8').replace('export class', 'class') + ';globalThis.Playback=SpeechPlayback;';
    vm.runInContext(playbackSrc, ctx);

    const wav = Buffer.alloc(48);
    wav.write('RIFF');
    wav.write('WAVE', 8);
    const player = new ctx.Playback(async (m, p, b) => {
      requests.push(b.text);
      return { audio: [{ mime: 'audio/wav', data: wav.toString('base64') }] };
    });

    const playPromise = player.play(
      'Sentence one is playing now. Sentence two is prefetched in parallel.',
      { provider: 'piper', prefetchNext: true },
      { onProgress() {} }
    );
    await new Promise(r => setImmediate(r));
    assert.equal(requests.length, 2, 'With prefetchNext: true, segment 2 must be prefetched while segment 1 is playing');
    audioInstances[0].onended();
    await new Promise(r => setImmediate(r));
    audioInstances[1].onended();
    const finalReceipt = await playPromise;
    assert.equal(finalReceipt.status, 'completed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Phase 4.4: mtimeMs-Cached AST & Dependency-Graph Centrality RepoMap + Universal A:–Z: Path Extractor', () => {
  assert.equal(extractTargetProjectPath('Please analyze the repo in G:\\Projects\\pc-agent-v4 right now.'), 'G:\\Projects\\pc-agent-v4');
  assert.equal(extractTargetProjectPath('Fix the bug inside Z:/Workspace/app/server.py'), 'Z:/Workspace/app/server.py');

  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase4-repomap-'));
  try {
    fs.writeFileSync(path.join(tmpRepo, 'core-utils.js'), [
      'export function formatCurrency(val) { return "$" + val; }',
      'export class CoreEngine {}'
    ].join('\n'));
    fs.writeFileSync(path.join(tmpRepo, 'service-a.js'), [
      "import { formatCurrency } from './core-utils.js';",
      'export function runServiceA(x) { return formatCurrency(x); }'
    ].join('\n'));
    fs.writeFileSync(path.join(tmpRepo, 'service-b.js'), [
      "const { formatCurrency } = require('./core-utils.js');",
      'function runServiceB(y) { return formatCurrency(y); }',
      'module.exports = { runServiceB };'
    ].join('\n'));

    const map1 = buildAstRepoMap(tmpRepo, { compactTokenBudget: true, maxTokens: 650 });
    assert.equal(map1.files.length, 3);
    assert.equal(map1.ranked_files[0], 'core-utils.js', 'core-utils.js is imported by 2 files and must rank #1 in centrality');
    assert.equal(map1.dependency_graph.in_degree['core-utils.js'], 2);
    assert.ok(map1.token_estimate <= 650);

    // Second call must hit mtimeMs AST cache
    const map2 = buildAstRepoMap(tmpRepo, { compactTokenBudget: true, maxTokens: 650 });
    assert.equal(map2.cache_hits, 3, 'Unchanged files must hit the mtimeMs AST cache in 0ms');
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('Phase 4.5: Literal-Safe ($) & Uniqueness-Checked Patcher + Multi-File Atomic Rollback Transaction', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase4-patch-'));
  try {
    const fileA = path.join(tmpDir, 'price.cjs');
    const fileB = path.join(tmpDir, 'worker.cjs');

    fs.writeFileSync(fileA, [
      'function renderPrice(amount) {',
      '  return "USD " + amount;',
      '}',
      'module.exports = { renderPrice };'
    ].join('\n'));

    // 1. Verify $& / $' / $$ literal preservation in applySearchReplacePatch
    const dollarPatch = applySearchReplacePatch(fileA, [{
      search: '  return "USD " + amount;',
      replace: '  const pattern = "$& and $\' and $$"; return `${pattern}: $${amount}`;'
    }]);
    assert.equal(dollarPatch.ok, true);
    const updatedA = fs.readFileSync(fileA, 'utf8');
    assert.ok(updatedA.includes('"$& and $\' and $$"'), 'Literal $&, $\', and $$ must not be corrupted by String.prototype.replace');

    // 2. Verify rejectAmbiguous blocks duplicate non-unique search hunks
    fs.writeFileSync(fileB, [
      'const x = 1;',
      'const y = 2;',
      'const x = 1;'
    ].join('\n'));
    const ambigRes = applySearchReplacePatch(fileB, [{ search: 'const x = 1;', replace: 'const x = 99;' }], {
      validateSyntax: false,
      rejectAmbiguous: true
    });
    assert.equal(ambigRes.ok, false);
    assert.match(ambigRes.error, /AMBIGUOUS_SEARCH_BLOCK/);

    // 3. Verify Multi-File Atomic Patch Transaction rolls back ALL files when File 2 fails syntax check
    fs.writeFileSync(fileB, 'function helper() { return 42; }\nmodule.exports = { helper };\n');
    const snapshotA = fs.readFileSync(fileA, 'utf8');
    const snapshotB = fs.readFileSync(fileB, 'utf8');

    const txFail = applyMultiFileAtomicPatchTransaction([
      {
        filePath: fileA,
        blocks: [{ search: 'module.exports = { renderPrice };', replace: 'module.exports = { renderPrice, v: 2 };' }]
      },
      {
        filePath: fileB,
        blocks: [{ search: 'function helper() { return 42; }', replace: 'function helper( {{{ SYNTAX_ERROR' }]
      }
    ]);

    assert.equal(txFail.ok, false);
    assert.equal(txFail.rolled_back, true);
    assert.equal(fs.readFileSync(fileA, 'utf8'), snapshotA, 'File A must be atomically rolled back when File B fails syntax check');
    assert.equal(fs.readFileSync(fileB, 'utf8'), snapshotB, 'File B must be atomically rolled back on syntax failure');

    // 4. Verify valid Multi-File Atomic Patch Transaction commits cleanly across both files
    const txOk = applyMultiFileAtomicPatchTransaction([
      {
        filePath: fileA,
        blocks: [{ search: 'module.exports = { renderPrice };', replace: 'module.exports = { renderPrice, ok: true };' }]
      },
      {
        filePath: fileB,
        blocks: [{ search: 'function helper() { return 42; }', replace: 'function helper() { return 100; }' }]
      }
    ]);
    assert.equal(txOk.ok, true);
    assert.equal(txOk.rolled_back, false);
    assert.equal(txOk.applied_files.length, 2);
    assert.ok(fs.readFileSync(fileA, 'utf8').includes('ok: true'));
    assert.ok(fs.readFileSync(fileB, 'utf8').includes('return 100;'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
