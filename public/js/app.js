// App shell: header, bottom navigation, hash routing and start-up.
import { h, icon, clear } from './ui.js';
import { app, go } from './state.js';
import { profile } from './profile.js';
import { api } from './api.js';
import { setUiLang, t, en } from './i18n.js';
import { langOf } from './data/languages.js';
import { stopSpeaking } from './speech.js';
import { recorder } from './audio/recorder.js';
import { renderWelcome, renderIntro } from './screens/onboarding.js';
import { renderTeach } from './screens/teach.js';
import { renderHome } from './screens/home.js';
import { renderConfirm } from './screens/confirm.js';
import { renderDone } from './screens/done.js';
import { renderPhrases } from './screens/phrases.js';
import { renderProgress } from './screens/progress.js';
import { renderFamily } from './screens/family.js';
import { renderSettings } from './screens/settings.js';

const ROUTES = {
  welcome: renderWelcome,
  intro: renderIntro,
  teach: renderTeach,
  home: renderHome,
  confirm: renderConfirm,
  done: renderDone,
  phrases: renderPhrases,
  progress: renderProgress,
  family: renderFamily,
  settings: renderSettings,
};
const NO_NAV = new Set(['welcome', 'intro', 'teach']);
const NAV = [
  ['home', 'mic', 'speak'],
  ['phrases', 'grid', 'phrases'],
  ['progress', 'chart', 'progress'],
  ['family', 'users', 'family'],
  ['settings', 'settings', 'settings'],
];

let main;
let nav;
let header;
let teardown = null;
let current = null;

function statusPill() {
  const cloud = api.cloudStt || api.llm;
  if (!navigator.onLine || !api.status.reachable) return h('span', { class: 'pill off', title: 'Offline: on-device sound matching and quick phrases still work' }, icon('wifiOff', 14), h('span', { class: 'pill-text' }, 'Offline'));
  return h(
    'span',
    { class: `pill ${cloud ? 'on' : 'local'}`, title: cloud ? 'Cloud speech AI is on' : 'Running on-device (no cloud keys set)' },
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    h('span', { class: 'pill-text' }, cloud ? 'Cloud AI on' : 'On-device')
  );
}

function renderHeader() {
  const L = langOf(app.lang);
  clear(header).append(
    h('a', { class: 'brand', href: '#home', 'aria-label': 'Apni Awaaz home' }, h('img', { src: '/icons/icon.svg', alt: '', width: 32, height: 32 }), h('span', null, 'Apni Awaaz')),
    h(
      'div',
      { class: 'header-right' },
      statusPill(),
      profile.settings.lang ? h('button', { class: 'pill lang', onclick: () => go('settings'), 'aria-label': `Language: ${L.name}. Change` }, icon('globe', 14), L.native) : null
    )
  );
}

function renderNav(route) {
  nav.hidden = NO_NAV.has(route);
  clear(nav).append(
    ...NAV.map(([r, ic, key]) =>
      h(
        'a',
        { href: `#${r}`, class: `nav-item${r === route || (r === 'home' && (route === 'confirm' || route === 'done')) ? ' active' : ''}`, 'aria-current': r === route ? 'page' : null },
        icon(ic, 24),
        h('span', { class: 'nav-label' }, t(key)),
        en(key) ? h('span', { class: 'nav-sub' }, en(key)) : null
      )
    )
  );
}

function render(route) {
  if (!ROUTES[route]) route = 'home';
  if (!profile.settings.lang && route !== 'welcome') route = 'welcome';
  else if (!profile.settings.onboarded && !['welcome', 'intro', 'teach', 'settings'].includes(route)) route = profile.settings.lang ? 'intro' : 'welcome';
  try {
    teardown?.();
  } catch (err) {
    console.warn(err);
  }
  teardown = null;
  stopSpeaking();
  current = route;
  document.body.dataset.route = route;
  clear(main);
  renderHeader();
  renderNav(route);
  const params = app.params;
  app.params = {};
  const out = ROUTES[route](main, params);
  if (typeof out === 'function') teardown = out;
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
}

app.navigate = (route) => {
  if (location.hash.slice(1) === route) render(route);
  else location.hash = route;
};

app.setLang = (id) => {
  app.lang = id;
  setUiLang(id);
  renderHeader();
  if (current) renderNav(current);
};

app.refreshHeader = renderHeader;

async function boot() {
  const root = document.getElementById('app');
  header = h('header', { class: 'app-header' });
  main = h('main', { id: 'main', tabindex: '-1' });
  nav = h('nav', { class: 'bottom-nav', 'aria-label': 'Main' });
  clear(root).append(header, main, nav);

  await profile.load();
  recorder.setBrowserFilters(profile.settings.browserFilters);
  recorder.setDevice(profile.settings.micDeviceId);
  app.lang = profile.settings.lang || 'te';
  setUiLang(app.lang);
  if (profile.settings.lang) await profile.ensureStarter(app.lang);
  await api.refreshStatus();

  window.addEventListener('hashchange', () => render(location.hash.slice(1)));
  const refresh = async () => {
    await api.refreshStatus();
    renderHeader();
  };
  window.addEventListener('online', refresh);
  window.addEventListener('offline', renderHeader);
  // Leaving the app (locking the phone, switching apps) closes the microphone.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    recorder.cancel();
    recorder.release();
    stopSpeaking();
  });

  render(location.hash.slice(1) || (profile.settings.onboarded ? 'home' : 'welcome'));

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker not registered', err));
  }

  // Small hook for debugging and automated checks.
  window.apniAwaaz = { app, profile, api, go };
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('app').textContent = `Apni Awaaz could not start: ${err.message}`;
});
