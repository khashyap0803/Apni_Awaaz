// Home: one giant button. Speak your way; Apni Awaaz works out what you meant.
import { h, icon, toast } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { recorder } from '../audio/recorder.js';
import { recognize, engineLabel } from '../engine/recognizer.js';
import { api } from '../api.js';
import { BrowserASR, speak, stopSpeaking } from '../speech.js';
import { langOf } from '../data/languages.js';
import { ESSENTIAL_COUNT } from '../data/phrases.js';
import { t, en, tIn, hasUiStrings } from '../i18n.js';
import { audioFileButton, micErrorMessage, phraseTile } from '../components.js';
import { decodeAudioFile } from '../audio/decode.js';
import { hasSampleVoice, loadSampleVoice, playSample, sampleAudio, sampleTests, stopSample } from '../samples.js';

// "Try a sample voice" button with progress, shared with onboarding and settings.
export function sampleVoiceButton(lang, { cls = 'btn ghost', label = 'Try a sample voice', after } = {}) {
  const btn = h('button', { class: cls, hidden: true }, icon('play', 20), label);
  hasSampleVoice(lang).then((ok) => (btn.hidden = !ok));
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await loadSampleVoice(lang, (p) => (btn.textContent = `Teaching the sample voice… ${Math.round(p * 100)}%`));
      toast('Sample voice loaded: 10 phrases taught from its recordings.');
      await after?.();
      go('home');
    } catch (err) {
      btn.disabled = false;
      toast(err.message || 'Could not load the sample voice.', 'error');
      btn.textContent = label;
    }
  });
  return btn;
}

const STAGES = [
  ['acoustic', 'stageSound', 'stageSoundSub'],
  ['stt', 'stageStt', null],
  ['llm', 'stageLlm', 'stageLlmSub'],
  ['fuse', 'stageCombine', 'stageCombineSub'],
];

export function renderHome(root) {
  const lang = app.lang;
  const L = langOf(lang);
  const say = (key) => (hasUiStrings(lang) ? tIn(lang, key) : t(key));
  const voiceOpts = () => ({ rate: profile.settings.rate, cloud: profile.settings.cloudVoice });
  let state = 'idle';
  let asr = null;
  let destroyed = false;

  const stats = profile.stats(lang);
  const recs = profile.templatesFor(lang).length;
  const examples = profile.textIndex(lang).examples.length;

  // ----- banners -----
  let banner = null;
  if (!recs && !examples) {
    banner = h(
      'div',
      { class: 'banner info' },
      h('div', null, h('strong', null, 'First, teach Apni Awaaz your voice.'), h('p', null, `Say ${ESSENTIAL_COUNT} everyday phrases your way, about 5 minutes.`)),
      h(
        'div',
        { class: 'banner-actions' },
        h('button', { class: 'btn primary', onclick: () => go('teach') }, icon('mic', 20), t('teach')),
        sampleVoiceButton(lang),
        h(
          'button',
          {
            class: 'btn ghost',
            onclick: async () => {
              await profile.loadDemo();
              if (!['te', 'hi'].includes(app.lang)) {
                await profile.saveSettings({ lang: 'te' });
                app.setLang('te');
              }
              toast('Demo profile loaded (Telugu + Hindi).');
              go('home');
            },
          },
          'Try demo profile'
        )
      )
    );
  } else if (!recs && profile.settings.demo) {
    banner = h(
      'div',
      { class: 'banner info' },
      h(
        'div',
        null,
        h('strong', null, 'Demo profile is ready.'),
        h('p', null, 'Type what speech AI heard below (try "pani chai" in Hindi or "neel kaval" in Telugu), or teach 3 phrases to try on-device sound matching.')
      ),
      h('div', { class: 'banner-actions' }, h('button', { class: 'btn ghost', onclick: () => go('teach') }, icon('mic', 20), t('teach')))
    );
  } else if (stats.taught < ESSENTIAL_COUNT) {
    banner = h(
      'div',
      { class: 'banner soft' },
      h('span', null, `${stats.taught} phrase${stats.taught === 1 ? '' : 's'} taught. Teach at least ${ESSENTIAL_COUNT} for everyday use.`),
      h('button', { class: 'btn ghost small', onclick: () => go('teach') }, 'Teach more')
    );
  }

  // ----- mic -----
  const status = h('p', { class: 'mic-status', role: 'status', 'aria-live': 'polite' }, t('tapToSpeak'));
  const live = h('p', { class: 'live-heard', 'aria-live': 'polite' });
  const ring = h('span', { class: 'ring', 'aria-hidden': 'true' });
  const micLabel = h('span', { class: 'mic-label' }, t('speak'));
  const micSub = h('span', { class: 'mic-sub' }, en('speak'));
  const micBtn = h('button', { class: 'mic-btn', onclick: onMic, 'aria-label': `${t('speak')} ${en('speak')}`.trim() }, ring, icon('mic', 76), micLabel, micSub);

  const stageRows = new Map();
  const pipeline = h(
    'ol',
    { class: 'pipeline', hidden: true, 'aria-label': 'Recognition steps' },
    STAGES.map(([key, nameKey, subKey]) => {
      const name = t(nameKey);
      const sub = subKey ? t(subKey) : 'Sarvam / Whisper / browser';
      const detail = h('span', { class: 'stage-detail' }, sub);
      const row = h('li', { class: 'stage wait' }, h('span', { class: 'stage-dot', 'aria-hidden': 'true' }), h('span', { class: 'stage-name' }, name), detail);
      stageRows.set(key, { row, detail, sub });
      return row;
    })
  );

  function onStage(key, st, info = {}) {
    const r = stageRows.get(key);
    if (!r) return;
    r.row.className = `stage ${st}`;
    let text = r.sub;
    if (st === 'run') text = t('working');
    if (st === 'skip') text = info.reason ? `skipped · ${info.reason}` : 'skipped';
    if (st === 'fail') text = 'failed · continuing without it';
    if (st === 'done') {
      if (key === 'acoustic') text = `${info.top ? `"${info.top}"` : '—'} · ${Math.round(info.ms)} ms · ${info.n} recordings`;
      if (key === 'stt') text = info.texts?.length ? info.texts.map((x) => `${engineLabel(x.engine)}: "${x.text}"`).join(' · ') : info.reason || 'nothing heard';
      if (key === 'llm') text = info.guess ? `"${info.guess}" · ${Math.round(info.ms)} ms` : 'no guess';
      if (key === 'fuse') text = `done in ${(info.ms / 1000).toFixed(1)} s`;
    }
    r.detail.textContent = text;
  }

  function setState(s) {
    state = s;
    micBtn.classList.toggle('recording', s === 'listening');
    micBtn.classList.toggle('busy', s === 'processing');
    micBtn.disabled = s === 'processing';
    if (s === 'idle') {
      micLabel.textContent = t('speak');
      micSub.textContent = en('speak');
      ring.style.setProperty('--level', 0);
    }
    if (s === 'listening') {
      micLabel.textContent = t('tapToFinish');
      micSub.textContent = '';
      status.textContent = '…';
      live.textContent = '';
      pipeline.hidden = true;
    }
    if (s === 'processing') {
      micLabel.textContent = t('understanding');
      micSub.textContent = '';
      status.textContent = t('understanding');
      pipeline.hidden = false;
      for (const [key, r] of stageRows) {
        r.row.className = 'stage wait';
        r.detail.textContent = r.sub;
        if (key === 'acoustic' && !app.input?.samples) r.row.className = 'stage wait';
      }
    }
  }

  async function tell(key) {
    status.textContent = say(key);
    await speak(say(key), lang, voiceOpts());
  }

  async function onMic() {
    if (state === 'listening') return recorder.stop();
    if (state !== 'idle') return;
    stopSpeaking();
    setState('listening');
    if (!api.cloudStt && profile.settings.browserAsr && BrowserASR.supported()) {
      asr = new BrowserASR();
      asr.onPartial = (txt) => {
        live.textContent = txt ? `Browser speech AI is hearing: "${txt}"` : '';
      };
      asr.start(L.bcp47);
    }
    let rec;
    try {
      rec = await recorder.record({
        silenceMs: profile.settings.pauseMs,
        onStart: () => (status.textContent = t('listening')),
        onLevel: (lvl, speaking) => {
          ring.style.setProperty('--level', lvl.toFixed(2));
          ring.classList.toggle('speaking', speaking);
        },
      });
    } catch (err) {
      asr?.abort();
      asr = null;
      setState('idle');
      status.textContent = micErrorMessage(err);
      return;
    }
    const browserText = asr ? await asr.stop() : '';
    asr = null;
    if (destroyed) return;
    if (!rec) {
      // Cancelled, e.g. the app was hidden: the microphone closes by design.
      setState('idle');
      status.textContent = t('tapToSpeak');
      return;
    }
    await run({ samples: rec.samples, browserText });
  }

  async function run(input) {
    app.input = input;
    setState('processing');
    let result;
    try {
      result = await recognize(input, { lang, onStage });
    } catch (err) {
      console.error(err);
      toast('Something went wrong while understanding. Please try again.', 'error');
      setState('idle');
      return;
    }
    if (destroyed) return;
    setState('idle');
    if (result.status === 'silence') return tell('notHeard');
    if (result.quality === 'long') return tell('tooLong');
    if (['noisy', 'loud', 'quiet'].includes(result.quality) && result.confidence < 0.45) {
      return tell({ loud: 'tooLoud', noisy: 'tooNoisy', quiet: 'speakUp' }[result.quality]);
    }
    app.result = result;
    go('confirm');
  }

  // ----- quick phrases -----
  const quick = profile.quickPhrases(lang, 6);
  const quickSection = quick.length
    ? h(
        'section',
        { class: 'quick' },
        h('div', { class: 'section-head' }, h('h2', null, t('phrases')), h('button', { class: 'link', onclick: () => go('phrases') }, t('all'))),
        h(
          'div',
          { class: 'tile-row' },
          quick.map((p) =>
            phraseTile(p, (picked) => {
              app.done = { text: picked.text, phrase: picked, urgent: picked.urgent, lang, source: 'quick' };
              profile.logEvent({ lang, kind: 'quick', chosen: { phraseId: picked.id, text: picked.text }, rank: null, reviewed: true });
              go('done');
            })
          )
        )
      )
    : null;

  // ----- typed input (demo / testing without a mic) -----
  const typed = h('input', { type: 'text', placeholder: lang === 'hi' ? 'e.g. pani chai' : lang === 'te' ? 'e.g. neel kaval' : 'what speech AI heard…', 'aria-label': 'What speech AI heard' });
  const typedForm = h(
    'details',
    { class: 'typed' },
    h('summary', null, 'No microphone? Type what speech AI heard'),
    h(
      'form',
      {
        class: 'typed-form',
        onsubmit: (e) => {
          e.preventDefault();
          const text = typed.value.trim();
          if (!text || state !== 'idle') return;
          run({ typedText: text });
        },
      },
      typed,
      h('button', { class: 'btn', type: 'submit' }, 'Understand')
    ),
    h('p', { class: 'muted small' }, 'This simulates a speech-to-text transcript, so you can see how the personal history turns garbled text into what the person meant.')
  );

  const fileBtn = audioFileButton(
    t('useRecording'),
    async ([file]) => {
      if (state !== 'idle') return;
      status.textContent = `Reading ${file.name}…`;
      try {
        const samples = await decodeAudioFile(file);
        await run({ samples, fromFile: true });
      } catch (err) {
        status.textContent = err.message;
      }
    },
    { cls: 'btn ghost small' }
  );

  // ----- sample voice: tap a recording to hear it, then see it understood -----
  let sampleSection = null;
  if (profile.settings.sampleVoice?.[lang]) {
    const chips = h('div', { class: 'chips sample-chips' });
    sampleSection = h(
      'section',
      { class: 'card sample-voice' },
      h('h2', null, 'Sample voice'),
      h('p', { class: 'muted small' }, 'Imitated impaired speech, recorded again on another day. Tap one: you hear it first, then Apni Awaaz works out what was meant.'),
      chips
    );
    sampleTests(lang).then((tests) => {
      chips.append(
        ...tests.map((s) => {
          const p = profile.phrases.get(s.id);
          return h(
            'button',
            {
              class: 'chip',
              onclick: async () => {
                if (state !== 'idle') return;
                stopSpeaking();
                state = 'playing'; // the mic waits until the sample has played
                micBtn.disabled = true;
                status.textContent = 'Playing the sample recording…';
                try {
                  const [samples] = await Promise.all([sampleAudio(s.test), playSample(s.test)]);
                  if (destroyed) return;
                  await run({ samples, fromFile: true, sample: s.id });
                } catch (err) {
                  setState('idle');
                  status.textContent = err.message;
                }
              },
            },
            h('span', { 'aria-hidden': 'true' }, p?.icon || '🔊'),
            h('span', { class: 'chip-text' }, s.meaning)
          );
        })
      );
    });
  }

  root.append(
    h(
      'section',
      { class: 'home' },
      banner,
      h('div', { class: 'mic-area' }, micBtn, status, live, pipeline, h('div', { class: 'file-row' }, fileBtn)),
      sampleSection,
      quickSection,
      typedForm
    )
  );

  return () => {
    destroyed = true;
    asr?.abort();
    if (recorder.state === 'recording') recorder.cancel();
    stopSpeaking();
    stopSample();
  };
}
