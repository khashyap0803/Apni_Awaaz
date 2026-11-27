// The 13 languages Apni Awaaz supports. Telugu first.
// bcp47: browser speech + voices; cloudTts: Sarvam has a voice for it.

export const LANGUAGES = [
  { id: 'te', name: 'Telugu', native: 'తెలుగు', bcp47: 'te-IN', cloudTts: true },
  { id: 'hi', name: 'Hindi', native: 'हिन्दी', bcp47: 'hi-IN', cloudTts: true },
  { id: 'en', name: 'English', native: 'English', bcp47: 'en-IN', cloudTts: true },
  { id: 'ta', name: 'Tamil', native: 'தமிழ்', bcp47: 'ta-IN', cloudTts: true },
  { id: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', bcp47: 'kn-IN', cloudTts: true },
  { id: 'ml', name: 'Malayalam', native: 'മലയാളം', bcp47: 'ml-IN', cloudTts: true },
  { id: 'bn', name: 'Bengali', native: 'বাংলা', bcp47: 'bn-IN', cloudTts: true },
  { id: 'mr', name: 'Marathi', native: 'मराठी', bcp47: 'mr-IN', cloudTts: true },
  { id: 'gu', name: 'Gujarati', native: 'ગુજરાતી', bcp47: 'gu-IN', cloudTts: true },
  { id: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', bcp47: 'pa-IN', cloudTts: true },
  { id: 'od', name: 'Odia', native: 'ଓଡ଼ିଆ', bcp47: 'or-IN', cloudTts: true },
  { id: 'as', name: 'Assamese', native: 'অসমীয়া', bcp47: 'as-IN', cloudTts: false },
  { id: 'ur', name: 'Urdu', native: 'اردو', bcp47: 'ur-IN', cloudTts: false, rtl: true },
];

export const LANG = Object.fromEntries(LANGUAGES.map((l) => [l.id, l]));

export function langOf(id) {
  return LANG[id] || LANG.te;
}

// Words that mean yes / no, for confirming a guess by voice.
const YES = {
  te: ['avunu', 'aunu', 'అవును', 'sare', 'సరే'],
  hi: ['haan', 'ha', 'हाँ', 'हां', 'ji', 'जी', 'theek'],
  en: ['yes', 'yeah', 'yep', 'correct', 'right', 'ok', 'okay'],
  ta: ['aamaam', 'aama', 'ஆமாம்', 'ஆமா'],
  kn: ['haudu', 'ಹೌದು'],
  ml: ['athe', 'അതെ'],
  bn: ['hyan', 'haan', 'হ্যাঁ'],
  mr: ['ho', 'हो', 'hoy'],
  gu: ['haa', 'હા'],
  pa: ['haan', 'ਹਾਂ'],
  od: ['han', 'ହଁ'],
  as: ['hoy', 'হয়'],
  ur: ['haan', 'ہاں', 'ji'],
};
const NO = {
  te: ['kaadu', 'kadu', 'కాదు', 'vaddu', 'వద్దు', 'ledu', 'లేదు'],
  hi: ['nahin', 'nahi', 'नहीं', 'na', 'ना'],
  en: ['no', 'nope', 'wrong', 'not'],
  ta: ['illai', 'illa', 'இல்லை'],
  kn: ['illa', 'ಇಲ್ಲ'],
  ml: ['illa', 'ഇല്ല'],
  bn: ['na', 'না'],
  mr: ['nahi', 'नाही'],
  gu: ['naa', 'ના'],
  pa: ['nahin', 'ਨਹੀਂ'],
  od: ['na', 'ନା'],
  as: ['nohoy', 'নহয়'],
  ur: ['nahin', 'نہیں'],
};

export function yesWords(id) {
  return [...(YES[id] || []), 'yes', 'haan'];
}
export function noWords(id) {
  return [...(NO[id] || []), 'no', 'nahin'];
}
