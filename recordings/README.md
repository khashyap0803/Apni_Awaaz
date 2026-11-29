# Sample recordings: imitated dysarthric speech

These 270 MP3s let anyone try Apni Awaaz without having a speech impairment. Each language has one imitated "person":

| Folder | Language | Severity | Voice |
|---|---|---|---|
| `telugu/` | Telugu | severe | male |
| `hindi/` | Hindi | severe | female |
| `english/` | English (India) | moderate | female |

Each person says all 30 starter phrases. Every phrase has three takes:

- `teach/NN-name-1.mp3` and `teach/NN-name-2.mp3`: used to teach the phrase.
- `speak/NN-name.mp3`: a different attempt, as if recorded on another day. Use it to test.

The 10 essential phrases (marked ★ below) are enough to start.

> **These are imitations, not real patients.** We took clear speech from Sarvam's voices and changed it the way dysarthria changes speech: slow and uneven pace, long pauses between words, mushy consonants, nasal sound, shaky pitch, breathy voice, and loudness that wavers and fades. Each person pauses and stretches a phrase in the same places every time, as real speakers do; only the details change between takes. See [`scripts/dysarthria.mjs`](../scripts/dysarthria.mjs).

## Three ways to use them

**1. Inside the app (fastest, no microphone needed).** On the first screen, or in Settings → Demo, choose **Try a sample voice**. The app teaches itself the 10 essentials from these recordings in about 10 seconds. The home screen then shows the test takes: tap one to hear it, then see what Apni Awaaz understood.

**2. Upload files.** On *Teach my voice*, tap **Use a voice note** and pick `teach/01-water-1.mp3` and `teach/01-water-2.mp3`. On the home screen, tap **Use a recording** and pick `speak/01-water.mp3`.

**3. Play them into the microphone, like a real user.** Play the files on a phone placed 20–40 cm from the computer's microphone, at normal speaking volume.
   1. Open *Teach my voice*. For each phrase, tap the red button, then play `-1.mp3`. Tap again, then play `-2.mp3`. Start playing within about 5 seconds of tapping; the app stops listening by itself after the phrase.
   2. On the home screen, press the big button, then play the `speak/` take of any phrase.

   A quiet room works best. Room sound and the speaker change the audio slightly, as in real use.

## How standard speech-to-text does on them

Sarvam speech-to-text (saaras:v4) on the 30 `speak/` takes, counted right when its text was at least 80% similar to the phrase:

| Language | Sarvam got right | Examples of what it heard |
|---|---|---|
| Telugu (severe) | 8 / 30 | ఊపిరి ఆడటం లేదు ("I can't breathe") → "ఈది అయిపోను లోగి"; టీవీ పెట్టు ("turn on the TV") → "2" |
| Hindi (severe) | 20 / 30 | साँस नहीं आ रही ("I can't breathe") → "हाँ, पी आर ई"; थोड़ा रुको ("wait a little") → "हम्म" |
| English (moderate) | 16 / 30 | "I am in pain" → "I am in Spain"; "I want water" → "I want one" |

The app's on-device sound model alone, after two teaching takes per phrase, picked the right phrase first for 26 of the 30 essential test takes (86.7%), and had it in its top 3 for 28 (93.3%). It does this offline, with no speech-to-text at all. Reproduce with `scripts/evaluate.mjs` (it needs WAV copies: `--wav <dir>` below).

## Regenerate

```bash
npm install --no-save lamejs@1.2.1          # MP3 encoder, only for this script
node scripts/make_recordings.mjs recordings --heard --wav /tmp/rec-wav
node scripts/evaluate.mjs /tmp/rec-wav --templates 2
```

This needs `SARVAM_API_KEY` in `.env`. `--heard` also saves what Sarvam heard in each teaching take of the essentials. *Try a sample voice* loads that as speech history, just as the app saves it when someone teaches by voice.

## Phrase list

### Telugu (severe)

| # | Phrase | Meaning | Teach with | Then test with |
|---|---|---|---|---|
| 01 ★ | నాకు నీళ్ళు కావాలి (Naaku neellu kaavali) | I want water | `01-water-1.mp3`, `01-water-2.mp3` | `01-water.mp3` |
| 02 ★ | నొప్పిగా ఉంది (Noppiga undi) | I am in pain | `02-pain-1.mp3`, `02-pain-2.mp3` | `02-pain.mp3` |
| 03 ★ | అవును (Avunu) | Yes | `03-yes-1.mp3`, `03-yes-2.mp3` | `03-yes.mp3` |
| 04 ★ | కాదు (Kaadu) | No | `04-no-1.mp3`, `04-no-2.mp3` | `04-no.mp3` |
| 05 ★ | బాత్రూమ్ కి వెళ్ళాలి (Bathroom ki vellaali) | I need the bathroom | `05-bathroom-1.mp3`, `05-bathroom-2.mp3` | `05-bathroom.mp3` |
| 06 ★ | మందుల టైమ్ అయ్యింది (Mandula time ayyindi) | It's time for my medicine | `06-medicine-1.mp3`, `06-medicine-2.mp3` | `06-medicine.mp3` |
| 07 ★ | అబ్బాయికి ఫోన్ చెయ్యి (Abbaayiki phone cheyyi) | Call my son | `07-call-son-1.mp3`, `07-call-son-2.mp3` | `07-call-son.mp3` |
| 08 ★ | సహాయం చేయండి (Sahaayam cheyandi) | Please help me | `08-help-1.mp3`, `08-help-2.mp3` | `08-help.mp3` |
| 09 ★ | ఊపిరి ఆడటం లేదు (Oopiri aadatam ledu) | I can't breathe | `09-breathe-1.mp3`, `09-breathe-2.mp3` | `09-breathe.mp3` |
| 10 ★ | నేను బాగున్నాను (Nenu baagunnaanu) | I am fine | `10-fine-1.mp3`, `10-fine-2.mp3` | `10-fine.mp3` |
| 11 | నాకు టీ కావాలి (Naaku tea kaavali) | I want tea | `11-tea-1.mp3`, `11-tea-2.mp3` | `11-tea.mp3` |
| 12 | నాకు ఆకలిగా ఉంది (Naaku aakaliga undi) | I am hungry | `12-hungry-1.mp3`, `12-hungry-2.mp3` | `12-hungry.mp3` |
| 13 | అమ్మాయికి ఫోన్ చెయ్యి (Ammaayiki phone cheyyi) | Call my daughter | `13-call-daughter-1.mp3`, `13-call-daughter-2.mp3` | `13-call-daughter.mp3` |
| 14 | డాక్టర్ ని పిలవండి (Doctor ni pilavandi) | Call the doctor | `14-call-doctor-1.mp3`, `14-call-doctor-2.mp3` | `14-call-doctor.mp3` |
| 15 | ఛాతీలో నొప్పిగా ఉంది (Chaateelo noppiga undi) | I have chest pain | `15-chest-pain-1.mp3`, `15-chest-pain-2.mp3` | `15-chest-pain.mp3` |
| 16 | నేను కింద పడ్డాను (Nenu kinda paddaanu) | I fell down | `16-fell-1.mp3`, `16-fell-2.mp3` | `16-fell.mp3` |
| 17 | తల తిరుగుతోంది (Tala tirugutondi) | I feel dizzy | `17-dizzy-1.mp3`, `17-dizzy-2.mp3` | `17-dizzy.mp3` |
| 18 | నాకు చలిగా ఉంది (Naaku chaliga undi) | I feel cold | `18-cold-1.mp3`, `18-cold-2.mp3` | `18-cold.mp3` |
| 19 | ఫ్యాన్ వెయ్యి (Fan veyyi) | Turn on the fan | `19-fan-on-1.mp3`, `19-fan-on-2.mp3` | `19-fan-on.mp3` |
| 20 | ఫ్యాన్ ఆపు (Fan aapu) | Turn off the fan | `20-fan-off-1.mp3`, `20-fan-off-2.mp3` | `20-fan-off.mp3` |
| 21 | లైట్ ఆపు (Light aapu) | Turn off the light | `21-light-off-1.mp3`, `21-light-off-2.mp3` | `21-light-off.mp3` |
| 22 | నాకు నిద్ర వస్తోంది (Naaku nidra vastondi) | I am sleepy | `22-sleepy-1.mp3`, `22-sleepy-2.mp3` | `22-sleepy.mp3` |
| 23 | నేను అలసిపోయాను (Nenu alasipoyaanu) | I feel tired | `23-tired-1.mp3`, `23-tired-2.mp3` | `23-tired.mp3` |
| 24 | నన్ను కూర్చోబెట్టు (Nannu koorchobettu) | Help me sit up | `24-sit-up-1.mp3`, `24-sit-up-2.mp3` | `24-sit-up.mp3` |
| 25 | నన్ను పడుకోబెట్టు (Nannu padukobettu) | Help me lie down | `25-lie-down-1.mp3`, `25-lie-down-2.mp3` | `25-lie-down.mp3` |
| 26 | టీవీ పెట్టు (TV pettu) | Turn on the TV | `26-tv-on-1.mp3`, `26-tv-on-2.mp3` | `26-tv-on.mp3` |
| 27 | కొంచెం ఆగండి (Konchem aagandi) | Please wait | `27-wait-1.mp3`, `27-wait-2.mp3` | `27-wait.mp3` |
| 28 | మళ్ళీ చెప్పండి (Malli cheppandi) | Please say that again | `28-repeat-1.mp3`, `28-repeat-2.mp3` | `28-repeat.mp3` |
| 29 | ధన్యవాదాలు (Dhanyavaadaalu) | Thank you | `29-thanks-1.mp3`, `29-thanks-2.mp3` | `29-thanks.mp3` |
| 30 | నాకు వద్దు (Naaku vaddu) | I don't want it | `30-dont-want-1.mp3`, `30-dont-want-2.mp3` | `30-dont-want.mp3` |

### Hindi (severe)

| # | Phrase | Meaning | Teach with | Then test with |
|---|---|---|---|---|
| 01 ★ | मुझे पानी चाहिए (Mujhe paani chahiye) | I want water | `01-water-1.mp3`, `01-water-2.mp3` | `01-water.mp3` |
| 02 ★ | मुझे दर्द हो रहा है (Mujhe dard ho raha hai) | I am in pain | `02-pain-1.mp3`, `02-pain-2.mp3` | `02-pain.mp3` |
| 03 ★ | हाँ (Haan) | Yes | `03-yes-1.mp3`, `03-yes-2.mp3` | `03-yes.mp3` |
| 04 ★ | नहीं (Nahin) | No | `04-no-1.mp3`, `04-no-2.mp3` | `04-no.mp3` |
| 05 ★ | मुझे बाथरूम जाना है (Mujhe bathroom jaana hai) | I need the bathroom | `05-bathroom-1.mp3`, `05-bathroom-2.mp3` | `05-bathroom.mp3` |
| 06 ★ | दवाई का टाइम हो गया (Dawai ka time ho gaya) | It's time for my medicine | `06-medicine-1.mp3`, `06-medicine-2.mp3` | `06-medicine.mp3` |
| 07 ★ | बेटे को फ़ोन लगाओ (Bete ko phone lagao) | Call my son | `07-call-son-1.mp3`, `07-call-son-2.mp3` | `07-call-son.mp3` |
| 08 ★ | मदद करो (Madad karo) | Please help me | `08-help-1.mp3`, `08-help-2.mp3` | `08-help.mp3` |
| 09 ★ | साँस नहीं आ रही (Saans nahin aa rahi) | I can't breathe | `09-breathe-1.mp3`, `09-breathe-2.mp3` | `09-breathe.mp3` |
| 10 ★ | मैं ठीक हूँ (Main theek hoon) | I am fine | `10-fine-1.mp3`, `10-fine-2.mp3` | `10-fine.mp3` |
| 11 | मुझे चाय चाहिए (Mujhe chai chahiye) | I want tea | `11-tea-1.mp3`, `11-tea-2.mp3` | `11-tea.mp3` |
| 12 | मुझे भूख लगी है (Mujhe bhookh lagi hai) | I am hungry | `12-hungry-1.mp3`, `12-hungry-2.mp3` | `12-hungry.mp3` |
| 13 | बेटी को फ़ोन लगाओ (Beti ko phone lagao) | Call my daughter | `13-call-daughter-1.mp3`, `13-call-daughter-2.mp3` | `13-call-daughter.mp3` |
| 14 | डॉक्टर को बुलाओ (Doctor ko bulao) | Call the doctor | `14-call-doctor-1.mp3`, `14-call-doctor-2.mp3` | `14-call-doctor.mp3` |
| 15 | सीने में दर्द है (Seene mein dard hai) | I have chest pain | `15-chest-pain-1.mp3`, `15-chest-pain-2.mp3` | `15-chest-pain.mp3` |
| 16 | मैं गिर गया (Main gir gaya) | I fell down | `16-fell-1.mp3`, `16-fell-2.mp3` | `16-fell.mp3` |
| 17 | चक्कर आ रहा है (Chakkar aa raha hai) | I feel dizzy | `17-dizzy-1.mp3`, `17-dizzy-2.mp3` | `17-dizzy.mp3` |
| 18 | मुझे ठंड लग रही है (Mujhe thand lag rahi hai) | I feel cold | `18-cold-1.mp3`, `18-cold-2.mp3` | `18-cold.mp3` |
| 19 | पंखा चला दो (Pankha chala do) | Turn on the fan | `19-fan-on-1.mp3`, `19-fan-on-2.mp3` | `19-fan-on.mp3` |
| 20 | पंखा बंद करो (Pankha band karo) | Turn off the fan | `20-fan-off-1.mp3`, `20-fan-off-2.mp3` | `20-fan-off.mp3` |
| 21 | लाइट बंद करो (Light band karo) | Turn off the light | `21-light-off-1.mp3`, `21-light-off-2.mp3` | `21-light-off.mp3` |
| 22 | मुझे नींद आ रही है (Mujhe neend aa rahi hai) | I am sleepy | `22-sleepy-1.mp3`, `22-sleepy-2.mp3` | `22-sleepy.mp3` |
| 23 | मुझे थकान हो रही है (Mujhe thakaan ho rahi hai) | I feel tired | `23-tired-1.mp3`, `23-tired-2.mp3` | `23-tired.mp3` |
| 24 | मुझे बिठा दो (Mujhe bitha do) | Help me sit up | `24-sit-up-1.mp3`, `24-sit-up-2.mp3` | `24-sit-up.mp3` |
| 25 | मुझे लिटा दो (Mujhe lita do) | Help me lie down | `25-lie-down-1.mp3`, `25-lie-down-2.mp3` | `25-lie-down.mp3` |
| 26 | टीवी चला दो (TV chala do) | Turn on the TV | `26-tv-on-1.mp3`, `26-tv-on-2.mp3` | `26-tv-on.mp3` |
| 27 | थोड़ा रुको (Thoda ruko) | Please wait | `27-wait-1.mp3`, `27-wait-2.mp3` | `27-wait.mp3` |
| 28 | फिर से बोलो (Phir se bolo) | Please say that again | `28-repeat-1.mp3`, `28-repeat-2.mp3` | `28-repeat.mp3` |
| 29 | धन्यवाद (Dhanyavaad) | Thank you | `29-thanks-1.mp3`, `29-thanks-2.mp3` | `29-thanks.mp3` |
| 30 | मुझे नहीं चाहिए (Mujhe nahin chahiye) | I don't want it | `30-dont-want-1.mp3`, `30-dont-want-2.mp3` | `30-dont-want.mp3` |

### English (moderate)

| # | Phrase | Meaning | Teach with | Then test with |
|---|---|---|---|---|
| 01 ★ | I want water | I want water | `01-water-1.mp3`, `01-water-2.mp3` | `01-water.mp3` |
| 02 ★ | I am in pain | I am in pain | `02-pain-1.mp3`, `02-pain-2.mp3` | `02-pain.mp3` |
| 03 ★ | Yes | Yes | `03-yes-1.mp3`, `03-yes-2.mp3` | `03-yes.mp3` |
| 04 ★ | No | No | `04-no-1.mp3`, `04-no-2.mp3` | `04-no.mp3` |
| 05 ★ | I need the bathroom | I need the bathroom | `05-bathroom-1.mp3`, `05-bathroom-2.mp3` | `05-bathroom.mp3` |
| 06 ★ | It's time for my medicine | It's time for my medicine | `06-medicine-1.mp3`, `06-medicine-2.mp3` | `06-medicine.mp3` |
| 07 ★ | Call my son | Call my son | `07-call-son-1.mp3`, `07-call-son-2.mp3` | `07-call-son.mp3` |
| 08 ★ | Please help me | Please help me | `08-help-1.mp3`, `08-help-2.mp3` | `08-help.mp3` |
| 09 ★ | I can't breathe | I can't breathe | `09-breathe-1.mp3`, `09-breathe-2.mp3` | `09-breathe.mp3` |
| 10 ★ | I am fine | I am fine | `10-fine-1.mp3`, `10-fine-2.mp3` | `10-fine.mp3` |
| 11 | I want tea | I want tea | `11-tea-1.mp3`, `11-tea-2.mp3` | `11-tea.mp3` |
| 12 | I am hungry | I am hungry | `12-hungry-1.mp3`, `12-hungry-2.mp3` | `12-hungry.mp3` |
| 13 | Call my daughter | Call my daughter | `13-call-daughter-1.mp3`, `13-call-daughter-2.mp3` | `13-call-daughter.mp3` |
| 14 | Call the doctor | Call the doctor | `14-call-doctor-1.mp3`, `14-call-doctor-2.mp3` | `14-call-doctor.mp3` |
| 15 | I have chest pain | I have chest pain | `15-chest-pain-1.mp3`, `15-chest-pain-2.mp3` | `15-chest-pain.mp3` |
| 16 | I fell down | I fell down | `16-fell-1.mp3`, `16-fell-2.mp3` | `16-fell.mp3` |
| 17 | I feel dizzy | I feel dizzy | `17-dizzy-1.mp3`, `17-dizzy-2.mp3` | `17-dizzy.mp3` |
| 18 | I feel cold | I feel cold | `18-cold-1.mp3`, `18-cold-2.mp3` | `18-cold.mp3` |
| 19 | Turn on the fan | Turn on the fan | `19-fan-on-1.mp3`, `19-fan-on-2.mp3` | `19-fan-on.mp3` |
| 20 | Turn off the fan | Turn off the fan | `20-fan-off-1.mp3`, `20-fan-off-2.mp3` | `20-fan-off.mp3` |
| 21 | Turn off the light | Turn off the light | `21-light-off-1.mp3`, `21-light-off-2.mp3` | `21-light-off.mp3` |
| 22 | I am sleepy | I am sleepy | `22-sleepy-1.mp3`, `22-sleepy-2.mp3` | `22-sleepy.mp3` |
| 23 | I feel tired | I feel tired | `23-tired-1.mp3`, `23-tired-2.mp3` | `23-tired.mp3` |
| 24 | Help me sit up | Help me sit up | `24-sit-up-1.mp3`, `24-sit-up-2.mp3` | `24-sit-up.mp3` |
| 25 | Help me lie down | Help me lie down | `25-lie-down-1.mp3`, `25-lie-down-2.mp3` | `25-lie-down.mp3` |
| 26 | Turn on the TV | Turn on the TV | `26-tv-on-1.mp3`, `26-tv-on-2.mp3` | `26-tv-on.mp3` |
| 27 | Please wait | Please wait | `27-wait-1.mp3`, `27-wait-2.mp3` | `27-wait.mp3` |
| 28 | Please say that again | Please say that again | `28-repeat-1.mp3`, `28-repeat-2.mp3` | `28-repeat.mp3` |
| 29 | Thank you | Thank you | `29-thanks-1.mp3`, `29-thanks-2.mp3` | `29-thanks.mp3` |
| 30 | I don't want it | I don't want it | `30-dont-want-1.mp3`, `30-dont-want-2.mp3` | `30-dont-want.mp3` |
