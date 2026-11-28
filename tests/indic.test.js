// Telugu and Hindi: phrase data, code-mixed transcripts, demo data, yes/no.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { starterPhrases } from '../public/js/data/phrases.js';
import { DEMO_HEARD } from '../public/js/data/demo.js';
import { yesWords, noWords } from '../public/js/data/languages.js';
import { scoreTranscript, detectYesNo } from '../public/js/engine/textmatch.js';

const phraseList = (lang) => starterPhrases(lang).map((p) => ({ id: p.id, text: p.text, roman: p.roman, aliases: p.aliases }));
const top = (text, lang, history = []) => scoreTranscript(text, phraseList(lang), history)[0]?.phraseId;

for (const lang of ['te', 'hi']) {
  test(`${lang}: all 30 phrases exist, and each one's text, romanisation and aliases match itself`, () => {
    const ps = starterPhrases(lang);
    assert.equal(ps.length, 30);
    for (const p of ps) {
      assert.equal(top(p.text, lang), p.id, `native text of ${p.concept}`);
      assert.equal(top(p.roman, lang), p.id, `roman text of ${p.concept}`);
      for (const a of p.aliases) assert.equal(top(a, lang), p.id, `alias "${a}" of ${p.concept}`);
    }
  });

  test(`${lang}: every demo "misheard" entry maps to the intended phrase from the rest of the history`, () => {
    const all = [];
    for (const [concept, list] of Object.entries(DEMO_HEARD[lang])) for (const heard of list) all.push({ phraseId: `${lang}:${concept}`, heard });
    for (let i = 0; i < all.length; i++) {
      const history = all.filter((_, j) => j !== i);
      assert.equal(top(all[i].heard, lang, history), all[i].phraseId, `"${all[i].heard}"`);
    }
  });
}

test('te: realistic transcripts, including Telugu-English mixing', () => {
  const cases = {
    'నాకు నీళ్ళు కావాలి': 'water',
    'నాకు వాటర్ కావాలి': 'water',
    'naaku water kaavali': 'water',
    'Amma, naaku water kaavali': 'water',
    'neellu kaavali': 'water',
    'నొప్పి గా ఉంది': 'pain',
    'doctor ni pilavandi': 'call_doctor',
    'అమ్మా నాకు టీ కావాలి': 'tea',
    'ఫ్యాన్ వేయి': 'fan_on',
    'కూతురికి ఫోన్ చెయ్యి': 'call_daughter',
    'gunde noppi ga undi': 'chest_pain',
    'toilet ki vellali': 'bathroom',
  };
  for (const [text, concept] of Object.entries(cases)) assert.equal(top(text, 'te'), `te:${concept}`, text);
});

test('hi: realistic transcripts, including Hinglish and female verb forms', () => {
  const cases = {
    'मुझे पानी चाहिए': 'water',
    'mujhe paani chahiye': 'water',
    'pani do': 'water',
    'मुझे water चाहिए': 'water',
    'मुझे दर्द है': 'pain',
    'बेटे को फोन करो': 'call_son',
    'doctor ko bulao': 'call_doctor',
    'मुझे चाय दो': 'tea',
    'मैं गिर गई': 'fell',
    'थक गई हूँ': 'tired',
    'बचाओ': 'help',
    'पंखा चलाओ': 'fan_on',
  };
  for (const [text, concept] of Object.entries(cases)) assert.equal(top(text, 'hi'), `hi:${concept}`, text);
});

test('yes / no by voice in Telugu and Hindi, in native script and romanised', () => {
  const te = (t) => detectYesNo(t, yesWords('te'), noWords('te'));
  const hi = (t) => detectYesNo(t, yesWords('hi'), noWords('hi'));
  assert.equal(te('అవును'), 'yes');
  assert.equal(te('avunu'), 'yes');
  assert.equal(te('సరే'), 'yes');
  assert.equal(te('కాదు'), 'no');
  assert.equal(te('kaadu'), 'no');
  assert.equal(hi('हाँ'), 'yes');
  assert.equal(hi('haan ji'), 'yes');
  assert.equal(hi('नहीं'), 'no');
  assert.equal(hi('nahi'), 'no');
});
