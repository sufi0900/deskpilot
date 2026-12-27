const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

(async () => {
  // 1. Verify QuietTurnEndpoint ignores stationary post-speech room hiss and completes after 3.5s quiet
  const captureSrc = fs.readFileSync('ui/local-voice-capture.js', 'utf8')
    .replace(/export class (\w+)/g, 'globalThis.$1 = class $1')
    .replace('export async function checkLocalRecognition', 'globalThis.checkLocalRecognition = async function checkLocalRecognition');
  const env = { Blob, Uint8Array, Float32Array, performance: { now: () => 0 } };
  vm.createContext(env);
  vm.runInContext(captureSrc, env);

  const ep = new env.QuietTurnEndpoint(0, { silenceMs: 3500 });
  // Ambient room floor around 0.0002
  for (let t = 50; t <= 500; t += 50) assert.equal(ep.sample(0.0002, t), null);
  // Modulated speech between 550ms and 3000ms
  for (let t = 550; t <= 3000; t += 50) {
    const val = (t / 50) % 3 === 0 ? 0.004 : 0.018;
    assert.equal(ep.sample(val, t), null);
  }
  assert.equal(ep.hadSpeech, true);
  // Post-speech stationary room air slightly above 1.8 * floor (e.g. 0.00045 flat) must NOT reset last speech timestamp
  let endedAt=null;
  for(let t=3050;t<=6700;t+=50){if(ep.sample(.00045,t)==='speech_end'){endedAt=t;break;}}
  assert(endedAt>=6200&&endedAt<=6600,'quiet completion must occur within 3–4 seconds after speech');

  // 2. Verify SpeechOutput preserves scripts and rejects evidence-backed trailing noise and trailing "That's it." hallucinations
  const { SpeechOutput, cleanTranscriptText } = require('../desktop/speech-output.cjs');
  assert.equal(
    cleanTranscriptText('. So கண்yomheka do a proper research , and make a plan.'),
    '. So கண்yomheka do a proper research , and make a plan.'
  );

  const groqOut = new SpeechOutput({
    groq: { key: 'secret' },
    gemini: { key: '' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        text: "Okay, I want to start a new project. This project will convert manual driving car into an automatic remote control car. That's it.",
        segments: [
          { start: 0, end: 25, text: 'Okay, I want to start a new project. This project will convert manual driving car into an automatic remote control car.', no_speech_prob: 0.05, avg_logprob: -0.2 },
          { start: 55, end: 57, text: "That's it.", no_speech_prob: 0.78, avg_logprob: -1.15 },
        ],
      }),
    }),
  });
  const groqRes = await groqOut.transcribe({ bytes: [1, 2, 3], language: 'en' });
  assert.equal(groqRes.needs_repeat, false, 'Trailing 55s hallucination must not trigger needs_repeat on coherent speech');
  assert(!groqRes.text.includes("That's it"), 'Trailing "That\'s it." filler must be stripped');

  // 3. Verify UI & CSS updates in TextConversation.jsx, dist/app.js, and ui/style.css
  const uiSrc = fs.readFileSync('ui/TextConversation.jsx', 'utf8');
  const distSrc = fs.readFileSync('dist/app.js', 'utf8');
  const cssSrc = fs.readFileSync('ui/style.css', 'utf8');

  assert(!uiSrc.includes('Transcribing your complete recording…'), 'Duplicate middle composer spinner removed from TextConversation.jsx');
  assert(!distSrc.includes('Transcribing your complete recording'), 'Duplicate middle composer spinner removed from dist/app.js');
  assert(!uiSrc.includes('liveCall.review&&') && !uiSrc.includes('aria-label="Review captured transcript"'), '0.36.9 removes unified call review form and submission buttons');
  assert(cssSrc.includes('scrollbar-width: none !important'), 'Composer textarea scrollbar hidden in style.css');

  console.log('0.36.2 verification passed: 3.5s quiet endpoint under stationary room air, foreign-script preservation & evidence-backed 55s tail suppression, single-bubble call spinner, removed call review and scrollbar-free composer verified.');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
