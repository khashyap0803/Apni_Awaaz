// Demo profile: what a speech recognizer typically "hears" when a person with
// slurred speech says each phrase. Lets anyone try text matching in seconds,
// without a microphone or keys. (Sound matching needs real recordings.)

export const DEMO_HEARD = {
  te: {
    water: ['naku neel kaval', 'neel kaali', 'naa nelu kava', 'నీల్ కావ'],
    medicine: ['mandu tai ainde', 'mada tem ayi', 'మందు టై'],
    pain: ['noppi undi', 'nopa gaa', 'nopi'],
    bathroom: ['bath vela', 'baru veli'],
    call_son: ['abba phon chey', 'abai pon'],
    yes: ['avu', 'aunu'],
    no: ['kadu', 'kaa du'],
    help: ['saya cheyy', 'sayam'],
    breathe: ['upi aada ledu', 'oopi ledu'],
    chest_pain: ['chati nopi', 'chaati noppi'],
    fan_on: ['fan vey', 'pan ve'],
    tea: ['naku ti kava', 'tee kaava'],
    fine: ['nenu bagu', 'baagunna'],
  },
  hi: {
    water: ['muje pan chai', 'pani chai', 'mu pani'],
    medicine: ['dava tam', 'dawa ka tai'],
    pain: ['dad ho a', 'dar ho rah'],
    bathroom: ['bat jana', 'batu jan'],
    call_son: ['bete fon', 'bete ko pon laga'],
    yes: ['ha', 'aa'],
    no: ['nai', 'na hi'],
    help: ['madad ka', 'mada'],
    breathe: ['sas nai a', 'saas nahi'],
    tea: ['muje cha chahi', 'mujhe chaay'],
    fine: ['mai tik hu', 'mai tee hoo'],
  },
};

// Sample history for the progress chart in the demo profile (clearly labelled
// "sample data" in the UI). Accuracy rises as the profile learns.
export function demoHistory(lang, phraseIds, now = Date.now()) {
  const events = [];
  const day = 86400000;
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let d = 20; d >= 1; d--) {
    const count = 4 + Math.floor(rnd() * 6);
    const accuracy = 0.42 + (0.4 * (20 - d)) / 19;
    for (let k = 0; k < count; k++) {
      const correct = rnd() < accuracy;
      const pid = phraseIds[Math.floor(rnd() * phraseIds.length)];
      events.push({
        id: `demo-ev-${lang}-${d}-${k}`,
        ts: now - d * day + k * 3600000,
        lang,
        sample: true,
        chosen: { phraseId: pid, text: '' },
        rank: correct ? 0 : 1,
        confidence: correct ? 0.6 + rnd() * 0.35 : 0.3 + rnd() * 0.3,
        asrCorrect: rnd() < 0.3,
        acousticCorrect: correct || rnd() < 0.3,
        reviewed: true,
      });
    }
  }
  return events;
}
