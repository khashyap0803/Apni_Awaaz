// Health conditions a person can set in their profile. Each one:
//   - adds phrases that matter for it (an asthma patient needs "inhaler"),
//     taught right after the 10 essentials and shown first in quick phrases;
//   - gives its related phrases a small head start in recognition, which
//     breaks near-ties (it never overrides a clear match);
//   - tells the LLM, so a garbled "inhal..." is read the right way.

export const CONDITIONS = [
  { id: 'asthma', name: 'Asthma / COPD', icon: '🫁', boost: ['breathe', 'call_doctor', 'help'], phrases: ['inhaler', 'nebulizer'] },
  { id: 'cardiac', name: 'Heart disease', icon: '🫀', boost: ['chest_pain', 'call_doctor', 'dizzy', 'help'], phrases: ['heart_tablet', 'sweating'] },
  { id: 'diabetes', name: 'Diabetes', icon: '🩸', boost: ['dizzy', 'medicine', 'hungry'], phrases: ['sugar_low', 'sweet'] },
  { id: 'stroke', name: 'Stroke', icon: '🧠', boost: ['help', 'fell', 'medicine', 'call_doctor'], phrases: ['numb'] },
  { id: 'parkinsons', name: "Parkinson's", icon: '🤲', boost: ['medicine', 'fell', 'sit_up'], phrases: ['cant_move'] },
];

// [native text, romanised]; urgent phrases open the emergency screen.
const PHRASES = {
  inhaler: { icon: '💨', urgent: true, te: ['నా ఇన్హేలర్ ఇవ్వండి', 'Naa inhaler ivvandi'], hi: ['मेरा इनहेलर दो', 'Mera inhaler do'], en: ['Give me my inhaler'] },
  nebulizer: { icon: '😷', urgent: true, te: ['నెబ్యులైజర్ పెట్టండి', 'Nebulizer pettandi'], hi: ['नेबुलाइज़र लगाओ', 'Nebulizer lagao'], en: ['Start my nebulizer'] },
  heart_tablet: { icon: '💊', urgent: true, te: ['నా గుండె మాత్ర ఇవ్వండి', 'Naa gunde maatra ivvandi'], hi: ['मेरी दिल की गोली दो', 'Meri dil ki goli do'], en: ['Give me my heart tablet'] },
  sweating: { icon: '💦', urgent: true, te: ['నాకు బాగా చెమటలు పడుతున్నాయి', 'Naaku baaga chematalu padutunnaayi'], hi: ['मुझे बहुत पसीना आ रहा है', 'Mujhe bahut paseena aa raha hai'], en: ['I am sweating a lot'] },
  sugar_low: { icon: '🩸', urgent: true, te: ['నాకు షుగర్ తగ్గింది', 'Naaku sugar taggindi'], hi: ['मेरी शुगर कम हो गई', 'Meri sugar kam ho gayi'], en: ['My sugar is low'] },
  sweet: { icon: '🍬', te: ['ఏదైనా తీపి ఇవ్వండి', 'Edaina teepi ivvandi'], hi: ['कुछ मीठा दो', 'Kuch meetha do'], en: ['Give me something sweet'] },
  numb: { icon: '🫥', urgent: true, te: ['ఒక వైపు తిమ్మిరిగా ఉంది', 'Oka vaipu timmiriga undi'], hi: ['एक तरफ़ सुन्न हो गया है', 'Ek taraf sunn ho gaya hai'], en: ['One side feels numb'] },
  cant_move: { icon: '🧍', te: ['నేను కదలలేకపోతున్నాను', 'Nenu kadalalekapotunnaanu'], hi: ['मैं हिल नहीं पा रहा', 'Main hil nahin pa raha'], en: ['I cannot move'] },
};

const ALIASES = {
  hi: { cant_move: ['मैं हिल नहीं पा रही', 'main hil nahin pa rahi'], sugar_low: ['sugar low hai', 'शुगर लो है'] },
  te: { sugar_low: ['sugar low ayindi', 'షుగర్ లో అయింది'], inhaler: ['inhaler ivvu', 'ఇన్హేలర్ ఇవ్వు'] },
};

export const conditionOf = (id) => CONDITIONS.find((c) => c.id === id) || null;

// Phrases the chosen conditions add, in one language. They come right after
// the 10 essentials (order 9.9...), so teaching reaches them next.
export function conditionPhrases(lang, ids) {
  const out = [];
  const seen = new Set();
  let k = 0;
  for (const id of ids || []) {
    const c = conditionOf(id);
    if (!c) continue;
    for (const concept of c.phrases) {
      const p = PHRASES[concept];
      const entry = p?.[lang];
      if (!entry || seen.has(concept)) continue;
      seen.add(concept);
      const [text, roman] = entry;
      out.push({
        id: `${lang}:${concept}`,
        lang,
        concept,
        text,
        roman: roman && roman !== text ? roman : '',
        meaning: lang === 'en' ? '' : p.en[0],
        icon: p.icon,
        urgent: !!p.urgent,
        order: 9.9 + k++ / 100,
        essential: false,
        custom: false,
        pinned: false,
        condition: id,
        aliases: ALIASES[lang]?.[concept] || [],
      });
    }
  }
  return out;
}

// Concepts that get a head start in recognition for these conditions.
export function boostedConcepts(ids) {
  const set = new Set();
  for (const id of ids || []) {
    const c = conditionOf(id);
    if (!c) continue;
    for (const x of [...c.boost, ...c.phrases]) set.add(x);
  }
  return set;
}

// How much of a head start: enough to break a near-tie, never more.
export const CONDITION_PRIOR = 1.12;
