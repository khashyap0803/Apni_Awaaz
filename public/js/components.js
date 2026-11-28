// Reusable pieces of UI.
import { h, icon, pct } from './ui.js';
import { t, en } from './i18n.js';
import { langOf } from './data/languages.js';
import { profile } from './profile.js';
import { speak } from './speech.js';

export function micErrorMessage(err) {
  switch (err?.code) {
    case 'denied':
      return 'Microphone permission is blocked. Allow the microphone from the lock icon in the address bar, then try again.';
    case 'nomic':
      return 'No microphone was found on this device.';
    case 'insecure':
      return 'The microphone only works on https:// or http://localhost.';
    case 'unsupported':
      return 'This browser cannot record audio. Please use Chrome or Edge.';
    default:
      return err?.message || 'Could not use the microphone.';
  }
}

// Label with an English subtitle when the interface is not English.
export function label(key, extraClass = '') {
  const sub = en(key) === t(key) ? '' : en(key);
  return h('span', { class: `label ${extraClass}`.trim() }, h('span', { class: 'label-main' }, t(key)), sub ? h('span', { class: 'label-sub' }, sub) : null);
}

export function phraseText(phrase, { size = 'lg' } = {}) {
  const L = langOf(phrase.lang);
  return h(
    'div',
    { class: `phrase-text ${size}` },
    h('div', { class: 'native', dir: L.rtl ? 'rtl' : 'auto' }, phrase.text),
    phrase.roman ? h('div', { class: 'roman' }, phrase.roman) : null,
    phrase.meaning ? h('div', { class: 'meaning' }, phrase.meaning) : null
  );
}

export function sentenceText(text, lang, phrase) {
  if (phrase) return phraseText(phrase, { size: 'xl' });
  return h('div', { class: 'phrase-text xl' }, h('div', { class: 'native', dir: langOf(lang).rtl ? 'rtl' : 'auto' }, text));
}

export function confidenceMeter(c) {
  const bucket = c >= 0.7 ? 'high' : c >= 0.45 ? 'medium' : 'low';
  return h(
    'div',
    { class: `meter ${bucket}`, role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(c * 100) },
    h('div', { class: 'meter-track' }, h('div', { class: 'meter-fill', style: { width: `${Math.round(c * 100)}%` } })),
    h('span', { class: 'meter-label' }, `${pct(c)} ${t('sure')}`)
  );
}

export function bar(value, { cls = '', labelText = '' } = {}) {
  const v = value == null ? 0 : Math.max(0, Math.min(1, value));
  return h(
    'div',
    { class: `bar ${cls}` },
    h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: { width: `${Math.round(v * 100)}%` } })),
    h('span', { class: 'bar-label' }, labelText || pct(value))
  );
}

export function phraseTile(phrase, onPick, { showCount = false } = {}) {
  const L = langOf(phrase.lang);
  const n = profile.recordingsFor(phrase.id).length;
  return h(
    'button',
    { class: `tile${phrase.urgent ? ' urgent' : ''}`, onclick: () => onPick(phrase) },
    h('span', { class: 'tile-icon', 'aria-hidden': 'true' }, phrase.icon || '💬'),
    h('span', { class: 'tile-text', dir: L.rtl ? 'rtl' : 'auto' }, phrase.text),
    phrase.roman ? h('span', { class: 'tile-roman' }, phrase.roman) : phrase.meaning ? h('span', { class: 'tile-roman' }, phrase.meaning) : null,
    showCount ? h('span', { class: `tile-count${n ? '' : ' none'}` }, n ? `${n} 🎙` : 'not taught') : null
  );
}

// Full-screen list of all phrases to pick from.
export function phrasePicker(lang, onPick, { title = 'What did you mean?' } = {}) {
  const overlay = h('div', { class: 'sheet-overlay', onclick: (e) => e.target === overlay && close() });
  const close = () => overlay.remove();
  const grid = h(
    'div',
    { class: 'tile-grid' },
    profile.phrasesFor(lang).map((p) =>
      phraseTile(p, (picked) => {
        close();
        onPick(picked);
      })
    )
  );
  overlay.append(
    h(
      'div',
      { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('x'))),
      grid
    )
  );
  document.body.append(overlay);
  return close;
}

export function listenButton(text, lang) {
  return h(
    'button',
    { class: 'btn ghost small', onclick: () => speak(text, lang, { rate: profile.settings.rate, cloud: profile.settings.cloudVoice }) },
    icon('speaker', 20),
    t('listen')
  );
}

// A button that opens the file picker for audio (a real <input type="file">,
// so it works with keyboards, screen readers and automation).
export function audioFileButton(text, onFiles, { multiple = false, cls = 'btn ghost', accept = 'audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.webm' } = {}) {
  const input = h('input', {
    type: 'file',
    accept,
    multiple,
    class: 'visually-hidden',
    'aria-label': text,
    onchange: async () => {
      const files = [...(input.files || [])];
      input.value = '';
      if (files.length) await onFiles(files);
    },
  });
  return h('label', { class: `${cls} file-btn` }, input, icon('upload', 20), h('span', null, text));
}

export function familyPhoneDigits() {
  const d = (profile.settings.familyPhone || '').replace(/\D/g, '');
  if (!d) return '';
  return d.length === 10 ? `91${d}` : d;
}

export function engineStatusList(engines) {
  return h(
    'ul',
    { class: 'engine-list' },
    Object.entries(engines).map(([key, e]) =>
      h(
        'li',
        { class: `engine ${e.ready ? 'on' : 'off'}` },
        h('span', { class: 'dot', 'aria-hidden': 'true' }),
        h('span', { class: 'engine-name' }, e.label || key),
        h('span', { class: 'engine-state' }, e.ready ? (e.model ? `on · ${e.model}` : 'on') : e.message === 'offline' ? 'offline' : `key not set${e.message ? ` (${e.message.replace(' not set', '')})` : ''}`)
      )
    )
  );
}
