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
| 2 | 10 words (like the 10 essentials) | 93 | **80.6%** | **93.5%** | 10% |
| 2 | 30 words (the full phrase set) | 200 | **68.5%** | **84.5%** | 3.3% |
| 2 | all words (up to 96) | 354 | 58.5% | 72.6% | 1–7% |
| 1 | 10 words | 144 | 78.5% | 91.7% | 10% |
| 1 | 30 words | 284 | 65.5% | 81.0% | 3.3% |

Per speaker, with 10 words and 2 taught recordings each:

| Speaker | Severity | Top-1 | Top-3 |
|---|---|---|---|
| F01 | severe | 90.0% | 100% |
| M01 | severe | 81.8% | 90.9% |
| M04 | severe | 68.0% | 88.0% |
| F03 | moderate | 80.0% | 90.0% |
| F04 | mild | 87.5% | 100% |
| M03 | mild | 90.9% | 100% |

Matching takes about 0.3–5 ms per utterance in Node.js, and the same code runs in the browser.

### Is the confidence honest?

The confirm screen shows how sure the app is. Confidence is calibrated on this data: it comes from how much closer the best match is than the runner-up.

| Confidence shown | 30 words: share of answers | 30 words: right | 10 words: share | 10 words: right |
|---|---|---|---|---|
| high (≥ 70%) | 41.5% | **85.5%** | 43.0% | **100%** |
| medium (45–70%) | 22.0% | 84.1% | 23.7% | 81.8% |
| low (< 45%) | 36.5% | 39.7% | 33.3% | 54.8% |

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
