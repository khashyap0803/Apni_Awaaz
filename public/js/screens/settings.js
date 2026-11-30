// Settings: language, voice, recording, engines (and their keys), demo, reset.
import { setChildren, h, icon, toast, confirmDialog } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { api } from '../api.js';
import { LANGUAGES, langOf } from '../data/languages.js';
import { speak, hasDeviceVoice } from '../speech.js';
import { t } from '../i18n.js';
import { engineStatusList } from '../components.js';
import { recorder, MicRecorder } from '../audio/recorder.js';
import { CONDITIONS, conditionPhrases } from '../data/conditions.js';

// Health conditions: each adds its own phrases and gives related phrases a
// small head start in recognition (data/conditions.js).
function conditionsCard(lang) {
  const chosen = new Set(profile.settings.conditions || []);
  const boxes = CONDITIONS.map((c) => {
    const input = h('input', {
      type: 'checkbox',
      id: `cond-${c.id}`,
      checked: chosen.has(c.id),
      onchange: async () => {
        if (input.checked) chosen.add(c.id);
        else chosen.delete(c.id);
        await profile.saveSettings({ conditions: [...chosen] });
        const { added } = await profile.syncConditionPhrases(lang);
        toast(added ? `Added ${added} phrase${added > 1 ? 's' : ''} for ${c.name}. Teach them in Teach my voice.` : 'Saved');
      },
    });
    const adds = conditionPhrases('en', [c.id]).map((p) => p.text).join(' · ');
    return h('label', { class: 'switch-row', for: `cond-${c.id}` }, h('span', null, h('strong', null, `${c.icon} ${c.name}`), h('span', { class: 'muted small' }, `Adds: ${adds}`)), input);
  });
  return h(
    'div',
    { class: 'card' },
    h('h2', null, 'Health conditions'),
    h('p', { class: 'muted small' }, 'Adds the phrases this person will need, shows their emergency phrases first, and helps recognition choose them when it is unsure.'),
    h('div', { class: 'condition-list' }, boxes)
  );
}

function afterConfirmPicker() {
  const select = h(
    'select',
    { id: 'set-after', onchange: () => profile.saveSettings({ afterConfirm: select.value }) },
    [
      ['ask', 'Ask by voice: "Send to … on WhatsApp?" (or "Call …?" in an emergency)'],
      ['auto', 'Do it straight away'],
      ['off', 'Do nothing'],
    ].map(([v, text]) => h('option', { value: v, selected: profile.settings.afterConfirm === v }, text))
  );
  return h('div', { class: 'mic-row' }, h('label', { for: 'set-after' }, h('strong', null, 'After a sentence is confirmed')), select, h('p', { class: 'muted small' }, 'Needs a family phone number (Family screen). WhatsApp opens with the sentence typed in; a call opens the dialer.'));
}

// Microphone choice: Chrome otherwise keeps the mic picked at the permission
// prompt, even after a better one is plugged in.
function micPicker() {
  const select = h('select', { id: 'set-mic', 'aria-label': 'Microphone' }, h('option', { value: '' }, 'Browser default'));
  const note = h('p', { class: 'muted small' });
  MicRecorder.inputs().then((list) => {
    const named = list.filter((d) => d.label);
    if (!named.length) {
      note.textContent = 'Allow the microphone once (press the big button on the home screen), then choose it here.';
      return;
    }
    for (const d of named) select.append(h('option', { value: d.deviceId, selected: d.deviceId === profile.settings.micDeviceId }, d.label));
    note.textContent = 'After changing the microphone, teach your phrases again: each microphone sounds a little different.';
  });
  select.addEventListener('change', async () => {
    await profile.saveSettings({ micDeviceId: select.value });
    recorder.setDevice(select.value);
    toast(select.value ? `Microphone: ${select.selectedOptions[0].textContent}` : 'Microphone: browser default');
  });
  return h('div', { class: 'mic-row' }, h('label', { for: 'set-mic' }, h('strong', null, 'Microphone')), select, note);
}
import { sampleVoiceButton } from './home.js';

function toggle(key, title, help, after) {
  const input = h('input', {
    type: 'checkbox',
    role: 'switch',
    checked: profile.settings[key],
    id: `set-${key}`,
    onchange: () => {
      profile.saveSettings({ [key]: input.checked });
      after?.(input.checked);
    },
  });
  return h('label', { class: 'switch-row', for: `set-${key}` }, h('span', null, h('strong', null, title), h('span', { class: 'muted small' }, help)), input);
}

function slider(key, title, { min, max, step, fmt }) {
  const out = h('output', null, fmt(profile.settings[key]));
  const input = h('input', {
    type: 'range',
    min,
    max,
    step,
    value: profile.settings[key],
    id: `set-${key}`,
    oninput: () => (out.textContent = fmt(Number(input.value))),
    onchange: () => profile.saveSettings({ [key]: Number(input.value) }),
  });
  return h('div', { class: 'slider-row' }, h('label', { for: `set-${key}` }, h('strong', null, title), out), input);
}

export function renderSettings(root) {
  const lang = app.lang;
  const L = langOf(lang);

  const langSelect = h(
    'select',
    {
      id: 'set-lang',
      onchange: async () => {
        await profile.saveSettings({ lang: langSelect.value });
        await profile.ensureStarter(langSelect.value);
        app.setLang(langSelect.value);
        toast(`Language: ${langOf(langSelect.value).name}`);
        go('settings');
      },
    },
    LANGUAGES.map((l) => h('option', { value: l.id, selected: l.id === lang }, `${l.native} · ${l.name}`))
  );

  const voiceNote = h('p', { class: 'muted small' });
  hasDeviceVoice(lang).then((ok) => {
    const cloud = api.cloudTts && L.cloudTts;
    voiceNote.textContent = cloud
      ? 'Speaking with the Sarvam cloud voice. Phrases you have heard are cached for offline use.'
      : ok
        ? `Speaking with this phone's ${L.name} voice.`
        : `This device has no ${L.name} voice, so sentences are shown as text. Add SARVAM_API_KEY for a cloud voice, or install a ${L.name} voice in your phone settings.`;
  });

  const engines = h('div', null, engineStatusList(api.status.engines));
  const refresh = h(
    'button',
    {
      class: 'btn ghost small',
      onclick: async () => {
        await api.refreshStatus();
        setChildren(engines, engineStatusList(api.status.engines));
        app.refreshHeader?.();
        toast(api.status.reachable ? 'Engine status updated' : 'Server not reachable (offline mode)');
      },
    },
    icon('refresh', 16),
    'Refresh'
  );

  const demoBtn = profile.settings.demo
    ? h(
        'button',
        {
          class: 'btn ghost',
          onclick: async () => {
            await profile.removeDemo();
            toast('Demo data removed');
            go('settings');
          },
        },
        'Remove demo data'
      )
    : h(
        'button',
        {
          class: 'btn ghost',
          onclick: async () => {
            await profile.loadDemo();
            toast('Demo profile loaded (Telugu + Hindi)');
            go('home');
          },
        },
        icon('sparkles', 18),
        'Load demo profile'
      );

  root.append(
    h(
      'section',
      { class: 'settings' },
      h('h1', null, t('settings')),
      h('div', { class: 'card' }, h('h2', null, 'Language'), h('label', { for: 'set-lang' }, 'Speaking language'), langSelect),
      conditionsCard(lang),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Voice'),
        slider('rate', 'Speaking speed', { min: 0.6, max: 1.3, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` }),
        h('button', { class: 'btn ghost small', onclick: () => speak(profile.phrasesFor(lang)[0]?.text || 'Hello', lang, { rate: profile.settings.rate, cloud: profile.settings.cloudVoice }) }, icon('speaker', 16), 'Test voice'),
        voiceNote,
        toggle('cloudVoice', 'Use cloud voice', 'Clearer Indian-language voice when SARVAM_API_KEY is set.')
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Listening'),
        micPicker(),
        slider('pauseMs', 'Wait before stopping', { min: 1200, max: 5000, step: 100, fmt: (v) => `${(v / 1000).toFixed(1)} s pause` }),
        slider('repsPerPhrase', 'Recordings per phrase when teaching', { min: 1, max: 3, step: 1, fmt: (v) => `${v}×` }),
        toggle('voiceConfirm', 'Answer yes / no by voice', 'After reading a guess back, listen for "avunu", "haan" or "yes": the person\'s own taught yes / no, or any clear yes.'),
        afterConfirmPicker(),
        toggle('browserAsr', 'Use browser speech recognition', 'Free, no key. Used when no cloud speech key is set. In Chrome, the browser sends this audio to Google to transcribe.'),
        toggle('keepAudio', 'Keep recordings for family review', 'Stored only on this phone.'),
        toggle('browserFilters', 'Browser noise filter', 'Off is better for unclear speech. Turn on only for steady noise such as a fan or a cooler, then teach your phrases again.', (on) => recorder.setBrowserFilters(on))
      ),
      h('div', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', null, 'Engines'), refresh), engines, h('p', { class: 'muted small' }, 'Cloud engines switch on when their keys are in the server .env file (see README). Without keys, Apni Awaaz runs on-device.')),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Demo'),
        h('p', { class: 'muted small' }, `Sample voice: recordings of imitated impaired speech teach the 10 essential phrases in ${L.name}, then you can play new ones and see them understood.`),
        profile.settings.sampleVoice?.[lang]
          ? h(
              'button',
              {
                class: 'btn ghost',
                onclick: async () => {
                  await profile.removeSampleVoice(lang);
                  toast('Sample voice removed');
                  go('settings');
                },
              },
              'Remove sample voice'
            )
          : sampleVoiceButton(lang, { label: 'Load sample voice' }),
        h('p', { class: 'muted small' }, 'Demo profile: sample "what speech AI heard" history in Telugu and Hindi, to try by typing.'),
        demoBtn
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Privacy'),
        h(
          'p',
          { class: 'small' },
          'Your recordings, voice profile and history are stored only in this browser. Audio leaves the phone only to be transcribed: to the server when a cloud speech key is set (it is not stored there), or to the browser maker when browser speech recognition is on. The sound model itself never needs the internet.'
        ),
        profile.persistent ? null : h('p', { class: 'small danger-text' }, 'This browser is blocking storage: your profile will be lost when you close the tab.')
      ),
      h(
        'div',
        { class: 'card danger-zone' },
        h('h2', null, 'Reset'),
        h(
          'button',
          {
            class: 'btn danger',
            onclick: async () => {
              if (!(await confirmDialog('Delete all phrases, recordings and history from this phone? This cannot be undone.', { ok: 'Delete everything', danger: true }))) return;
              await profile.resetAll();
              go('welcome');
            },
          },
          icon('trash', 18),
          'Delete everything'
        )
      ),
      h('p', { class: 'muted small center' }, `Apni Awaaz v${api.status.version || '1.0.0'} · Team VoIP – Voice of India Protocol`)
    )
  );
}
