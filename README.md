# Apni Awaaz · अपनी आवाज़ · మీ గొంతు

**Speech recognition that learns *your* voice.** For Indians whose speech has been changed by a stroke, cerebral palsy, Parkinson's or a brain injury. Standard speech AI was trained on typical speech and mishears them. Apni Awaaz learns from each person's own recordings instead.

Telugu first, 13 Indian languages. Works offline. Runs without any API keys.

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

### Try it in 30 seconds, without a microphone

1. Pick **తెలుగు (Telugu)** → **Try the demo profile**.
2. On the home screen, open **"No microphone? Type what speech AI heard"**.
3. Type `neel kaval` → Apni Awaaz answers **నాకు నీళ్ళు కావాలి (I want water)**.
   In Hindi, `pani chai` becomes **मुझे पानी चाहिए** rather than "water tea", because this user's history says so.

### Try it with your voice

Pick a language → **Teach my voice** → say 10 everyday phrases your way, twice each. Any sound you can repeat works, even "aaa" for water. Then press the big button and speak. The microphone needs Chrome or Edge on `http://localhost` or `https://`.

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

- **Teach my voice**: 30 everyday phrases (10 essentials first), native script + romanised + meaning, in Telugu, Hindi and English; 10 essentials each in Tamil, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Odia, Assamese and Urdu. Add any custom phrase.
- **"Standard AI heard" vs "Apni Awaaz understood"**, side by side, on every guess.
- **Confidence meter** and alternatives; *None of these* opens the phrase picker.
- **Emergency phrases** (pain, fall, can't breathe, chest pain) show red **Call family** and **112** buttons.
- **Speak aloud, WhatsApp, Call family, Copy** for every confirmed sentence.
- **Quick phrases** for bad days: pinned and most-used first.
- **Progress**: first-guess accuracy over time, standard speech-to-text vs personal model vs Apni Awaaz, and a leave-one-out **self-test** that shows which phrases sound alike in your voice.
- **Family mode**: review sentences the app could not understand, play them, and label them in one tap (which trains the profile); personal words (names, places, medicines); backup and restore.
- **Noise, loudness and silence checks** with spoken guidance ("Too noisy, hold the phone closer").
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

24 tests: FFT, resampling, voice activity, MFCC, DTW on synthetic voices (slower, lower, noisier repeats), transliteration across scripts, history matching, yes/no detection, fusion, self-test calibration, and the server's no-key behaviour, input validation and path-traversal protection.

## Project structure

```
server/                 zero-dependency Node server
  index.js              static files + API, security headers
  api.js                /api/status, /api/transcribe, /api/interpret, /api/tts
  providers/            Sarvam and Groq clients (plain fetch)
  interpret.js          LLM prompt + output validation
public/
  js/audio/             recorder (AudioWorklet + VAD), dsp (MFCC), dtw, wav
  js/engine/            acoustic model, transliteration, text matching, fusion, recognizer
  js/screens/           onboarding, teach, home, confirm, done, phrases, progress, family, settings
  js/data/              languages, starter phrases, demo profile
  sw.js                 offline support
tests/                  node:test suites
```

## Privacy

Recordings, voice features, phrases and history are stored only in the browser (IndexedDB) on the user's phone. Audio goes to the server only when a cloud speech key is set, only to be transcribed, and the server stores nothing. The API is rate-limited per IP to protect keys on public deployments.

## License

MIT
