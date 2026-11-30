// The confirmed sentence: spoken aloud clearly, ready to send or call with.
// Afterwards the app can ask by voice, "Send this to Ravi on WhatsApp?" (or,
// for an emergency, "Call Ravi now?"), so the whole flow works hands-free.
import { setChildren, h, icon, toast } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { speak, stopSpeaking } from '../speech.js';
import { langOf } from '../data/languages.js';
import { t, tIn, hasUiStrings } from '../i18n.js';
import { familyPhoneDigits, label, sentenceText } from '../components.js';
import { canAnswerByVoice, decideYesNo, listenYesNo } from '../yesno.js';
import { recorder } from '../audio/recorder.js';
import { playSample, sampleAnswer, sampleAudio, stopSample } from '../samples.js';

export function renderDone(root) {
  const d = app.done;
  if (!d) return go('home');
  const L = langOf(d.lang);
  const settings = profile.settings;
  const voiceOpts = { rate: settings.rate, cloud: settings.cloudVoice };
  const say = () => speak(d.text, d.lang, voiceOpts);
  const phone = familyPhoneDigits();
  const familyName = settings.familyName || t('callFamily');
  const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(d.text)}`;
  const telUrl = `tel:+${phone}`;
  let destroyed = false;

  const callFamily = () => {
    if (!phone) {
      toast('Add a family phone number first.');
      return go('family');
    }
    location.href = telUrl;
  };
  const whatsapp = () => {
    window.open(waUrl, '_blank', 'noopener');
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

  // ----- "Send this to Ravi on WhatsApp?" -----
  const action = d.urgent ? 'call' : 'whatsapp';
  const name = settings.familyName || tIn(d.lang, 'yourFamily');
  const ask = (key) => (hasUiStrings(d.lang) ? tIn(d.lang, key, { name }) : t(key, { name }));
  const askText = h('p', { class: 'ask-text', role: 'status', 'aria-live': 'polite' });
  const listening = h('p', { class: 'voice-hint', hidden: true }, icon('mic', 18), ' ', t('listeningYesNo'));
  const openNow = () => app.openExternal(action === 'call' ? telUrl : waUrl);
  const nudge = h('button', { class: 'btn primary', hidden: true, onclick: openNow }, icon(action === 'call' ? 'phone' : 'chat', 20), t('tapIfNothing'));
  const askCard = h(
    'div',
    { class: 'ask-card', hidden: true },
    askText,
    listening,
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn primary', onclick: () => answered('yes') }, icon('check', 20), t('yes')),
      h('button', { class: 'btn ghost', onclick: () => answered('no') }, icon('x', 20), t('no'))
    ),
    nudge
  );

  let asked = false;
  function answered(answer) {
    if (!asked || destroyed) return;
    asked = false;
    if (recorder.state === 'recording') recorder.cancel();
    listening.hidden = true;
    if (answer === 'yes') {
      openNow();
      nudge.hidden = false;
    } else if (answer === 'no') askText.textContent = ask('notSent');
  }

  async function afterSpeaking() {
    if (destroyed || !phone || settings.afterConfirm === 'off') return;
    askCard.hidden = false;
    if (settings.afterConfirm === 'auto') {
      askText.textContent = action === 'call' ? `${t('callFamily')}…` : 'WhatsApp…';
      openNow();
      nudge.hidden = false;
      return;
    }
    asked = true;
    const question = ask(action === 'call' ? 'askCall' : 'askWhatsapp');
    askText.textContent = question;
    await speak(question, d.lang, voiceOpts);
    if (destroyed || !asked) return;
    // Demo with a sample voice: the sample person says "avunu" to sending.
    if (d.sample) {
      const rel = await sampleAnswer(d.lang, 'yes');
      if (!rel || destroyed || !asked) return;
      listening.hidden = false;
      const [samples] = await Promise.all([sampleAudio(rel), playSample(rel)]);
      const res = await decideYesNo(samples, d.lang);
      listening.hidden = true;
      if (res.answer) answered(res.answer);
      return;
    }
    // Only when someone is at the microphone (not typed text or an uploaded file).
    if (!settings.voiceConfirm || !d.atMic || !canAnswerByVoice(d.lang)) return;
    listening.hidden = false;
    const answer = await listenYesNo(d.lang, { isActive: () => asked && !destroyed });
    listening.hidden = true;
    if (answer) answered(answer);
    else if (asked) askText.textContent = `${question} ${t('notCaught')}`;
  }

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
      askCard,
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

  say().then(afterSpeaking);
  return () => {
    destroyed = true;
    asked = false;
    if (recorder.state === 'recording') recorder.cancel();
    stopSpeaking();
    stopSample();
  };
}
