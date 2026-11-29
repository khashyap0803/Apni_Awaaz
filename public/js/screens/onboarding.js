// First run: choose a language (by tapping or by saying it), then choose
// between teaching your voice and trying the demo profile.
import { setChildren, h, icon, toast } from '../ui.js';
import { app, go } from '../state.js';
import { LANGUAGES, langOf } from '../data/languages.js';
import { profile } from '../profile.js';
import { BrowserASR, speak } from '../speech.js';
import { t } from '../i18n.js';
import { ESSENTIAL_COUNT } from '../data/phrases.js';
import { sampleVoiceButton } from './home.js';

const ALIASES = {
  te: ['telugu', 'తెలుగు'],
  hi: ['hindi', 'हिंदी', 'हिन्दी'],
  en: ['english', 'inglish'],
  ta: ['tamil', 'தமிழ்'],
  kn: ['kannada', 'ಕನ್ನಡ'],
  ml: ['malayalam', 'മലയാളം'],
  bn: ['bengali', 'bangla', 'বাংলা'],
  mr: ['marathi', 'मराठी'],
  gu: ['gujarati', 'ગુજરાતી'],
  pa: ['punjabi', 'ਪੰਜਾਬੀ'],
  od: ['odia', 'oriya', 'ଓଡ଼ିଆ'],
  as: ['assamese', 'অসমীয়া'],
  ur: ['urdu', 'اردو'],
};

async function chooseLanguage(id) {
  await profile.saveSettings({ lang: id });
  await profile.ensureStarter(id);
  app.setLang(id);
  go(profile.settings.onboarded ? 'home' : 'intro');
}

export function renderWelcome(root) {
  const prompt = async () => {
    await speak('మీ భాష చెప్పండి', 'te', { rate: 0.9 });
    await speak('अपनी भाषा बोलिए', 'hi', { rate: 0.9 });
    await speak('Say your language', 'en', { rate: 0.9 });
  };

  let voiceBtn = null;
  if (BrowserASR.supported()) {
    voiceBtn = h('button', { class: 'btn ghost', onclick: voicePick }, icon('mic', 20), 'Say it: "Telugu", "Hindi"…');
  }
  async function voicePick() {
    const asr = new BrowserASR();
    voiceBtn.disabled = true;
    voiceBtn.textContent = 'Listening…';
    asr.start('en-IN');
    const text = await new Promise((r) => setTimeout(async () => r(await asr.stop()), 3500));
    voiceBtn.disabled = false;
    setChildren(voiceBtn, icon('mic', 20), 'Say it: "Telugu", "Hindi"…');
    const lower = (text || '').toLowerCase();
    const hit = Object.entries(ALIASES).find(([, names]) => names.some((n) => lower.includes(n)));
    if (hit) chooseLanguage(hit[0]);
    else toast(text ? `Heard "${text}". Please tap your language.` : 'Did not catch that. Please tap your language.');
  }

  root.append(
    h(
      'section',
      { class: 'welcome' },
      h(
        'div',
        { class: 'hero' },
        h('img', { src: '/icons/icon.svg', alt: '', class: 'hero-logo', width: 88, height: 88 }),
        h('h1', null, 'Apni Awaaz'),
        h('p', { class: 'hero-sub' }, 'మీ గొంతు · आपकी आवाज़ · Your own voice'),
        h('p', { class: 'hero-copy' }, 'Speech recognition that learns how you speak, so people, phones and apps can understand you.')
      ),
      h(
        'div',
        { class: 'prompt-row' },
        h('button', { class: 'btn ghost', onclick: prompt }, icon('speaker', 20), 'మీ భాష చెప్పండి · अपनी भाषा बोलिए · Say your language'),
        voiceBtn
      ),
      h(
        'div',
        { class: 'lang-grid' },
        LANGUAGES.map((l) =>
          h(
            'button',
            { class: `lang-btn${l.id === 'te' ? ' featured' : ''}`, onclick: () => chooseLanguage(l.id) },
            h('span', { class: 'native', dir: l.rtl ? 'rtl' : 'auto' }, l.native),
            h('span', { class: 'en' }, l.name)
          )
        )
      )
    )
  );
}

export function renderIntro(root) {
  const L = langOf(app.lang);
  const name = h('input', { type: 'text', id: 'fam-name', placeholder: 'e.g. Ravi (son)', value: profile.settings.familyName, autocomplete: 'off' });
  const phone = h('input', { type: 'tel', id: 'fam-phone', placeholder: '10-digit mobile number', value: profile.settings.familyPhone, inputmode: 'tel', autocomplete: 'off' });

  const saveFamily = () => profile.saveSettings({ familyName: name.value.trim(), familyPhone: phone.value.trim() });

  const startTeaching = async () => {
    await saveFamily();
    await profile.saveSettings({ onboarded: true });
    go('teach');
  };

  const tryDemo = async (btn) => {
    btn.disabled = true;
    await saveFamily();
    await profile.loadDemo();
    if (!['te', 'hi'].includes(app.lang)) {
      await profile.saveSettings({ lang: 'te' });
      app.setLang('te');
    }
    await profile.saveSettings({ onboarded: true });
    toast('Demo profile loaded (Telugu + Hindi).');
    go('home');
  };

  root.append(
    h(
      'section',
      { class: 'intro' },
      h('h1', null, 'How Apni Awaaz works'),
      h('p', { class: 'muted' }, `Language: ${L.native} (${L.name})`),
      h(
        'ol',
        { class: 'steps' },
        h('li', null, h('strong', null, 'Teach'), h('span', null, `Say ${ESSENTIAL_COUNT} everyday phrases, twice each (about 5 minutes). A family member can help. Pause any time.`)),
        h('li', null, h('strong', null, 'Speak'), h('span', null, 'Press one big button and speak your way. The app compares it with your own recordings, not with "normal" speech.')),
        h('li', null, h('strong', null, 'Share'), h('span', null, 'Confirm with a tap or by saying yes. Then it speaks clearly for you, sends a WhatsApp or calls family.')),
        h('li', null, h('strong', null, 'It learns'), h('span', null, 'Every confirmation teaches it, so it understands you better each week.'))
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Family contact (optional)'),
        h('p', { class: 'muted small' }, 'Used for the "Call family" and WhatsApp buttons. Stays on this phone.'),
        h('label', { for: 'fam-name' }, 'Name'),
        name,
        h('label', { for: 'fam-phone' }, 'Phone'),
        phone
      ),
      h(
        'div',
        { class: 'stack' },
        h('button', { class: 'btn primary big', onclick: startTeaching }, icon('mic', 24), t('teach')),
        sampleVoiceButton(app.lang, {
          label: 'Try a sample voice (imitated impaired speech, no microphone needed)',
          after: async () => {
            await saveFamily();
            await profile.saveSettings({ onboarded: true });
          },
        }),
        h('button', { class: 'btn ghost', onclick: (e) => tryDemo(e.currentTarget) }, icon('sparkles', 20), 'Try the demo profile (type what speech AI heard)')
      ),
      h('p', { class: 'muted small center' }, icon('lock', 14), ' Your recordings are stored only on this device.')
    )
  );
}
