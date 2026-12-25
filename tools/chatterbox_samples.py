# Free, offline voice samples for MARS with Chatterbox (MIT licence), run by .github/workflows/mars-chatterbox.yml.
# Each sample takes its timbre from a synthetic Kokoro voice in voice/refs (no real person's voice), plus Chatterbox's
# own default voice. Settings come from voice/chatterbox.json.
import json, os, subprocess
import torchaudio as ta
from chatterbox.tts import ChatterboxTTS

cfg = json.load(open("voice/chatterbox.json"))
text = cfg.get("text")
model = ChatterboxTTS.from_pretrained(device="cpu")
os.makedirs("voice/chatterbox", exist_ok=True)
out = []
for i, s in enumerate(cfg["samples"], 1):
    ref = f"voice/refs/{s['ref']}.wav" if s.get("ref") else None
    wav = model.generate(s.get("text", text), audio_prompt_path=ref, exaggeration=s.get("exaggeration", 0.6), cfg_weight=s.get("cfg", 0.4))
    name = f"{i}-{s.get('ref') or 'default'}-x{int(s.get('exaggeration', 0.6) * 100)}"
    ta.save(f"/tmp/{name}.wav", wav, model.sr)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", f"/tmp/{name}.wav", "-b:a", "128k", f"voice/chatterbox/{name}.mp3"], check=True)
    out.append({"n": i, "file": f"{name}.mp3", **s})
    print("made", name, flush=True)
json.dump({"text": text, "samples": out}, open("voice/chatterbox/index.json", "w"), indent=2)
