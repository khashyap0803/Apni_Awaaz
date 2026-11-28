// Progress: is it learning? Honest numbers from this user's own history,
// including how often standard speech-to-text alone would have been right.
import { setChildren, h, icon, pct, toast } from '../ui.js';
import { app, go } from '../state.js';
import { profile } from '../profile.js';
import { t } from '../i18n.js';
import { bar } from '../components.js';

const SVG = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const k of kids) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

function chart(days) {
  const W = 340;
  const H = 170;
  const pad = { l: 34, r: 8, t: 12, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const maxCount = Math.max(4, ...days.map((d) => d.total));
  const bw = iw / days.length;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'First-guess accuracy per day, last 14 days' });
  for (const g of [0, 0.5, 1]) {
    const y = pad.t + ih * (1 - g);
    svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: 'grid' }), s('text', { x: pad.l - 6, y: y + 4, class: 'axis', 'text-anchor': 'end' }, `${g * 100}%`));
  }
  const pts = [];
  days.forEach((d, i) => {
    const x = pad.l + i * bw;
    const bh = (d.total / maxCount) * ih * 0.45;
    if (d.total) svg.append(s('rect', { x: x + bw * 0.2, y: pad.t + ih - bh, width: bw * 0.6, height: bh, rx: 2, class: 'bar-count' }));
    if (d.total) pts.push([x + bw / 2, pad.t + ih * (1 - d.first / d.total)]);
    if (i % 3 === 1 || i === days.length - 1) {
      const date = new Date(d.from);
      svg.append(s('text', { x: x + bw / 2, y: H - 8, class: 'axis', 'text-anchor': 'middle' }, `${date.getDate()}/${date.getMonth() + 1}`));
    }
  });
  if (pts.length > 1) svg.append(s('polyline', { points: pts.map((p) => p.join(',')).join(' '), class: 'line' }));
  for (const [x, y] of pts) svg.append(s('circle', { cx: x, cy: y, r: 3.5, class: 'pt' }));
  return svg;
}

export function renderProgress(root) {
  const lang = app.lang;
  const st = profile.stats(lang);
  const calib = profile.calib[lang];
  const name = (id) => profile.phrases.get(id)?.text || id;

  const selfTest = h('div', { class: 'selftest' });
  function drawSelfTest(c) {
    if (!c) {
      setChildren(selfTest, h('p', { class: 'muted' }, st.recordings >= 2 ? 'Run the self-test to check how distinct your recordings are.' : 'Teach at least two phrases to run the self-test.'));
      return;
    }
    setChildren(selfTest, 
      h('div', { class: 'big-number' }, c.selfAccuracy == null ? '—' : pct(c.selfAccuracy)),
      h(
        'p',
        { class: 'muted small' },
        c.selfAccuracy == null
          ? 'Record each phrase at least twice to measure accuracy.'
          : `Each of your ${c.testable} recordings was hidden and matched against the rest. This is how often your own sound model got it right.`
      ),
      c.confusions.length
        ? h(
            'div',
            null,
            h('p', { class: 'small' }, h('strong', null, 'These sound alike in your voice. Teach them once more:')),
            h(
              'ul',
              { class: 'plain' },
              c.confusions.map((x) =>
                h(
                  'li',
                  { class: 'confusion' },
                  `"${name(x.pair[0])}" ↔ "${name(x.pair[1])}"`,
                  h('button', { class: 'btn ghost small', onclick: () => go('teach', { phraseId: x.pair[0], returnTo: 'progress' }) }, 'Teach again')
                )
              )
            )
          )
        : null
    );
  }
  drawSelfTest(calib);

  const runBtn = h(
    'button',
    {
      class: 'btn ghost small',
      disabled: st.recordings < 2,
      onclick: async () => {
        runBtn.disabled = true;
        runBtn.textContent = 'Testing… 0%';
        const c = await profile.recalibrate(lang, (p) => (runBtn.textContent = `Testing… ${Math.round(p * 100)}%`));
        drawSelfTest(c);
        runBtn.disabled = false;
        setChildren(runBtn, icon('refresh', 16), 'Run self-test');
        toast('Self-test complete');
      },
    },
    icon('refresh', 16),
    'Run self-test'
  );

  const usage = [...profile.usage(lang).entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  root.append(
    h(
      'section',
      { class: 'progress-screen' },
      h('h1', null, t('progress')),
      h(
        'div',
        { class: 'stat-grid' },
        h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, pct(st.firstGuessRate)), h('span', { class: 'stat-label' }, t('firstGuessRight'))),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, `${st.taught}/${st.phrases}`), h('span', { class: 'stat-label' }, t('phrasesTaught'))),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, st.recordings), h('span', { class: 'stat-label' }, t('voiceRecordings'))),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, st.utterances), h('span', { class: 'stat-label' }, t('timesUnderstood')))
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, t('learningOverTime')),
        st.hasSample ? h('span', { class: 'badge' }, 'includes sample data from the demo profile') : null,
        chart(st.days),
        h('p', { class: 'muted small' }, 'Line: share of times the first guess was right. Bars: how often you spoke.')
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, t('whoUnderstood')),
        h('p', { class: 'muted small' }, 'Measured on your own confirmed sentences.'),
        h('p', { class: 'bar-title' }, 'Standard speech-to-text alone'),
        bar(st.asrRate, { cls: 'grey' }),
        h('p', { class: 'bar-title' }, 'Your personal sound model'),
        bar(st.acousticRate, { cls: 'teal' }),
        h('p', { class: 'bar-title' }, 'Apni Awaaz (all engines, first guess)'),
        bar(st.firstGuessRate, { cls: 'saffron' })
      ),
      h('div', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', null, 'Voice profile self-test'), runBtn), selfTest),
      usage.length
        ? h(
            'div',
            { class: 'card' },
            h('h2', null, 'Most used'),
            h('ol', { class: 'plain numbered' }, usage.map(([id, n]) => h('li', null, `${name(id)}`, h('span', { class: 'muted' }, ` · ${n}×`))))
          )
        : null
    )
  );
}
