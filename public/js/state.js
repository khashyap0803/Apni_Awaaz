// Shared app state and navigation (kept separate to avoid import cycles).

export const app = {
  lang: 'te',
  result: null, // last recognition result
  input: null, // what was recognised (samples / typed text)
  done: null, // the confirmed sentence
  params: {},
  navigate: () => {},
  setLang: () => {},
  // Opens WhatsApp or the phone dialer (a separate hook so tests never send anything).
  openExternal: (url) => {
    location.href = url;
  },
};

export function go(route, params = {}) {
  app.params = params;
  app.navigate(route);
}
