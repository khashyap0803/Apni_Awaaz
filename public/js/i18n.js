// Interface text in Telugu, Hindi and English. Other languages use English
// for the interface, but all phrases and speech stay in the user's language.

const STRINGS = {
  en: {
    tagline: 'Your voice, understood.',
    speak: 'Speak',
    tapToSpeak: 'Tap the button and speak. Take your time.',
    listening: 'Listening… take your time',
    tapToFinish: 'Tap again when you are done',
    understanding: 'Understanding…',
    didYouMean: 'Did you mean',
    yes: 'Yes',
    no: 'No',
    noneOfThese: 'None of these',
    tryAgain: 'Try again',
    speakAloud: 'Speak aloud',
    whatsapp: 'WhatsApp',
    callFamily: 'Call family',
    copy: 'Copy',
    copied: 'Copied',
    phrases: 'Phrases',
    progress: 'Progress',
    family: 'Family',
    settings: 'Settings',
    teach: 'Teach my voice',
    tooNoisy: 'It is too noisy. Hold the phone closer and say it again.',
    notHeard: "I didn't hear that. Please try again.",
    tooLoud: 'Too loud. Hold the phone a little further away.',
    good: 'Good! Next phrase.',
    emergency: 'Emergency — call now',
    youSaid: 'You said: {x}. Is that right?',
    sayYesNo: 'Say yes or no',
    chooseLanguage: 'Choose your language',
    sayYourWay: 'Say it your way. Any sound you can make the same way each time works.',
    listen: 'Listen',
    record: 'Record',
    skip: 'Skip',
    back: 'Back',
    doneForNow: 'Done for now',
    next: 'Next',
    understood: 'Understood',
    speakAnother: 'Speak again',
    sure: 'sure',
    standardHeard: 'Standard speech AI heard',
    apniUnderstood: 'Apni Awaaz understood',
    nothingHeard: '(nothing)',
    notUsed: 'not used',
  },
  hi: {
    tagline: 'आपकी आवाज़, समझी गई।',
    speak: 'बोलिए',
    tapToSpeak: 'बटन दबाइए और बोलिए। आराम से।',
    listening: 'सुन रहे हैं… आराम से बोलिए',
    tapToFinish: 'बोलना हो जाए तो फिर से दबाइए',
    understanding: 'समझ रहे हैं…',
    didYouMean: 'क्या आपने कहा',
    yes: 'हाँ',
    no: 'नहीं',
    noneOfThese: 'इनमें से कोई नहीं',
    tryAgain: 'फिर से बोलिए',
    speakAloud: 'बोलकर सुनाएँ',
    whatsapp: 'WhatsApp',
    callFamily: 'परिवार को फ़ोन',
    copy: 'कॉपी',
    copied: 'कॉपी हो गया',
    phrases: 'वाक्य',
    progress: 'प्रगति',
    family: 'परिवार',
    settings: 'सेटिंग्स',
    teach: 'अपनी आवाज़ सिखाएँ',
    tooNoisy: 'बहुत शोर है। फ़ोन पास रखकर फिर से बोलिए।',
    notHeard: 'सुनाई नहीं दिया। फिर से बोलिए।',
    tooLoud: 'आवाज़ बहुत तेज़ है। फ़ोन थोड़ा दूर रखिए।',
    good: 'बढ़िया! अगला वाक्य।',
    emergency: 'आपातकाल — अभी फ़ोन करें',
    youSaid: 'आपने कहा: {x}. सही है?',
    sayYesNo: '"हाँ" या "नहीं" बोलिए',
    chooseLanguage: 'अपनी भाषा चुनिए',
    sayYourWay: 'अपने तरीके से बोलिए। जो आवाज़ आप हर बार एक जैसी निकाल सकें, वही काफ़ी है।',
    listen: 'सुनिए',
    record: 'रिकॉर्ड',
    skip: 'छोड़ें',
    back: 'पीछे',
    doneForNow: 'अभी के लिए बस',
    next: 'आगे',
    understood: 'समझ गए',
    speakAnother: 'फिर बोलिए',
    sure: 'पक्का',
    standardHeard: 'आम स्पीच AI ने सुना',
    apniUnderstood: 'अपनी आवाज़ ने समझा',
    nothingHeard: '(कुछ नहीं)',
    notUsed: 'इस्तेमाल नहीं हुआ',
  },
  te: {
    tagline: 'మీ గొంతు, అర్థమవుతుంది.',
    speak: 'మాట్లాడండి',
    tapToSpeak: 'బటన్ నొక్కి మాట్లాడండి. నెమ్మదిగా చెప్పండి.',
    listening: 'వింటున్నాను… నెమ్మదిగా చెప్పండి',
    tapToFinish: 'అయిపోయాక మళ్ళీ నొక్కండి',
    understanding: 'అర్థం చేసుకుంటున్నాను…',
    didYouMean: 'మీరు అన్నది',
    yes: 'అవును',
    no: 'కాదు',
    noneOfThese: 'ఇవేవీ కాదు',
    tryAgain: 'మళ్ళీ చెప్పండి',
    speakAloud: 'చెప్పు',
    whatsapp: 'WhatsApp',
    callFamily: 'కుటుంబానికి ఫోన్',
    copy: 'కాపీ',
    copied: 'కాపీ అయ్యింది',
    phrases: 'మాటలు',
    progress: 'పురోగతి',
    family: 'కుటుంబం',
    settings: 'సెట్టింగ్స్',
    teach: 'నా గొంతు నేర్పించు',
    tooNoisy: 'చాలా సౌండ్ ఉంది. ఫోన్ దగ్గరగా పెట్టి మళ్ళీ చెప్పండి.',
    notHeard: 'వినపడలేదు. మళ్ళీ ప్రయత్నించండి.',
    tooLoud: 'సౌండ్ ఎక్కువగా ఉంది. ఫోన్ కొంచెం దూరంగా పెట్టండి.',
    good: 'బాగుంది! తర్వాతి మాట.',
    emergency: 'అత్యవసరం — ఇప్పుడే ఫోన్ చేయండి',
    youSaid: 'మీరు అన్నది: {x}. కరెక్టేనా?',
    sayYesNo: '"అవును" లేదా "కాదు" చెప్పండి',
    chooseLanguage: 'మీ భాష ఎంచుకోండి',
    sayYourWay: 'మీకు వచ్చినట్టు చెప్పండి. ప్రతిసారీ ఒకేలా చేయగలిగే ఏ శబ్దమైనా సరిపోతుంది.',
    listen: 'వినండి',
    record: 'రికార్డ్',
    skip: 'వదిలేయి',
    back: 'వెనక్కి',
    doneForNow: 'ఇప్పటికి చాలు',
    next: 'తర్వాత',
    understood: 'అర్థమైంది',
    speakAnother: 'మళ్ళీ మాట్లాడండి',
    sure: 'ఖచ్చితం',
    standardHeard: 'సాధారణ స్పీచ్ AI విన్నది',
    apniUnderstood: 'అప్నీ ఆవాజ్ అర్థం చేసుకున్నది',
    nothingHeard: '(ఏమీ లేదు)',
    notUsed: 'వాడలేదు',
  },
};

let uiLang = 'en';

export function setUiLang(lang) {
  uiLang = STRINGS[lang] ? lang : 'en';
  document.documentElement.lang = uiLang;
}

export function getUiLang() {
  return uiLang;
}

export function t(key, vars) {
  let s = STRINGS[uiLang]?.[key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

// English subtitle under a translated label, so caregivers and judges can follow along.
export function en(key) {
  return uiLang === 'en' ? '' : STRINGS.en[key] || '';
}

// A string in a specific language (for spoken prompts).
export function tIn(lang, key, vars) {
  let s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

export function hasUiStrings(lang) {
  return !!STRINGS[lang];
}
