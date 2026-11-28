// Quick phrases: one tap to speak, for days when speaking is hard.
import { setChildren, h, icon } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { t } from '../i18n.js';
import { phraseTile } from '../components.js';

export function renderPhrases(root) {
  const lang = app.lang;
  let showAll = false;
  const grid = h('div', { class: 'tile-grid' });
  const toggle = h('button', { class: 'btn ghost', onclick: () => ((showAll = !showAll), draw()) });

  const pick = (p) => {
    app.done = { text: p.text, phrase: p, urgent: p.urgent, lang, source: 'quick' };
    profile.logEvent({ lang, kind: 'quick', chosen: { phraseId: p.id, text: p.text }, rank: null, reviewed: true });
    go('done');
  };

  function draw() {
    const list = showAll ? profile.phrasesFor(lang) : profile.quickPhrases(lang, 12);
    setChildren(grid, ...list.map((p) => phraseTile(p, pick)));
    toggle.textContent = showAll ? 'Show my top 12' : `Show all ${profile.phrasesFor(lang).length}`;
  }
  draw();

  root.append(
    h(
      'section',
      { class: 'phrases' },
      h('div', { class: 'section-head' }, h('h1', null, t('phrases')), toggle),
      h('p', { class: 'muted' }, 'Tap a phrase to say it out loud. Most-used and pinned phrases come first.'),
      grid,
      h('button', { class: 'btn ghost', onclick: () => go('family', { section: 'phrases' }) }, icon('plus', 18), 'Add or pin phrases')
    )
  );
}
