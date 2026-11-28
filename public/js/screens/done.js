// The confirmed sentence: spoken aloud clearly, ready to send or call with.
import { setChildren, h, icon, toast } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { speak, stopSpeaking } from '../speech.js';
import { langOf } from '../data/languages.js';
import { t } from '../i18n.js';
import { familyPhoneDigits, label, sentenceText } from '../components.js';

export function renderDone(root) {
  const d = app.done;
  if (!d) return go('home');
  const L = langOf(d.lang);
  const say = () => speak(d.text, d.lang, { rate: profile.settings.rate, cloud: profile.settings.cloudVoice });
  const phone = familyPhoneDigits();
  const familyName = profile.settings.familyName || t('callFamily');

  const callFamily = () => {
    if (!phone) {
      toast('Add a family phone number first.');
      return go('family');
    }
    location.href = `tel:+${phone}`;
  };
  const whatsapp = () => {
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(d.text)}`;
    window.open(url, '_blank', 'noopener');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d.text);
      toast(t('copied'));
    } catch {
      toast('Copy is not allowed here.');
    }
  };

  const saveAsPhrase = async (btn) => {
    btn.disabled = true;
    const p = await profile.addPhrase({ lang: d.lang, text: d.text });
    if (d.feat) await profile.addSample({ phraseId: p.id, feat: d.feat, audio: d.wav ? new Blob([d.wav], { type: 'audio/wav' }) : null, source: 'confirm' });
    toast('Saved as your phrase. It will be recognised next time.');
    setChildren(btn, icon('check', 18), 'Saved');
  };

  root.append(
    h(
      'section',
      { class: 'done' },
      d.urgent
        ? h(
            'div',
            { class: 'emergency', role: 'alert' },
            h('div', { class: 'emergency-title' }, icon('alert', 28), t('emergency')),
            h(
              'div',
              { class: 'row' },
              h('button', { class: 'btn danger big', onclick: callFamily }, icon('phone', 22), familyName),
              h('a', { class: 'btn danger-outline big', href: 'tel:112' }, icon('phone', 22), '112')
            )
          )
        : null,
      h('div', { class: 'done-card' }, h('div', { class: 'done-check', 'aria-hidden': 'true' }, icon('check', 30)), sentenceText(d.text, d.lang, d.phrase)),
      h(
        'div',
        { class: 'action-grid' },
        h('button', { class: 'action', onclick: say }, icon('speaker', 30), label('speakAloud')),
        h('button', { class: 'action', onclick: whatsapp }, icon('chat', 30), label('whatsapp')),
        h('button', { class: 'action', onclick: callFamily }, icon('phone', 30), label('callFamily')),
        h('button', { class: 'action', onclick: copy }, icon('copy', 30), label('copy'))
      ),
      d.free ? h('button', { class: 'btn ghost', onclick: (e) => saveAsPhrase(e.currentTarget) }, icon('plus', 18), t('saveAsPhrase')) : null,
      h('button', { class: 'btn primary big', onclick: () => go('home') }, icon('mic', 24), t('speakAnother')),
      h('p', { class: 'muted small center' }, `${L.native} · ${d.source === 'quick' ? t('phrases') : t('learned')}`)
    )
  );

  say();
  return () => stopSpeaking();
}
