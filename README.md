# Apni Awaaz · अपनी आवाज़ · మీ గొంతు

**Speech recognition that learns *your* voice.** For Indians whose speech has been changed by a stroke, cerebral palsy, Parkinson's or a brain injury. Standard speech AI was trained on typical speech and mishears them. Apni Awaaz learns from each person's own recordings instead.

Telugu first, 13 Indian languages. Works offline. Runs without any API keys.

**Live:** **https://apniawaaz.duckdns.org**. Pick a language → **Try a sample voice** → tap a recording. No microphone or speech impairment needed.

**Tested on real dysarthric speech** (TORGO database, 6 speakers with cerebral palsy or ALS): taught with two recordings per phrase, the on-device sound model alone recognises **82.8%** of utterances on the first guess, and **94.6%** within the top three, from a 10-phrase vocabulary. When it says "high confidence", it is right 100% of the time. [Full evaluation →](docs/EVALUATION.md)

> Built for the Scaler × Wispr Flow hackathon, *India Runs on Voice*, track **Everyday access for all**, by team **VoIP – Voice of India Protocol**.

---

## Run it (one command)

```bash
docker compose up --build
```

Open **http://localhost:8080**. No keys are needed: the app starts, shows its main screen and works on-device. Cloud features show "key not set".

Without Docker (Node 20+, no `npm install` needed, zero dependencies):

```bash
node server/index.js
```

### Try it in 30 seconds, with a sample voice (no microphone needed)

Most people trying Apni Awaaz do not have a speech impairment, so the repository ships **[`recordings/`](recordings/)**: 270 MP3s of imitated dysarthric speech, covering all 30 phrases in Telugu, Hindi and English with three takes each.

1. Pick **తెలుగు (Telugu)** (or हिंदी / English) → **Try a sample voice**. The app teaches itself the 10 essential phrases from two recordings of each, in about 10 seconds.
2. On the home screen, tap any recording under **Sample voice**. You hear the slurred phrase, then see what standard speech-to-text heard next to what Apni Awaaz understood.

Example with both keys set: the severe Telugu sample of "నాకు నీళ్ళు కావాలి" (I want water) was transcribed by Sarvam as "నార్కిలిన్ కళాయి" (nonsense). The sound model matched it in 15 ms, the LLM agreed, and Apni Awaaz showed **నాకు నీళ్ళు కావాలి**. The whole pipeline took 0.85 s.

You can also play the MP3s from a phone into the computer's microphone, as a real user would speak. [`recordings/README.md`](recordings/README.md) explains how.

### Or type what speech AI heard

Pick Telugu → **Try the demo profile** → open **"No microphone? Type what speech AI heard"** → type `neel kaval`. Apni Awaaz answers **నాకు నీళ్ళు కావాలి (I want water)**. In Hindi, `pani chai` becomes **मुझे पानी चाहिए** rather than "water tea", because this user's history says so.

### Try it with your voice

Pick a language → **Teach my voice** → say 10 everyday phrases your way, twice each. Any sound you can repeat works, even "aaa" for water. Then press the big button and speak. The microphone needs Chrome or Edge on `http://localhost` or `https://`.

### Or with recordings

Every teach screen and the home screen have **Use a recording**: teach or test from audio files (WAV, MP3, M4A, OGG/Opus), for example WhatsApp voice notes of the person.

---

## The problem

India is moving everyday life onto voice: UPI voice payments, IVR helplines, voice search, WhatsApp voice typing. Every one of these systems assumes typical speech. About 2 million Indians live with a speech disability (Census 2011), and stroke alone leaves many more with slurred speech (dysarthria) or aphasia. Their families understand them because they have *learned their voice*. Machines have not, so these people get locked out a second time.

Existing help is English-only, Hindi-only, a separate hardware device, or a picture board that makes people tap slowly through symbols, which is hard when stroke or cerebral palsy also affects the hands.

## How it works

```mermaid
flowchart LR
    A[User speaks] --> B[Trim silence + quality check]
    B --> C[Sound model: MFCC + DTW vs. own recordings]
    B --> D[Speech-to-text: Sarvam / Whisper / browser]
    D --> E[Text match vs. what AI heard in the past]
    C & E --> F[LLM: what did they mean? optional]
    C & E & F --> G[Fusion: ranked guesses + confidence]
    G --> H{Confirm by voice or tap}
    H -- yes --> I[Speak aloud · WhatsApp · Call family]
    H -- yes --> J[Learn: add to profile]
```

| Engine | Where | Key needed | What it does |
|---|---|---|---|
| **Personal sound model** | on-device | none | MFCC features + Dynamic Time Warping against *this user's* recordings. Handles slow, slurred or non-word speech. Works offline and matches in milliseconds. |
| **Speech history** | on-device | none | Compares what speech AI hears now with what it heard in the past when this user said each phrase. Their recognition errors repeat, so old errors become a map. Cross-script (one transliterator covers 9 Indic scripts). |
| Speech-to-text | cloud / browser | optional | Sarvam `saaras` (Indian languages, code-mixing), Groq Whisper, or the browser's free recognizer. Personal words are sent as key terms. |
| Meaning (LLM) | cloud | optional | Groq LLM reads the transcripts, sound candidates and personal history, and suggests what was meant. It never acts by itself. |
| Voice | cloud / device | optional | Sarvam `bulbul` voice in 11 languages, cached for offline use; otherwise the phone's own voice. |

Nothing is ever sent or spoken on a guess: the user confirms with "avunu" / "haan" / "yes" (matched against their own recording of yes and no) or a tap. Every confirmation becomes a new training example, so accuracy grows with use.

### Features

- **Teach from recordings**: WhatsApp voice notes or any audio file can teach a phrase or be recognised, useful when speaking on cue is tiring.
- **Teach my voice**: 30 everyday phrases (10 essentials first), native script + romanised + meaning, in Telugu, Hindi and English; 10 essentials each in Tamil, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Odia, Assamese and Urdu. Add any custom phrase.
- **"Standard AI heard" vs "Apni Awaaz understood"**, side by side, on every guess.
- **Confidence meter** and alternatives; *None of these* opens the phrase picker.
- **Emergency phrases** (pain, fall, can't breathe, chest pain) show red **Call family** and **112** buttons.
- **Speak aloud, WhatsApp, Call family, Copy** for every confirmed sentence.
- **Quick phrases** for bad days: pinned and most-used first.
- **Progress**: first-guess accuracy over time, standard speech-to-text vs personal model vs Apni Awaaz, and a leave-one-out **self-test** that shows which phrases sound alike in your voice.
- **Family mode**: review sentences the app could not understand, play them, and label them in one tap (which trains the profile); personal words (names, places, medicines); backup and restore.
- **Noise, loudness, silence and length checks** with spoken guidance ("Too noisy, hold the phone closer"). Thresholds are tuned on real dysarthric recordings, so short words and slightly clipped phone audio are not wrongly rejected.
- **Honest confidence**: calibrated on real data; near-zero confidence shows "not sure yet" and the phrase list, never a wild guess.
- **Works in real rooms**: the phrase is separated from room sounds around it, long pauses inside a phrase do not stop it matching, and the browser's voice filters (built for typical speech) are off by default. Settings lets you choose the microphone (a headset or plug-in mic).
- **Privacy**: the microphone closes 20 s after use, or immediately when the app is hidden.
- **PWA**: installable, works offline (sound model, quick phrases and cached voices).
- **Accessible**: huge buttons, high contrast, light and dark themes, one-handed use, screen-reader labels.

## Optional keys

Copy `.env.example` to `.env` and fill in either key. **Never commit `.env`.**

```env
SARVAM_API_KEY=   # Sarvam speech-to-text + voice   (dashboard.sarvam.ai)
GROQ_API_KEY=     # Whisper + LLM understanding     (console.groq.com)
```

Docker Compose reads `.env` automatically. Without Docker, `node server/index.js` loads it too. Model ids can be overridden (see `.env.example`); the LLM call falls back through a list of models, so a retired model id never breaks the app.

## What it depends on, and what happens if it fails

| Dependency | If it gets costly or goes down |
|---|---|
| Sarvam STT / TTS | Whisper or browser speech-to-text, and the phone's own voice. |
| Groq Whisper / LLM | Fusion simply drops that engine; sound model + history still decide. |
| Browser speech recognition | Sound model + history only. |
| Internet | Offline mode: sound model, quick phrases and cached voices keep working. |

The core, the personal sound model, is our own code and runs on the phone. Cloud AI only improves it.

## Tests

```bash
npm test     # or: node --test
```

62 tests, passing on Node 20 (the Docker image) and Node 24:
- DSP: FFT, resampling, voice activity, MFCC, DTW on synthetic voices (slower, lower, noisier repeats), WAV reading.
- Text: transliteration across scripts, history matching, yes/no detection.
- Telugu and Hindi: all phrases, code-mixed transcripts ("naaku water kaavali", "मुझे water चाहिए"), alternative wordings, demo data.
- Engine: fusion, confidence calibration, self-test, when the LLM is needed.
- An end-to-end run of the real recognition pipeline.
- Server: no-key behaviour, input validation, path-traversal protection, Groq fallbacks (fake API), per-visitor and global rate limits, proxy handling.
- Sample recordings: the dysarthria imitation (repeatable, never clips, recognisable after two takes), the sample list against the files on disk.
- Regression tests for every bug found on real recordings.

## Telugu, Hindi and English, end to end

In the browser, we loaded each sample voice and played every test take of the 10 essential phrases. Sarvam speech-to-text, the Groq LLM and the sound model were all on.

| Language | Standard speech-to-text alone | Apni Awaaz first guess |
|---|---|---|
| Telugu (severe) | 2 / 10 | **9 / 10** |
| Hindi (severe) | 7 / 10 | **10 / 10** |
| English (moderate) | 5 / 10 | **10 / 10** |

Examples:
- Sarvam heard ఊపిరి ఆడటం లేదు ("I can't breathe") as "ఇది ఐరన్ మూడ్"; Apni Awaaz understood it.
- Sarvam heard "I am in pain" as "I am in Spain".

Each utterance took 0.2–1.2 s. The one miss came with 30% confidence, so the app offered alternatives instead of a confident wrong answer.

**Through a real microphone.** We played the Telugu recordings from a computer's speakers into a microphone, on the live site, and taught and tested by voice on the Teach and Speak screens:

| Microphone | Apni Awaaz first guess | Top 3 | Sarvam alone, same audio |
|---|---|---|---|
| Webcam mic, noisy room | **8 / 10** | 9 / 10 | 2 / 10 |
| Dedicated mic | **9 / 10** | **10 / 10** | 2 / 10 |

These tests found and fixed seven problems that the digital tests could not. Among them:
- the browser's noise filter;
- one-syllable transcripts misleading the LLM;
- Chrome sticking to the old microphone;
- slow phrases with long pauses being cut in half.

See [EVALUATION.md](docs/EVALUATION.md#through-a-real-microphone-in-a-noisy-room). The sample-voice details are in [the sample recordings section](docs/EVALUATION.md#sample-recordings-imitated-dysarthric-speech-in-telugu-hindi-and-english).

## Accuracy on real dysarthric speech

```bash
node scripts/evaluate.mjs <folder of speaker/phrase/recording.wav>
```

| Taught per phrase | Vocabulary | Top-1 | Top-3 |
|---|---|---|---|
| 2 | 10 phrases | **82.8%** | **94.6%** |
| 2 | 30 phrases | **69.5%** | **86.5%** |
| 1 | 10 phrases | 79.9% | 93.1% |

These are TORGO single words chosen to sound alike (*sip / slip / sigh*), matched by the on-device sound model alone. See [docs/EVALUATION.md](docs/EVALUATION.md) for the per-speaker results, confidence calibration, the bugs this testing found and fixed, and how to reproduce it.

## Deploy (live link)

The live link, **https://apniawaaz.duckdns.org**, runs on an Oracle Cloud Ampere VM:
- the Node server runs under `pm2` on `127.0.0.1:8090`;
- nginx serves HTTPS with a Let's Encrypt certificate that renews itself;
- `TRUST_PROXY=1` is set, and nginx passes exactly one `X-Forwarded-For` address.

To update it: `git pull && pm2 restart apni-awaaz`.

Any Docker host works too. On [Render](https://render.com), choose **New → Blueprint** and pick this repo: `render.yaml` sets up a free web service with a health check. The HTTPS URL it gives is required for the microphone. Add `SARVAM_API_KEY` / `GROQ_API_KEY` in the dashboard if you want the cloud engines.

The API is rate-limited per visitor (`RATE_LIMIT_PER_MIN`, 30 on Render) and for all visitors together (`GLOBAL_RATE_LIMIT_PER_MIN`, default 240), so a public link cannot drain the keys. `TRUST_PROXY=1` (set in `render.yaml`) makes the per-visitor limit use the visitor's real address behind Render's proxy. Leave it off when nothing sits in front of the server, so clients cannot fake their address.

## Project structure

```
server/                 zero-dependency Node server
  index.js              static files + API, security headers
  api.js                /api/status, /api/transcribe, /api/interpret, /api/tts
  providers/            Sarvam and Groq clients (plain fetch)
  interpret.js          LLM prompt + output validation
public/
  js/audio/             recorder (AudioWorklet + VAD), dsp (MFCC), dtw, wav, file decoding
  js/engine/            acoustic model, transliteration, text matching, fusion, recognizer
  js/screens/           onboarding, teach, home, confirm, done, phrases, progress, family, settings
  js/data/              languages, starter phrases, demo profile
  sw.js                 offline support
  js/samples.js         "Try a sample voice"
recordings/             270 MP3s of imitated dysarthric speech (te / hi / en) + samples.json
scripts/evaluate.mjs    accuracy on any folder of real recordings
scripts/dysarthria.mjs  turns clear speech into imitated dysarthric speech
scripts/make_recordings.mjs  builds recordings/ (Sarvam voices + the imitation)
scripts/torgo_extract.py  prepares the TORGO dysarthric speech data
docs/EVALUATION.md      results on real dysarthric speech
tests/                  node:test suites
```

## Privacy

Recordings, voice features, phrases and history are stored only in the browser (IndexedDB) on the user's phone. Audio goes to the server only when a cloud speech key is set, only to be transcribed, and the server stores nothing. When browser speech recognition is used instead (no key set), the browser sends that audio to its own service (Google, in Chrome); it can be switched off in Settings. The sound model never needs the internet.

## License

MIT
