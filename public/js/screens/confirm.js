// "Did you mean…?" The app never acts on a guess: the user confirms by voice
// ("avunu" / "haan") or a tap. Every confirmation teaches the profile.
import { h, icon, pct } from '../ui.js';
import { app, go } from '../state.js';
import { profile, isUrgentText } from '../profile.js';
import { recorder } from '../audio/recorder.js';
import { extractFeatures, qualityCheck } from '../audio/dsp.js';
import { rankPhrases } from '../engine/acoustic.js';
import { detectYesNo, textSimilarity } from '../engine/textmatch.js';
import { engineLabel, transcriptMatches } from '../engine/recognizer.js';
import { BrowserASR, speak, stopSpeaking } from '../speech.js';
import { langOf, yesWords, noWords } from '../data/languages.js';
import { t, en, tIn, hasUiStrings } from '../i18n.js';
import { confidenceMeter, phrasePicker, sentenceText, bar } from '../components.js';

export function renderConfirm(root) {
  const r = app.result;
  if (!r) return go('home');
  const lang = r.lang;
  const L = langOf(lang);
  const settings = profile.settings;
  const voiceOpts = () => ({ rate: settings.rate, cloud: settings.cloudVoice });
  const top = r.candidates[0] || null;
  let phase = 'confirm';
  let asr = null;
  let closePicker = null;

  const voiceHint = h('p', { class: 'voice-hint', hidden: true }, icon('mic', 18), ' ', t('sayYesNo'));
  const optionsBox = h('div', { class: 'options' });

  const audioBlob = () => (settings.keepAudio && r.wav ? new Blob([r.wav], { type: 'audio/wav' }) : null);
  const realTranscripts = () => r.transcripts.filter((x) => x.text).map((x) => ({ engine: x.engine, text: x.text }));

  async function finalize(cand, rank) {
    if (phase !== 'confirm') return;
    phase = 'done';
    closePicker?.();
    asr?.abort();
    if (recorder.state === 'recording') recorder.cancel();
    stopSpeaking();
    const phrase = cand.phraseId ? profile.phrases.get(cand.phraseId) : null;
    const text = cand.text;
    const urgent = phrase ? phrase.urgent : !!(r.llm?.urgent || isUrgentText(text));

    // Learn: this recording (and what speech AI heard) now belongs to the phrase.
    if (phrase && (r.feat || realTranscripts().length)) {
      await profile.addSample({ phraseId: phrase.id, feat: r.feat || null, audio: r.feat ? audioBlob() : null, heard: realTranscripts(), source: 'confirm' });
    }
    await profile.logEvent({
      lang,
      transcripts: r.transcripts,
      candidates: r.candidates.slice(0, 4).map((c) => ({ phraseId: c.phraseId, text: c.text, score: c.score })),
      chosen: { phraseId: phrase?.id || null, text },
      rank,
      confidence: r.confidence,
      acousticTop: r.acoustic?.list[0]?.phraseId || null,
      asrCorrect: transcriptMatches(r, phrase ? phrase.text : text),
      acousticCorrect: r.acoustic && phrase ? r.acoustic.list[0]?.phraseId === phrase.id : null,
      reviewed: !!phrase,
      feat: phrase ? null : r.feat || null,
      audio: phrase ? null : audioBlob(),
    });
    app.done = { text, phrase, urgent, lang, source: 'confirm', free: !phrase, feat: phrase ? null : r.feat, wav: r.wav };
    go('done');
  }

  function abandon() {
    if (phase !== 'confirm') return;
    phase = 'abandoned';
    // Saved for the family to review and label later.
    if (r.feat || r.transcripts.length) {
      profile.logEvent({
        lang,
        transcripts: r.transcripts,
        candidates: r.candidates.slice(0, 4).map((c) => ({ phraseId: c.phraseId, text: c.text, score: c.score })),
        chosen: null,
        rank: -1,
        confidence: r.confidence,
        acousticTop: r.acoustic?.list[0]?.phraseId || null,
        asrCorrect: null,
        acousticCorrect: null,
        reviewed: false,
        feat: r.feat || null,
        audio: audioBlob(),
      });
    }
  }

  function pickFromAll() {
    stopListening();
    closePicker = phrasePicker(
      lang,
      (p) => {
        const idx = r.candidates.findIndex((c) => c.phraseId === p.id);
        finalize({ phraseId: p.id, text: p.text }, idx >= 0 ? idx : r.candidates.length);
      },
      { title: t('whatDidYouMean') }
    );
  }

  function onNo() {
    stopListening();
    stopSpeaking();
    optionsBox.classList.add('expanded');
    optionsBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (r.candidates.length < 2) pickFromAll();
  }

  function stopListening() {
    asr?.abort();
    asr = null;
    if (recorder.state === 'recording') recorder.cancel();
    voiceHint.hidden = true;
  }

  async function listenYesNo() {
    // Typed text or an audio file (demo / no microphone): answer by tapping.
    if (!settings.voiceConfirm || phase !== 'confirm' || !top || app.input?.typedText || app.input?.fromFile) return;
    const yesRecs = profile.recordingsFor(`${lang}:yes`);
    const noRecs = profile.recordingsFor(`${lang}:no`);
    const acousticYesNo = yesRecs.length > 0 && noRecs.length > 0;
    const useAsr = !acousticYesNo && settings.browserAsr && BrowserASR.supported();
    if (!acousticYesNo && !useAsr) return;
    voiceHint.hidden = false;
    if (useAsr) {
      asr = new BrowserASR();
      asr.start(L.bcp47);
    }
    let rec;
    try {
      rec = await recorder.record({ silenceMs: 1200, maxMs: 4500, noSpeechMs: 5000 });
    } catch {
      stopListening();
      return;
    }
    const text = asr ? await asr.stop() : '';
    asr = null;
    voiceHint.hidden = true;
    if (!rec || phase !== 'confirm') return;
    let answer = null;
    if (acousticYesNo) {
      const { feat, analysis } = extractFeatures(rec.samples);
      if (qualityCheck(analysis) !== 'silence') {
        const ranked = rankPhrases(feat, [...yesRecs, ...noRecs].map((s) => ({ phraseId: s.phraseId, feat: s.feat })));
        const y = ranked.find((x) => x.phraseId.endsWith(':yes'));
        const n = ranked.find((x) => x.phraseId.endsWith(':no'));
        const threshold = profile.calib[lang]?.threshold;
        const near = (d) => !threshold || d < threshold * 1.25;
        if (y && n && near(Math.min(y.dist, n.dist))) {
          if (y.dist < n.dist * 0.92) answer = 'yes';
          else if (n.dist < y.dist * 0.92) answer = 'no';
        }
      }
    }
    if (!answer && text) answer = detectYesNo(text, yesWords(lang), noWords(lang));
    if (answer === 'yes') finalize(top, 0);
    else if (answer === 'no') onNo();
  }

  // ----- nothing (or almost nothing) understood: never push a wild guess -----
  if (!top || r.confidence < 0.15) {
    const maybes = r.candidates.slice(0, 3);
    root.append(
      h(
        'section',
        { class: 'confirm' },
        h('h1', null, t('notSureYet')),
        r.heard ? h('p', { class: 'compare-line' }, `${t('standardHeard')}: "${r.heard}"`) : null,
        h('p', null, t('notLearnedYet')),
        maybes.length
          ? h(
              'div',
              { class: 'chips' },
              maybes.map((c, i) => h('button', { class: 'chip', onclick: () => finalize(c, i) }, h('span', { class: 'chip-text', dir: 'auto' }, c.text)))
            )
          : null,
        h(
          'div',
          { class: 'stack' },
          h('button', { class: 'btn primary big', onclick: pickFromAll }, icon('grid', 22), t('pickPhrase')),
          h(
            'button',
            {
              class: 'btn ghost',
              onclick: () => {
                abandon();
                go('home');
              },
            },
            icon('refresh', 20),
            t('tryAgain')
          )
        )
      )
    );
    return () => {
      closePicker?.();
      abandon();
    };
  }

  // ----- main view -----
  const alternatives = r.candidates.slice(1, r.bucket === 'low' ? 4 : 3);
  const heardChip =
    r.heard && !r.candidates.some((c) => textSimilarity(c.text, r.heard) > 0.85) && r.transcripts.some((x) => x.engine !== 'typed')
      ? { phraseId: null, text: r.heard, free: true }
      : null;

  optionsBox.append(
    h('p', { class: 'options-title' }, alternatives.length ? t('orDidYouMean') : t('somethingElse')),
    h(
      'div',
      { class: 'chips' },
      alternatives.map((c, i) =>
        h(
          'button',
          { class: 'chip', onclick: () => finalize(c, i + 1) },
          h('span', { class: 'chip-text', dir: 'auto' }, c.text)
        )
      ),
      heardChip
        ? h('button', { class: 'chip ghost', onclick: () => finalize(heardChip, r.candidates.length) }, h('span', { class: 'chip-text', dir: 'auto' }, `${t('asHeard')}: "${heardChip.text}"`))
        : null
    ),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn ghost', onclick: pickFromAll }, icon('grid', 20), t('noneOfThese')),
      h(
        'button',
        {
          class: 'btn ghost',
          onclick: () => {
            abandon();
            go('home');
          },
        },
        icon('refresh', 20),
        t('tryAgain')
      )
    )
  );

  const engines = h('details', { class: 'explain' }, h('summary', null, 'How Apni Awaaz understood this'), explain(r));

  root.append(
    h(
      'section',
      { class: 'confirm' },
      h('p', { class: 'eyebrow' }, t('didYouMean'), en('didYouMean') ? h('span', { class: 'label-sub' }, ` · ${en('didYouMean')}`) : null),
      h(
        'div',
        { class: `answer-card ${top.phrase?.urgent ? 'urgent' : ''}` },
        top.phrase?.icon ? h('div', { class: 'answer-icon', 'aria-hidden': 'true' }, top.phrase.icon) : null,
        sentenceText(top.text, lang, top.phrase),
        confidenceMeter(r.confidence)
      ),
      h(
        'div',
        { class: 'compare' },
        h(
          'div',
          // Strike through only when standard speech-to-text actually got it wrong.
          { class: `compare-col standard${r.heard && textSimilarity(r.heard, top.text) < 0.8 ? ' struck' : ''}` },
          h('span', { class: 'compare-head' }, t('standardHeard')),
          h(
            'span',
            { class: 'compare-text', dir: 'auto' },
            r.heard ? `"${r.heard}"` : r.transcripts.length ? t('nothingHeard') : app.input?.samples ? `${t('notUsed')}: no speech-to-text key` : t('notUsed')
          )
        ),
        h('div', { class: 'compare-arrow', 'aria-hidden': 'true' }, '→'),
        h('div', { class: 'compare-col ours' }, h('span', { class: 'compare-head' }, t('apniUnderstood')), h('span', { class: 'compare-text', dir: 'auto' }, top.text))
      ),
      h(
        'div',
        { class: 'yes-no' },
        h('button', { class: 'btn yes', onclick: () => finalize(top, 0) }, icon('check', 34), h('span', null, t('yes')), en('yes') ? h('small', null, en('yes')) : null),
        h('button', { class: 'btn no', onclick: onNo }, icon('x', 34), h('span', null, t('no')), en('no') ? h('small', null, en('no')) : null)
      ),
      voiceHint,
      optionsBox,
      engines
    )
  );

  // Read the guess back, then listen for yes / no.
  (async () => {
    const prompt = hasUiStrings(lang) ? tIn(lang, 'youSaid', { x: top.text }) : top.text;
    await speak(prompt, lang, voiceOpts());
    if (phase === 'confirm') listenYesNo();
  })();

  return () => {
    closePicker?.();
    stopListening();
    stopSpeaking();
    abandon();
  };
}

// The transparent breakdown: what each engine contributed.
function explain(r) {
  const rows = [];
  if (r.acoustic) {
    rows.push(
      h(
        'div',
        { class: 'explain-block' },
        h('h3', null, '1 · Your sound model (on-device)'),
        h('p', { class: 'muted small' }, `Compared with your own recordings using MFCC + DTW in ${Math.round(r.timings.acoustic || 0)} ms. Works offline.`),
        r.acoustic.list.slice(0, 3).map((a) => bar(a.p, { labelText: `${label(r, a.phraseId)} · ${pct(a.p)}` }))
      )
    );
  } else rows.push(h('div', { class: 'explain-block' }, h('h3', null, '1 · Your sound model'), h('p', { class: 'muted small' }, 'Not used: no recordings yet, or typed input.')));

  rows.push(
    h(
      'div',
      { class: 'explain-block' },
      h('h3', null, '2 · Speech-to-text'),
      r.transcripts.length
        ? h('ul', { class: 'plain' }, r.transcripts.map((x) => h('li', null, h('b', null, engineLabel(x.engine)), `: "${x.text}"`)))
        : h('p', { class: 'muted small' }, 'No transcript (no key set, offline, or browser speech not available).'),
      r.errors.length ? h('p', { class: 'muted small' }, `Skipped: ${r.errors.map((e) => engineLabel(e.engine)).join(', ')}`) : null
    )
  );

  if (r.text) {
    rows.push(
      h(
        'div',
        { class: 'explain-block' },
        h('h3', null, '3 · Your speech history'),
        h('p', { class: 'muted small' }, 'Compared with what speech AI heard in the past when you said each phrase.'),
        r.text.list.slice(0, 3).map((x) => bar(x.p, { labelText: `${label(r, x.phraseId)} · ${x.via === 'history' ? 'matched your history' : 'matched the phrase'}` }))
      )
    );
  }

  rows.push(
    h(
      'div',
      { class: 'explain-block' },
      h('h3', null, '4 · Meaning (LLM)'),
      r.llm
        ? h('p', null, `"${r.llm.best_guess}" · ${pct(r.llm.confidence)}${r.llm.note ? ` · ${r.llm.note}` : ''}`, h('br'), h('span', { class: 'muted small' }, r.llmModel || ''))
        : h('p', { class: 'muted small' }, 'Not used (GROQ_API_KEY not set, or offline). Apni Awaaz still works without it.')
    )
  );

  rows.push(
    h(
      'div',
      { class: 'explain-block' },
      h('h3', null, '5 · Combined'),
      r.candidates.slice(0, 4).map((c) => bar(c.score, { labelText: `${c.text} · ${pct(c.score)}${c.agree >= 2 ? ' · engines agree' : ''}` }))
    )
  );
  return h('div', { class: 'explain-body' }, rows);
}

function label(r, phraseId) {
  return r.candidates.find((c) => c.phraseId === phraseId)?.text || profile.phrases.get(phraseId)?.text || phraseId;
}
