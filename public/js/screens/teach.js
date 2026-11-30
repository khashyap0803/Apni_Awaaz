// "Teach my voice": the user says each everyday phrase their own way. Each
// recording becomes a sound template; what speech AI heard becomes a text
// clue. Essentials first, so the app is useful after 10 phrases.
import { setChildren, h, icon, toast } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { recorder } from '../audio/recorder.js';
import { extractFeatures, isQuiet, qualityCheck, SR } from '../audio/dsp.js';
import { encodeWav } from '../audio/wav.js';
import { api } from '../api.js';
import { BrowserASR, speak, stopSpeaking } from '../speech.js';
import { langOf } from '../data/languages.js';
import { ESSENTIAL_COUNT } from '../data/phrases.js';
import { t, tIn, hasUiStrings } from '../i18n.js';
import { audioFileButton, micErrorMessage, phraseText } from '../components.js';
import { decodeAudioFile } from '../audio/decode.js';
import { engineLabel } from '../engine/recognizer.js';

export function renderTeach(root, params = {}) {
  const lang = app.lang;
  const L = langOf(lang);
  const single = params.phraseId ? profile.phrases.get(params.phraseId) : null;
  const list = single ? [single] : profile.phrasesFor(lang);
  const reps = single ? params.reps || 2 : profile.settings.repsPerPhrase;
  const say = (key) => (hasUiStrings(lang) ? tIn(lang, key) : t(key));
  const voiceOpts = () => ({ rate: profile.settings.rate, cloud: profile.settings.cloudVoice });

  if (!list.length) {
    root.append(h('section', { class: 'card' }, h('p', null, 'No phrases for this language yet. Add one in Family → Phrases.'), h('button', { class: 'btn', onclick: () => go('family') }, 'Open Family')));
    return;
  }

  let index = single ? 0 : list.findIndex((p) => profile.recordingsFor(p.id).length < reps);
  if (index < 0) index = 0;
  let got = 0;
  let busy = false;
  let destroyed = false;
  let milestoneShown = profile.phrasesFor(lang).slice(0, ESSENTIAL_COUNT).every((p) => profile.recordingsFor(p.id).length > 0);

  const progressFill = h('div', { class: 'progress-fill' });
  const progressText = h('span', { class: 'progress-text' });
  const card = h('div', { class: 'teach-card' });
  const dots = h('div', { class: 'rep-dots', 'aria-label': 'recordings for this phrase' });
  const status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const heard = h('div', { class: 'heard-box' });
  const ring = h('span', { class: 'ring', 'aria-hidden': 'true' });
  const recBtn = h('button', { class: 'rec-btn', onclick: onRecord, 'aria-label': t('record') }, ring, icon('mic', 44), h('span', { class: 'rec-label' }, t('record')));
  const body = h('div', { class: 'teach-body' });

  root.append(
    h(
      'section',
      { class: 'teach' },
      h(
        'div',
        { class: 'teach-top' },
        h('button', { class: 'icon-btn', 'aria-label': t('doneForNow'), onclick: () => finish(true) }, icon('back')),
        h('div', { class: 'progress' }, h('div', { class: 'progress-track' }, progressFill), progressText)
      ),
      body
    )
  );

  function showPhrase() {
    const p = list[index];
    got = 0;
    const existing = profile.recordingsFor(p.id).length;
    setChildren(body, 
      card,
      dots,
      h('p', { class: 'hint' }, icon('sparkles', 16), ' ', t('sayYourWay')),
      h('div', { class: 'rec-wrap' }, recBtn),
      status,
      heard,
      h('div', { class: 'file-row' }, audioFileButton(t('useVoiceNote'), onFiles, { multiple: true, cls: 'btn ghost small' })),
      h(
        'div',
        { class: 'teach-actions' },
        h('button', { class: 'btn ghost', onclick: () => speak(p.text, lang, voiceOpts()) }, icon('speaker', 20), t('listen')),
        single ? null : h('button', { class: 'btn ghost', disabled: index === 0, onclick: () => move(-1) }, t('back')),
        single ? null : h('button', { class: 'btn ghost', onclick: () => move(1) }, t('skip')),
        h('button', { class: 'btn ghost', onclick: () => finish(true) }, t('doneForNow'))
      )
    );
    setChildren(card, 
      h('div', { class: 'teach-icon', 'aria-hidden': 'true' }, p.icon || '💬'),
      phraseText(p, { size: 'xl' }),
      p.urgent ? h('span', { class: 'badge danger' }, t('emergencyPhrase')) : null,
      existing ? h('span', { class: 'badge' }, `${existing} recording${existing > 1 ? 's' : ''} already`) : null
    );
    setChildren(heard, );
    status.textContent = t('tapToSpeak');
    updateDots();
    updateProgress();
  }

  function updateDots() {
    setChildren(dots, ...Array.from({ length: reps }, (_, i) => h('span', { class: `dot${i < got ? ' done' : ''}` })));
  }

  function updateProgress() {
    const taught = list.filter((p) => profile.recordingsFor(p.id).length > 0).length;
    progressFill.style.width = `${(taught / list.length) * 100}%`;
    progressText.textContent = single ? t('teachingOne') : t('phraseOf', { i: index + 1, n: list.length, t: taught });
  }

  function move(step) {
    if (busy) return;
    stopSpeaking();
    index = Math.max(0, Math.min(list.length - 1, index + step));
    showPhrase();
  }

  async function onRecord() {
    if (recorder.state === 'recording') return recorder.stop();
    if (busy) return;
    busy = true;
    stopSpeaking();
    recBtn.classList.add('recording');
    status.textContent = '…';
    let asr = null;
    if (!api.cloudStt && profile.settings.browserAsr && BrowserASR.supported()) {
      asr = new BrowserASR();
      asr.start(L.bcp47);
    }
    let rec;
    try {
      rec = await recorder.record({
        silenceMs: Math.min(profile.settings.pauseMs, 2200),
        maxMs: 10000,
        onStart: () => (status.textContent = t('listening')),
        onLevel: (lvl) => ring.style.setProperty('--level', lvl.toFixed(2)),
      });
    } catch (err) {
      asr?.abort();
      recBtn.classList.remove('recording');
      status.textContent = micErrorMessage(err);
      busy = false;
      return;
    }
    const browserText = asr ? await asr.stop() : '';
    recBtn.classList.remove('recording');
    ring.style.setProperty('--level', 0);
    if (!rec || destroyed) {
      busy = false;
      return;
    }
    const accepted = await learn(rec.samples, browserText);
    busy = false;
    if (accepted) await afterAccepted();
  }

  // Teach from audio files, e.g. WhatsApp voice notes of the person saying this phrase.
  async function onFiles(files) {
    if (busy) return;
    busy = true;
    stopSpeaking();
    const phraseId = list[index].id;
    let ok = 0;
    for (const file of files) {
      if (destroyed || list[index].id !== phraseId) break;
      status.textContent = `Reading ${file.name}…`;
      try {
        if (await learn(await decodeAudioFile(file), '', { quiet: true })) ok++;
      } catch (err) {
        toast(err.message, 'error');
      }
    }
    busy = false;
    if (destroyed) return;
    if (!ok) {
      status.textContent = 'That recording could not be used. Please try another one, or record with the microphone.';
      return;
    }
    toast(`Learned from ${ok} recording${ok > 1 ? 's' : ''}.`);
    if (got >= reps) await afterAccepted();
  }

  // Shared by microphone and files. Returns true if the recording was kept.
  async function learn(samples, browserText, { quiet = false } = {}) {
    const phrase = list[index];
    const { feat, analysis, trimmed } = extractFeatures(samples, SR);
    const quality = qualityCheck(analysis);
    if (quality !== 'ok') {
      const msg = say({ silence: 'notHeard', long: 'tooLong', loud: 'tooLoud', noisy: 'tooNoisy' }[quality]);
      status.textContent = msg;
      if (!quiet) await speak(msg, lang, voiceOpts());
      return false;
    }

    const wav = encodeWav(trimmed, SR);
    const heardList = browserText ? [{ engine: 'browser', text: browserText }] : [];
    const sample = await profile.addSample({
      phraseId: phrase.id,
      feat,
      audio: new Blob([wav], { type: 'audio/wav' }),
      heard: heardList,
      source: 'teach',
      stats: { snrDb: Math.round(analysis.snrDb), speechMs: Math.round(analysis.speechMs) },
    });
    showHeard(heardList);
    if (api.cloudStt) {
      api
        .transcribe({ wav, lang, terms: profile.vocabWords() })
        .then((out) => {
          const list2 = (out.results || []).filter((r) => r.text).map((r) => ({ engine: r.engine, text: r.text }));
          if (!list2.length) return;
          profile.setSampleHeard(sample.id, list2);
          if (!destroyed && list[index]?.id === phrase.id) showHeard(list2);
        })
        .catch(() => {});
    }
    got++;
    updateDots();
    updateProgress();
    if (got < reps) status.textContent = say('onceMore');
    if (isQuiet(analysis)) status.textContent = `${status.textContent} ${say('tooQuiet')}`;
    return true;
  }

  async function afterAccepted() {
    if (got < reps || destroyed) return;
    status.textContent = say('good');
    busy = true;
    await speak(say('good'), lang, voiceOpts());
    busy = false;
    if (destroyed) return;
    advance();
  }

  function showHeard(list2) {
    if (!list2.length) return;
    setChildren(heard, 
      h('span', { class: 'heard-label' }, 'Standard speech AI heard:'),
      ...list2.map((x) => h('span', { class: 'heard-item' }, h('b', null, engineLabel(x.engine)), ` "${x.text}"`)),
      h('span', { class: 'heard-note' }, 'Saved as a clue: next time it hears this, Apni Awaaz will know what you mean.')
    );
  }

  function advance() {
    if (single) return finish(false);
    const next = list.findIndex((p, i) => i > index && profile.recordingsFor(p.id).length < reps);
    const essentialsDone = list.slice(0, ESSENTIAL_COUNT).every((p) => profile.recordingsFor(p.id).length > 0);
    if (essentialsDone && !milestoneShown) {
      milestoneShown = true;
      return showMilestone(next);
    }
    if (next < 0) return finish(false);
    index = next;
    showPhrase();
  }

  function showMilestone(next) {
    setChildren(body, 
      h(
        'div',
        { class: 'milestone card' },
        h('div', { class: 'big-emoji', 'aria-hidden': 'true' }, '🎉'),
        h('h2', null, `${ESSENTIAL_COUNT} essential phrases done!`),
        h('p', null, 'Apni Awaaz can already understand your most important needs. You can start speaking now, or teach more phrases.'),
        h(
          'div',
          { class: 'stack' },
          h('button', { class: 'btn primary big', onclick: () => finish(false) }, icon('mic', 22), 'Start speaking'),
          next >= 0
            ? h(
                'button',
                {
                  class: 'btn ghost',
                  onclick: () => {
                    index = next;
                    showPhrase();
                  },
                },
                'Teach more phrases'
              )
            : null
        )
      )
    );
  }

  async function finish(early) {
    if (busy && recorder.state === 'recording') recorder.cancel();
    stopSpeaking();
    const recs = profile.templatesFor(lang).length;
    if (recs >= 2) {
      setChildren(body, h('div', { class: 'card center' }, h('div', { class: 'spinner' }), h('p', null, 'Checking your voice profile…')));
      try {
        const c = await profile.recalibrate(lang);
        if (c?.selfAccuracy != null && !early) toast(`Voice profile self-test: ${Math.round(c.selfAccuracy * 100)}% recognised correctly.`);
      } catch (err) {
        console.warn('calibration failed', err);
      }
    }
    if (destroyed) return;
    go(params.returnTo || 'home');
  }

  showPhrase();
  return () => {
    destroyed = true;
    if (recorder.state === 'recording') recorder.cancel();
    stopSpeaking();
  };
}
