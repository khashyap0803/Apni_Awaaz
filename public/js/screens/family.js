// Family / caregiver mode: label misheard sentences in one tap (which trains
// the profile), manage phrases and personal words, contact, and backups.
import { setChildren, h, icon, toast, timeAgo, confirmDialog } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { langOf } from '../data/languages.js';
import { engineLabel } from '../engine/recognizer.js';
import { textSimilarity } from '../engine/textmatch.js';
import { t } from '../i18n.js';

function playBlob(blob) {
  const url = URL.createObjectURL(blob);
  const a = new Audio(url);
  a.onended = () => URL.revokeObjectURL(url);
  a.play().catch(() => toast('Could not play the recording.'));
}

export function renderFamily(root, params = {}) {
  const lang = app.lang;
  const L = langOf(lang);
  const phrases = () => profile.phrasesFor(lang);

  // ----- needs review -----
  const reviewBox = h('div', { class: 'review-list' });
  function drawReview() {
    const items = profile.needsReview(lang);
    if (!items.length) {
      setChildren(reviewBox, h('p', { class: 'muted' }, 'Nothing to review. Sentences the app could not understand will appear here.'));
      return;
    }
    setChildren(reviewBox, 
      ...items.map((e) => {
        const select = h(
          'select',
          { 'aria-label': 'What was meant' },
          h('option', { value: '' }, 'What did they mean?'),
          phrases().map((p) => h('option', { value: p.id, selected: e.candidates?.[0]?.phraseId === p.id }, p.text))
        );
        const heard = (e.transcripts || []).filter((x) => x.text);
        return h(
          'div',
          { class: 'review-item' },
          h(
            'div',
            { class: 'review-meta' },
            h('span', { class: 'muted small' }, timeAgo(e.ts)),
            e.audio ? h('button', { class: 'btn ghost small', onclick: () => playBlob(e.audio) }, icon('play', 16), 'Play') : null
          ),
          heard.length ? h('p', { class: 'small' }, heard.map((x) => `${engineLabel(x.engine)}: "${x.text}"`).join(' · ')) : null,
          e.candidates?.[0] ? h('p', { class: 'small muted' }, `First guess was: "${e.candidates[0].text}"`) : null,
          h(
            'div',
            { class: 'row' },
            select,
            h(
              'button',
              {
                class: 'btn primary small',
                onclick: async () => {
                  const p = profile.phrases.get(select.value);
                  if (!p) return toast('Choose the phrase first.');
                  if (e.feat || heard.length) {
                    await profile.addSample({ phraseId: p.id, feat: e.feat || null, audio: e.feat ? e.audio : null, heard: heard.map((x) => ({ engine: x.engine, text: x.text })), source: 'review' });
                  }
                  // Now we know the answer, so this attempt counts in the accuracy numbers.
                  const rank = (e.candidates || []).findIndex((c) => c.phraseId === p.id);
                  await profile.updateEvent(e.id, {
                    reviewed: true,
                    chosen: { phraseId: p.id, text: p.text },
                    rank: rank >= 0 ? rank : 99,
                    acousticCorrect: e.acousticTop ? e.acousticTop === p.id : null,
                    asrCorrect: heard.length ? heard.some((x) => textSimilarity(x.text, p.text) >= 0.8) : null,
                    feat: null,
                  });
                  toast(`Learned: "${p.text}"`);
                  drawReview();
                },
              },
              icon('check', 16),
              'Teach this'
            ),
            h(
              'button',
              {
                class: 'btn ghost small',
                onclick: async () => {
                  await profile.updateEvent(e.id, { reviewed: true, feat: null, audio: null });
                  drawReview();
                },
              },
              'Ignore'
            )
          )
        );
      })
    );
  }
  drawReview();

  // ----- family contact -----
  const famName = h('input', { type: 'text', value: profile.settings.familyName, placeholder: 'e.g. Ravi (son)', id: 'f-name' });
  const famPhone = h('input', { type: 'tel', value: profile.settings.familyPhone, placeholder: '10-digit mobile number', inputmode: 'tel', id: 'f-phone' });

  // ----- personal words -----
  const vocabBox = h('div', { class: 'chips' });
  function drawVocab() {
    setChildren(vocabBox, 
      ...(profile.vocab.length
        ? profile.vocab.map((v) =>
            h(
              'span',
              { class: 'chip static' },
              `${v.word}`,
              h('span', { class: 'muted small' }, ` · ${v.kind}`),
              h(
                'button',
                {
                  class: 'chip-x',
                  'aria-label': `Remove ${v.word}`,
                  onclick: async () => {
                    await profile.removeVocab(v.id);
                    drawVocab();
                  },
                },
                '×'
              )
            )
          )
        : [h('span', { class: 'muted small' }, 'No personal words yet.')])
    );
  }
  drawVocab();
  const vocabInput = h('input', { type: 'text', placeholder: 'e.g. Ravi, Kukatpally, Metformin', 'aria-label': 'New word' });
  const vocabKind = h('select', { 'aria-label': 'Kind' }, ['name', 'place', 'medicine', 'other'].map((k) => h('option', { value: k }, k)));

  // ----- phrases -----
  const phraseBox = h('div', { class: 'phrase-list' });
  function drawPhrases() {
    setChildren(phraseBox, 
      ...phrases().map((p) => {
        const recs = profile.recordingsFor(p.id);
        const last = [...profile.samplesFor(p.id)].reverse().find((s) => s.audio);
        return h(
          'div',
          { class: 'phrase-row' },
          h('span', { class: 'phrase-icon', 'aria-hidden': 'true' }, p.icon || '💬'),
          h('span', { class: 'phrase-main' }, h('span', { dir: L.rtl ? 'rtl' : 'auto' }, p.text), p.meaning ? h('span', { class: 'muted small' }, p.meaning) : null),
          h(
            'span',
            { class: 'phrase-actions' },
            h('span', { class: `count${recs.length ? '' : ' none'}` }, `${recs.length} 🎙`),
            last ? h('button', { class: 'icon-btn', 'aria-label': 'Play my recording', onclick: () => playBlob(last.audio) }, icon('play', 18)) : null,
          h('button', { class: 'icon-btn', 'aria-label': 'Teach this phrase', onclick: () => go('teach', { phraseId: p.id, returnTo: 'family' }) }, icon('mic', 18)),
          recs.length
            ? h(
                'button',
                {
                  class: 'icon-btn',
                  'aria-label': 'Forget recordings of this phrase',
                  title: 'Forget recordings',
                  onclick: async () => {
                    if (!(await confirmDialog(`Forget all ${recs.length} recordings of "${p.text}"? You can teach it again afterwards.`, { ok: 'Forget', danger: true }))) return;
                    await profile.clearRecordings(p.id);
                    drawPhrases();
                    toast('Recordings forgotten.');
                  },
                },
                icon('refresh', 18)
              )
            : null,
          h(
            'button',
            {
              class: `icon-btn${p.pinned ? ' active' : ''}`,
              'aria-label': p.pinned ? 'Unpin' : 'Pin to quick phrases',
              'aria-pressed': p.pinned ? 'true' : 'false',
              onclick: async () => {
                await profile.updatePhrase(p.id, { pinned: !p.pinned });
                drawPhrases();
              },
            },
            icon('pin', 18)
          ),
          p.custom
            ? h(
                'button',
                {
                  class: 'icon-btn',
                  'aria-label': 'Delete phrase',
                  onclick: async () => {
                    if (!(await confirmDialog(`Delete "${p.text}" and its recordings?`, { ok: 'Delete', danger: true }))) return;
                    await profile.deletePhrase(p.id);
                    drawPhrases();
                  },
                },
                icon('trash', 18)
              )
            : null
          )
        );
      })
    );
  }
  drawPhrases();
  const newText = h('input', { type: 'text', placeholder: `New phrase in ${L.name}`, 'aria-label': 'New phrase' });
  const newMeaning = h('input', { type: 'text', placeholder: 'Meaning in English (optional)', 'aria-label': 'Meaning' });
  const newUrgent = h('input', { type: 'checkbox', id: 'new-urgent' });

  // ----- backup -----
  const fileInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
    onchange: async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!(await confirmDialog('Replace everything on this phone with this backup?', { ok: 'Restore', danger: true }))) return;
        await profile.importData(data);
        app.setLang(profile.settings.lang || 'te');
        toast('Backup restored.');
        go('home');
      } catch (err) {
        toast(err.message || 'Could not read that file.', 'error');
      }
    },
  });

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(profile.exportData())], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `apni-awaaz-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  root.append(
    h(
      'section',
      { class: 'family' },
      h('h1', null, t('family')),
      h('p', { class: 'muted' }, 'For the person helping. Every correction here teaches Apni Awaaz.'),
      h('div', { class: 'card' }, h('h2', null, 'Needs your help'), reviewBox),
      h(
        'div',
        { class: 'card', id: 'phrases' },
        h('h2', null, 'Phrases'),
        h('p', { class: 'muted small' }, 'Teach again, pin to quick phrases, or play how they said it.'),
        phraseBox,
        h(
          'form',
          {
            class: 'add-phrase',
            onsubmit: async (e) => {
              e.preventDefault();
              const text = newText.value.trim();
              if (!text) return;
              const p = await profile.addPhrase({ lang, text, meaning: newMeaning.value, urgent: newUrgent.checked || undefined });
              newText.value = '';
              newMeaning.value = '';
              newUrgent.checked = false;
              toast('Phrase added. Now teach it.');
              go('teach', { phraseId: p.id, returnTo: 'family' });
            },
          },
          h('h3', null, 'Add a phrase'),
          newText,
          newMeaning,
          h('label', { class: 'check', for: 'new-urgent' }, newUrgent, ' Emergency phrase (shows the call buttons)'),
          h('button', { class: 'btn', type: 'submit' }, icon('plus', 18), 'Add and teach')
        )
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Personal words'),
        h('p', { class: 'muted small' }, 'Names, places and medicines. Sent to speech-to-text so it spells them right.'),
        vocabBox,
        h(
          'form',
          {
            class: 'row',
            onsubmit: async (e) => {
              e.preventDefault();
              await profile.addVocab(vocabInput.value, vocabKind.value);
              vocabInput.value = '';
              drawVocab();
            },
          },
          vocabInput,
          vocabKind,
          h('button', { class: 'btn', type: 'submit' }, 'Add')
        )
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Family contact'),
        h('label', { for: 'f-name' }, 'Name'),
        famName,
        h('label', { for: 'f-phone' }, 'Phone'),
        famPhone,
        h(
          'button',
          {
            class: 'btn',
            onclick: async () => {
              await profile.saveSettings({ familyName: famName.value.trim(), familyPhone: famPhone.value.trim() });
              toast('Saved');
            },
          },
          'Save'
        )
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Backup'),
        h('p', { class: 'muted small' }, 'Move the voice profile to a new phone. Recordings are saved as voice features, not audio.'),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: exportBackup }, icon('download', 18), 'Export'), h('button', { class: 'btn ghost', onclick: () => fileInput.click() }, icon('upload', 18), 'Import'), fileInput)
      )
    )
  );
  if (params.section === 'phrases') setTimeout(() => document.getElementById('phrases')?.scrollIntoView({ behavior: 'smooth' }), 50);
}
