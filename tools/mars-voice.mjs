// MARS's voice, recorded once (Orbit 4.9). Run by .github/workflows/mars-voice.yml when voice/request.json changes;
// the key comes from the repo secret ELEVENLABS_API_KEY and is never written anywhere.
//   {"mode":"samples"}                      -> voice/samples/<n>-<name>.mp3 + index.json: ElevenLabs' built-in American men
//   {"mode":"record","voice":"<voice id>"}  -> Web/voice/<clip>.mp3 for every line in Web/mars-lines.js (existing files kept)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) { console.error('No ELEVENLABS_API_KEY secret.'); process.exit(1); }
const req = JSON.parse(fs.readFileSync('voice/request.json', 'utf8'));
const API = 'https://api.elevenlabs.io/v1';
const model = req.model || 'eleven_multilingual_v2';
const settings = { stability: 0.4, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true, speed: 1.0, ...(req.settings || {}) };

async function tts(voice, text, out) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const r = await fetch(`${API}/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: model, voice_settings: settings }),
    });
    if (r.ok) { fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); return; }
    const body = await r.text();
    console.error(`TTS ${r.status} for ${path.basename(out)}: ${body.slice(0, 300)}`);
    if (r.status === 401 || r.status === 402 || r.status === 403) process.exit(1);   // bad key / out of credits: stop
    await new Promise(res => setTimeout(res, 2000 * attempt));
  }
  throw new Error('gave up on ' + out);
}

if (req.mode === 'samples') {
  const r = await fetch(`${API}/voices`, { headers: { 'xi-api-key': KEY } });
  if (!r.ok) { console.error('voices', r.status, (await r.text()).slice(0, 300)); process.exit(1); }
  const all = (await r.json()).voices || [];
  const us = all.filter(v => v.category === 'premade' && /american/i.test(v.labels?.accent || '') && /^male$/i.test(v.labels?.gender || ''));
  const pick = (req.limit ? us.slice(0, req.limit) : us).slice(0, 8);
  const text = req.text || "Morning. I've already done the hard part. About an hour, three legs, zero filler. You'll probably skip one. I'd like to know which, for science.";
  fs.mkdirSync('voice/samples', { recursive: true });
  const index = [];
  for (const [i, v] of pick.entries()) {
    const file = `${i + 1}-${v.name.split(/\s|-/)[0].toLowerCase()}.mp3`;
    await tts(v.voice_id, text, `voice/samples/${file}`);
    index.push({ n: i + 1, file, name: v.name, id: v.voice_id, labels: v.labels, description: v.description || '' });
    console.log('sample', file, v.name);
  }
  fs.writeFileSync('voice/samples/index.json', JSON.stringify({ model, text, voices: index }, null, 2));
} else if (req.mode === 'record') {
  if (!req.voice) { console.error('record needs "voice"'); process.exit(1); }
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync('Web/mars-lines.js', 'utf8'), ctx);
  const L = ctx.window.MARS_LINES;
  fs.mkdirSync('Web/voice', { recursive: true });
  let made = 0, chars = 0;
  for (const [group, texts] of Object.entries(L)) for (const [i, text] of texts.entries()) {
    const out = `Web/voice/${group}.${i}.mp3`;
    if (fs.existsSync(out) && !req.force) continue;
    await tts(req.voice, text, out);
    made++; chars += text.length;
    console.log('recorded', path.basename(out));
  }
  fs.writeFileSync('Web/voice/voice.json', JSON.stringify({ voice: req.voice, model, settings }, null, 2));
  console.log(`done: ${made} clips, ${chars} characters`);
} else { console.error('unknown mode'); process.exit(1); }
