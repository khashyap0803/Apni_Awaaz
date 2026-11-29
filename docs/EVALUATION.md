# Evaluation on real dysarthric speech

We tested Apni Awaaz's on-device **personal sound model** on real recordings of people with dysarthria, using the code the app runs in the browser (`scripts/evaluate.mjs`).

This is the hardest setting:

- No speech-to-text, no LLM, no internet. The sound model works alone.
- The test words come from clinical intelligibility tests, chosen because they sound alike (*sip / slip / sigh / side*).

Everyday phrases such as "I want water" are longer and far more distinct from one another.

## Data

[TORGO database](https://www.cs.toronto.edu/~complingweb/data/TORGO/torgo.html) (University of Toronto), via the Hugging Face mirror [`abnerh/TORGO-database`](https://huggingface.co/datasets/abnerh/TORGO-database). We used 6 speakers with dysarthria from cerebral palsy or ALS:

| Speaker | Severity |
|---|---|
| F01, M01, M04 | severe |
| F03 | moderate |
| F04, M03 | mild |

We kept every word a speaker recorded at least twice in *different* sessions or utterances. Each recording was used once, so a test recording is never another microphone's copy of a taught one. That gave 757 recordings.

## Protocol

This mirrors how the app is used:

1. For each speaker, the first **K** recordings of each word are "taught", as in *Teach my voice*.
2. Every remaining recording is "spoken" and must be recognised among that speaker's taught words.
3. **Top-1** means the first guess was right. **Top-3** means the right answer was among the three choices the confirm screen shows.

## Results

| Taught per word | Vocabulary | Tests | Top-1 | Top-3 | Chance |
|---|---|---|---|---|---|
| 2 | 10 words (like the 10 essentials) | 93 | **82.8%** | **94.6%** | 10% |
| 2 | 30 words (the full phrase set) | 200 | **69.5%** | **86.5%** | 3.3% |
| 2 | all words (up to 96) | 354 | 59.3% | 74.9% | 1–7% |
| 1 | 10 words | 144 | 79.9% | 93.1% | 10% |
| 1 | 30 words | 284 | 66.5% | 83.1% | 3.3% |

Per speaker, with 10 words and 2 taught recordings each:

| Speaker | Severity | Top-1 | Top-3 |
|---|---|---|---|
| F01 | severe | 90.0% | 100% |
| M01 | severe | 81.8% | 90.9% |
| M04 | severe | 72.0% | 92.0% |
| F03 | moderate | 80.0% | 90.0% |
| F04 | mild | 93.8% | 100% |
| M03 | mild | 90.9% | 100% |

These numbers include the changes from the microphone tests below: trimming that keeps the phrase but drops distant room sounds, and pauses inside a phrase shortened to 150 ms before matching. Before those changes, the first row read 80.6% / 93.5%.

Matching takes about 0.3–5 ms per utterance in Node.js, and the same code runs in the browser.

### Is the confidence honest?

The confirm screen shows how sure the app is. Confidence is calibrated on this data: it comes from how much closer the best match is than the runner-up.

| Confidence shown | 30 words: share of answers | 30 words: right | 10 words: share | 10 words: right |
|---|---|---|---|---|
| high (≥ 70%) | 41.5% | **85.5%** | 44.1% | **100%** |
| medium (45–70%) | 21.0% | 85.7% | 22.6% | 81.0% |
| low (< 45%) | 37.5% | 42.7% | 33.3% | 61.3% |

When the app is unsure, it shows alternatives and the phrase list instead of pushing a guess. Nothing is ever spoken or sent until the person confirms.

## What this evaluation changed in the app

Testing on real recordings found problems that synthetic tests had missed:

| Finding | Fix | Effect |
|---|---|---|
| Trimming kept breaths and room noise around words | Tighter trim threshold (60% of the dynamic range), wider DTW band | Top-1 **47.5% → 58.5%** on all words |
| Confidence almost never reached "high", even when right | Confidence from the measured best-vs-runner-up curve | High-confidence answers right 86–100% of the time |
| Short words (*bit*, *up*: about 100 ms of sound) rejected as silence | Lenient, level-aware silence check | False rejections 9 → 0 |
| Slightly clipped phone recordings rejected as "too loud" | Clipping limit raised from 1% to 8% | False rejections 83 → 0 |
| A 194-second mislabelled file was learned as a template | Recordings over 12 s of sound are refused | Clear "too long" message |
| Utterances over 3× longer than anything taught crashed the pipeline | Missing sound evidence handled | No crash; other engines decide |

## Telugu and Hindi

No openly downloadable Telugu or Hindi dysarthric speech exists (see Limitations), so we tested the Indian-language path in four ways:

**1. Real native speakers (Wikimedia Commons / Lingua Libre).** Sarvam speech-to-text, through the app's server, transcribed all 3 real Telugu recordings of నీరు / నీళ్ళు (water), from 2 different people, correctly. These 48 kHz phone-quality recordings also passed the app's quality checks.

**2. Sound model on Telugu and Hindi speech.** We used three Sarvam voices as three "people" and the 10 essential phrases. Each phrase was taught from two normal takes. The test take was spoken at 0.6× speed, then muffled (low-pass at 1.8 kHz) with unsteady loudness, to imitate dysarthria.

| Language | Tests | Top-1 | Top-3 |
|---|---|---|---|
| Telugu | 30 | 96.7% | 100% |
| Hindi | 30 | 100% | 100% |

These are synthetic voices, so this checks the Telugu/Hindi pipeline rather than measuring accuracy for real dysarthric speakers.

**3. Full cloud pipeline.** This is the real `recognize()` with Sarvam speech-to-text, the Groq LLM and the sound model, run on the same muffled takes:

| Language, voice | Standard speech-to-text alone | Apni Awaaz |
|---|---|---|
| Telugu, rahul | 9/10 | **10/10** |
| Telugu, priya | 8/10 | **10/10** |
| Hindi, rahul | 10/10 | 10/10 |
| Hindi, priya | 10/10 | 10/10 |

Corrections Apni Awaaz made in Telugu:

| Sarvam heard | Apni Awaaz understood |
|---|---|
| "**ఓపిడి** ఆడటం లేదు" | "**ఊపిరి** ఆడటం లేదు" (I can't breathe, an emergency phrase) |
| "**మనకి** టైం అయింది" | "**మందుల** టైమ్ అయ్యింది" (medicine time) |
| "**బ**ందుల టైం అయ్యింది" | "**మ**ందుల టైమ్ అయ్యింది" (medicine time) |

The first run found that the Groq LLM failed on 7 of 20 utterances: the free tier allows 8,000 tokens a minute, and JSON mode sometimes fails on Telugu output. The app kept working without it. We then made the app call the LLM only when the on-device engines are unsure, and added model fallbacks. On the re-run the LLM was used for 4 of 20 utterances, with 0 errors.

**4. Text matching for code-mixed speech.** Real transcripts mix languages, as in "naaku water kaavali" and "मुझे water चाहिए". Every Telugu and Hindi phrase now carries common alternative wordings: English loanwords, short forms ("pani do"), and female verb forms (मैं गिर गई). `tests/indic.test.js` checks 24 realistic transcripts, every alias and every demo entry.

We also checked every screen in both interfaces: no layout overflow, and the screens the person uses are fully in Telugu and Hindi.

## Sample recordings: imitated dysarthric speech in Telugu, Hindi and English

The Telugu/Hindi test above used a mild imitation, and the person taught the phrases with *clear* takes. That is easier than real life. So we built a stronger imitation, [`scripts/dysarthria.mjs`](../scripts/dysarthria.mjs). It adds the features listeners notice most in dysarthria:
- slow, uneven pace with stretched sounds;
- long pauses between words;
- mushy consonants and a nasal sound;
- shaky pitch and a breathy, strained voice;
- loudness that wavers and fades.

Each imitated person pauses and stretches a phrase in the same places every time, as real speakers do, and every take differs slightly. Every recording, *including the teaching ones*, is impaired.

[`recordings/`](../recordings/) has the result: 270 MP3s covering 3 people (Telugu severe, Hindi severe, English moderate), all 30 phrases, and 3 takes each. Two takes teach; the third is the test.

**Standard speech-to-text on the 30 test takes** (Sarvam saaras:v4, counted right at ≥ 80% text similarity):

| Language | Sarvam right | What it heard |
|---|---|---|
| Telugu (severe) | 8 / 30 | ఊపిరి ఆడటం లేదు ("I can't breathe") → "ఈది అయిపోను లోగి"; టీవీ పెట్టు ("turn on the TV") → "2" |
| Hindi (severe) | 20 / 30 | साँस नहीं आ रही ("I can't breathe") → "हाँ, पी आर ई"; थोड़ा रुको ("wait a little") → "हम्म" |
| English (moderate) | 16 / 30 | "I am in pain" → "I am in Spain"; "I want water" → "I want one" |

**On-device sound model alone** (`scripts/evaluate.mjs`, two teaching takes per phrase):

| Vocabulary | Tests | Top-1 | Top-3 | High-confidence answers right |
|---|---|---|---|---|
| the 10 essentials, per language | 30 | **86.7%** | 93.3% | 100% |
| all 30 phrases, per language | 90 | **82.2%** | 92.2% | 96.6% |

The all-phrases row was 75.6% before pauses inside a phrase were shortened for matching (see the microphone tests below).

These numbers are close to those on real dysarthric speech (TORGO, above). That suggests the imitation is about as hard as the real thing for this model.

**The whole app, in the browser** ("Try a sample voice", then every test take of the 10 essentials, with Sarvam + Groq on):

| Language | Standard speech-to-text alone | Apni Awaaz first guess | Time per utterance |
|---|---|---|---|
| Telugu (severe) | 2 / 10 | **9 / 10** | 0.2–1.2 s |
| Hindi (severe) | 7 / 10 | **10 / 10** | 0.2–1.0 s |
| English (moderate) | 5 / 10 | **10 / 10** | 0.2–1.0 s |
| **All** | **14 / 30** | **29 / 30** | |

Standard speech-to-text was counted right at ≥ 80% similarity, which even counts "I am in Spain" as right.

The one miss was Telugu నేను బాగున్నాను ("I am fine"). It came with 30% confidence, so the app showed alternatives instead of a confident wrong answer.

The LLM was called in 19 of 30 cases, only when the on-device engines were unsure, and no call failed. Once, Sarvam returned nothing for the English "Please help me". Whisper answered instead, and the app still got it right.

**What this testing changed.** When the transcript matched nothing in the person's history (heavily garbled speech), the history engine still counted as an engine that backed none of the phrases. That pulled the confidence down even when the sound model and the LLM agreed: "I want water" showed 65%. Now the history engine's weight follows how strong its best match is. The same utterance shows 83%, and a strong history match for a *different* phrase still lowers the confidence (`tests/engine.test.js`).

## Through a real microphone, in a noisy room

Everything above fed audio to the app digitally. To test real life, we played the Telugu sample recordings from a computer's speakers into its USB webcam microphone. The app was the live HTTPS site in Chrome. The room was not quiet: there were taps, voices, and a phone reminder that announced "It's 7:45 AM" in the middle of a take. We taught the 10 essentials by voice on the Teach screen (two takes each), then pressed the big button for each of the 10 test takes.

This found four problems that digital tests could not. Each was fixed and re-tested the same way:

| Found | Fix |
|---|---|
| The browser's noise suppression and auto gain changed every take differently. Auto gain also lifted room sounds in the pauses, so recordings ran to the 10-second limit. | These filters are now off by default; Settings → *Browser noise filter* turns them back on for steady noise. Recordings now end by themselves when the phrase ends. |
| Trimming kept every sound above the threshold, so a tap two seconds after a phrase became part of its template. | Keep the loudest burst, plus neighbouring sounds up to 2 s away that are close, nearly as loud, or long enough to be a word. (A first version with a 1 s limit cut severe phrases in half; see below.) |
| When Sarvam heard only "ఆ." ("aa"), that matched the history of several phrases and outvoted a correct sound match. | Matches on transcripts of under about five letters count for less, and a transcript tied between phrases names no winner. |
| The LLM, given only "ఆ.", guessed from the history and overruled the sound model. | The LLM is asked only when speech-to-text heard actual words. |

The app's self-test on the 20 microphone recordings went from **6/20 to 14/20**. The final run:

| Through the microphone | First guess right | Right in the top 3 |
|---|---|---|
| Before the fixes | self-test 30% | |
| After the audio fixes | 6 / 10 | 8 / 10 |
| After the transcript fixes | **8 / 10** | **9 / 10** |
| Sarvam speech-to-text alone, same audio | 2 / 10 | |

Each sentence took 0.2–2.1 s. The two misses were:
- "call my son", taken for "medicine" (sound model and LLM agreed, at 50%);
- "I am fine", shown at only 15% confidence, so the app offered the phrase list instead of a confident wrong answer.

A speaker 30 cm from a webcam microphone in a busy room is harder than a person speaking into a phone they hold.

### With a dedicated microphone

We then swapped the webcam for a dedicated microphone. Its room noise was −60 dB instead of −42 dB. This found three more problems:

| Found | Fix |
|---|---|
| Chrome kept recording from the webcam: it keeps the microphone picked at the permission prompt, even after a better one becomes the system default. | Settings → Listening → **Microphone** lists the microphones, and the choice is saved. If that microphone is unplugged, the app falls back to the default one. |
| "Call my son" was heard as "medicine". The 1 s trimming limit had cut a teaching take from 4.8 s to 1.2 s ("abba…"), because severe speech paused for 1.25 s between words. | Neighbouring sounds now join the phrase up to 2 s away. On every data set this is at least as good as no trimming. |
| "I am fine" was said with a 1.2 s pause that the teaching takes did not have. | Pauses inside a phrase are shortened to 150 ms before matching; the saved audio keeps its real timing. Results: TORGO 10 words 80.6 → 82.8%; all 30 sample phrases 75.6 → 82.2%. Saved recordings are re-measured once from their audio whenever the method changes, so old and new measurements never mix. |

After re-teaching the 10 essentials with the new microphone, the app's self-test was 95%. All 10 test takes through it:

| Dedicated microphone | First guess right | Right in the top 3 |
|---|---|---|
| Apni Awaaz | **9 / 10** | **10 / 10** |
| Sound model alone | 9 / 10 | |
| Sarvam speech-to-text alone, same audio | 2 / 10 | |

Each sentence took 0.3–1.7 s. The LLM helped once and hurt once:
- **Helped:** "I am fine". The sound model said "bathroom", Sarvam heard "నేను నేను" ("I, I"), and the LLM chose "I am fine".
- **Hurt:** "I am in pain". The sound model was right, Sarvam heard "నొక్కినా అండి", and the LLM chose "no" at 32% confidence, low enough that the app offered alternatives.

## Limitations

- TORGO speakers speak English. We found no openly downloadable Indian-language dysarthric corpus:
  - The SSNCE Tamil dysarthric corpus is licensed through the LDC.
  - The IISc Vaani atypical-speech set (Hindi, Marathi, Telugu) is gated.

  Evaluating on these is the next step. The method itself does not depend on language: it compares a person's sounds with their own earlier sounds.
- These are single words, not phrases. Phrases are longer and more distinct, which helps DTW, but we have not measured that here.
- These numbers cover the sound model only. In the app, speech-to-text history matching and the optional LLM are combined with it.

## Reproduce

```bash
# 1. Download the shard with the dysarthric speakers (~440 MB)
curl -L -o torgo-3.parquet \
  https://huggingface.co/datasets/abnerh/TORGO-database/resolve/main/data/train-00003-of-00004.parquet

# 2. Extract per-speaker word recordings (needs: pip install pyarrow)
python scripts/torgo_extract.py torgo-3.parquet torgo-wav

# 3. Evaluate
node scripts/evaluate.mjs torgo-wav --templates 2 --vocab 30
```

Any folder laid out as `<speaker>/<phrase>/<recording>.wav` works, including your own recordings.

*Citation:* Rudzicz, F., Namasivayam, A. K., & Wolff, T. (2012). The TORGO database of acoustic and articulatory speech from speakers with dysarthria. *Language Resources and Evaluation*, 46(4), 523–541.
