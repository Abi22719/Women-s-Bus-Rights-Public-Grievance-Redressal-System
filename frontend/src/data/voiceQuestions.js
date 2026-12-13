export const VOICE_WELCOME_MESSAGES = {
  ta: 'வணக்கம்! பெண்கள் பேருந்து உரிமை இணையதளத்திற்கு உங்களை வரவேற்கிறோம். உங்கள் புகாரை குரல் மூலம் பதிவு செய்யலாம். தொடங்க மைக்ரோஃபோனை அழுத்தவும்.',
  en: "Welcome to Women's Bus Rights. You can register your complaint using your voice. Press the microphone button to get started.",
};

export const VOICE_QUESTIONS = [
  {
    step: 1,
    key: 'reporter_name',
    optional: true,
    en: 'What is your name?',
    ta: 'உங்கள் பெயர் என்ன?',
    hintEn: 'Say your name, or skip if you prefer anonymous submission.',
    hintTa: 'உங்கள் பெயரைச் சொல்லவும், அல்லது அடையாளம் மறைக்கத் தவிர்க்கவும்.',
  },
  {
    step: 2,
    key: 'district',
    optional: false,
    en: 'Which district did the incident happen in?',
    ta: 'சம்பவம் எந்த மாவட்டத்தில் நடந்தது?',
    hintEn: 'Example: Chennai, Madurai, Coimbatore, Salem.',
    hintTa: 'எடுத்துக்காட்டு: சென்னை, மதுரை, கோயம்புத்தூர், சேலம்.',
  },
  {
    step: 3,
    key: 'route_number',
    optional: false,
    en: 'What is the bus route number?',
    ta: 'பேருந்து வழித்தட எண் என்ன?',
    hintEn: 'Example: 21G, 47A, M70, 500.',
    hintTa: 'எடுத்துக்காட்டு: 21G, 47A, M70, 500.',
  },
  {
    step: 4,
    key: 'boarding_stop',
    optional: false,
    en: 'What is the bus-stop name?',
    ta: 'பேருந்து நிறுத்தத்தின் பெயர் என்ன?',
    hintEn: 'Example: Guindy Race Course, Periyar Bus Stand.',
    hintTa: 'எடுத்துக்காட்டு: கிண்டி, பெரியார் பேருந்து நிலையம்.',
  },
  {
    step: 5,
    key: 'incident_datetime',
    optional: false,
    en: 'What was the date and time?',
    ta: 'சம்பவம் நடந்த தேதி மற்றும் நேரம் என்ன?',
    hintEn: 'Example: Today at 8:30 AM, or yesterday evening 6 PM.',
    hintTa: 'எடுத்துக்காட்டு: இன்று காலை 8:30, அல்லது நேற்று மாலை 6 மணி.',
  },
  {
    step: 6,
    key: 'description',
    optional: false,
    en: 'What happened?',
    ta: 'என்ன நடந்தது என்பதை விவரிக்கவும்.',
    hintEn: 'Describe what happened briefly in Tamil, English, or Tanglish.',
    hintTa: 'நடந்ததைத் தமிழ், ஆங்கிலம் அல்லது கலந்து சுருக்கமாகக் கூறவும்.',
  },
  {
    step: 7,
    key: 'wants_evidence',
    optional: true,
    en: 'Would you like to attach evidence?',
    ta: 'ஆதாரம் இணைக்க விரும்புகிறீர்களா?',
    hintEn: 'Say Yes, or optionally record an audio note below to attach on the form.',
    hintTa: 'ஆம் எனக் கூறவும் அல்லது கீழே ஒலி ஆதாரம் பதிவு செய்து படிவத்துடன் இணைக்கவும்.',
  },
];

export const DISTRICT_ALIASES = {
  chennai: 'Chennai',
  சென்னை: 'Chennai',
  madurai: 'Madurai',
  மதுரை: 'Madurai',
  coimbatore: 'Coimbatore',
  கோயம்புத்தூர்: 'Coimbatore',
  கோவை: 'Coimbatore',
  salem: 'Salem',
  சேலம்: 'Salem',
  tiruchirappalli: 'Tiruchirappalli',
  trichy: 'Tiruchirappalli',
  திருச்சி: 'Tiruchirappalli',
  திருச்சிராப்பள்ளி: 'Tiruchirappalli',
  tirunelveli: 'Tirunelveli',
  திருநெல்வேலி: 'Tirunelveli',
  vellore: 'Vellore',
  வேலூர்: 'Vellore',
  erode: 'Erode',
  ஈரோடு: 'Erode',
  thanjavur: 'Thanjavur',
  தஞ்சாவூர்: 'Thanjavur',
  chengalpattu: 'Chengalpattu',
  செங்கல்பட்டு: 'Chengalpattu',
  kancheepuram: 'Kancheepuram',
  காஞ்சிபுரம்: 'Kancheepuram',
  tiruppur: 'Tiruppur',
  திருப்பூர்: 'Tiruppur',
};

const TANGLISH_WORDS = new Set([
  'nirkala',
  'nikkala',
  'ponanga',
  'illa',
  'illai',
  'la',
  'kitta',
  'varala',
  'kudukala',
  'nethu',
  'inniku',
  'kaalai',
  'maalai',
]);

export function detectSpokenLocale(text, preferredLocale = 'ta-IN') {
  const cleaned = String(text || '').trim();
  if (!cleaned) return { locale: preferredLocale, experimentalTanglish: false };
  const hasTamil = /[\u0B80-\u0BFF]/.test(cleaned);
  const hasLatin = /[A-Za-z]/.test(cleaned);
  const tokens = cleaned.toLowerCase().match(/[a-z]+/g) || [];
  const tanglishHit = tokens.some((tok) => TANGLISH_WORDS.has(tok));
  if (hasTamil && hasLatin) {
    return { locale: 'ta-IN', experimentalTanglish: true };
  }
  if (hasTamil) {
    return { locale: 'ta-IN', experimentalTanglish: false };
  }
  if (tanglishHit) {
    return { locale: 'en-IN', experimentalTanglish: true };
  }
  return { locale: hasLatin ? 'en-IN' : preferredLocale, experimentalTanglish: false };
}

export function matchVoiceNavCommand(transcript) {
  const lower = String(transcript || '').trim().toLowerCase();
  if (!lower) return null;
  if (
    lower.includes('open complaint form') ||
    lower.includes('new complaint') ||
    lower.includes('register complaint') ||
    lower.includes('புகார் படிவம்') ||
    lower.includes('புதிய புகார்')
  ) {
    return 'open_complaint_form';
  }
  if (
    lower.includes('open dashboard') ||
    lower.includes('go to dashboard') ||
    lower.includes('டாஷ்போர்டு')
  ) {
    return 'open_dashboard';
  }
  if (
    lower.includes('track complaint') ||
    lower.includes('complaint status') ||
    lower.includes('புகார் கண்காணி')
  ) {
    return 'track_complaint';
  }
  if (lower.includes('go back') || lower.includes('previous') || lower.includes('பின் செல்ல')) {
    return 'go_back';
  }
  if (
    lower.includes('read complaint summary') ||
    lower.includes('read summary') ||
    lower.includes('சுருக்கத்தை வாசி')
  ) {
    return 'read_summary';
  }
  if (
    lower.includes('change language') ||
    lower.includes('switch language') ||
    lower.includes('மொழி மாற்று')
  ) {
    return 'change_language';
  }
  if (
    lower.includes('forgot password') ||
    lower.includes('reset password') ||
    lower.includes('கடவுச்சொல் மறந்து') ||
    lower.includes('கடவுச்சொல் மீட்டமை')
  ) {
    return 'open_forgot_password';
  }
  if (
    lower.includes('create account') ||
    lower.includes('open register') ||
    lower.includes('sign up') ||
    lower.includes('பதிவு செய்') ||
    lower.includes('கணக்கு தொடங்கு')
  ) {
    return 'open_register';
  }
  if (
    lower.includes('open login') ||
    lower.includes('sign in') ||
    lower.includes('login page') ||
    lower.includes('உள்நுழை')
  ) {
    return 'open_login';
  }
  return null;
}

export function extractFieldsFromVoiceAnswer(questionKey, rawTranscript) {
  const raw = String(rawTranscript || '').replace(/\s+/g, ' ').trim();
  const lower = raw.toLowerCase();
  const isSkip = ['skip', 'pass', 'anonymous', 'தவிர்', 'வேண்டாம்'].includes(lower);

  if (questionKey === 'reporter_name') {
    if (isSkip) return { reporter_name: '', is_anonymous: true, skipped: true };
    const cleaned = raw
      .replace(/^(my name is|i am|நான்|என் பெயர்)\s+/i, '')
      .replace(/\.$/, '')
      .trim();
    return { reporter_name: cleaned || raw, is_anonymous: false, skipped: false };
  }

  if (questionKey === 'district') {
    let matched = '';
    for (const [alias, canonical] of Object.entries(DISTRICT_ALIASES)) {
      if (lower.includes(alias) || raw.includes(alias)) {
        matched = canonical;
        break;
      }
    }
    return { district: matched || raw, skipped: false };
  }

  if (questionKey === 'route_number') {
    const match = raw.match(/\b([A-Za-z]{0,2}\d{1,4}[A-Za-z]{0,2})\b/);
    return { route_number: match ? match[1].toUpperCase() : raw.slice(0, 32), skipped: false };
  }

  if (questionKey === 'boarding_stop') {
    const cleaned = raw
      .replace(/^(at |near |bus stop is |stop is |பேருந்து நிறுத்தம் )\s*/i, '')
      .replace(/\.$/, '')
      .trim();
    return { boarding_stop: cleaned || raw, skipped: false };
  }

  if (questionKey === 'incident_datetime') {
    const now = new Date();
    const isoDateMatch = raw.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    let dateVal = now.toISOString().slice(0, 10);
    if (isoDateMatch) {
      dateVal = isoDateMatch[1];
    } else if (lower.includes('yesterday') || raw.includes('நேற்று') || lower.includes('nethu')) {
      const y = new Date(now.getTime() - 86400000);
      dateVal = y.toISOString().slice(0, 10);
    }

    let timeVal = '09:00';
    const timeMatch = raw.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/i);
    if (timeMatch) {
      let hr = parseInt(timeMatch[1], 10);
      const mn = parseInt(timeMatch[2] || '0', 10);
      const ampm = (timeMatch[3] || '').toLowerCase().replace(/\./g, '');
      if (ampm === 'pm' && hr < 12) hr += 12;
      else if (ampm === 'am' && hr === 12) hr = 0;
      else if (
        !ampm &&
        (lower.includes('evening') || lower.includes('night') || raw.includes('மாலை') || raw.includes('இரவு')) &&
        hr < 12
      ) {
        hr += 12;
      }
      if (hr >= 0 && hr <= 23 && mn >= 0 && mn <= 59) {
        timeVal = `${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
      }
    }
    return { incident_date: dateVal, incident_time_only: timeVal, skipped: false };
  }

  if (questionKey === 'description') {
    return { description: raw, skipped: false };
  }

  if (questionKey === 'wants_evidence') {
    const wants =
      lower.includes('yes') ||
      lower.includes('attach') ||
      lower.includes('audio') ||
      lower.includes('photo') ||
      raw.includes('ஆம்') ||
      raw.includes('ஆமாம்');
    return { wants_evidence: wants, skipped: !wants };
  }

  return { skipped: isSkip };
}

export function inferCategoryFromVoiceText(text) {
  const lower = String(text || '').toLowerCase();
  if (!lower) return '';
  if (lower.includes('passed') || lower.includes('without stopping') || lower.includes('நிற்காமல்') || lower.includes('nirkala')) {
    return 'bus_passed_without_stopping';
  }
  if (lower.includes('refused') || lower.includes('free') || lower.includes('zero ticket') || lower.includes('மறு')) {
    return 'refused_travel';
  }
  if (lower.includes('harass') || lower.includes('unsafe') || lower.includes('துன்புறு')) {
    return 'harassment';
  }
  if (lower.includes('stop') && (lower.includes('dark') || lower.includes('neglect') || lower.includes('நிறுத்தம்'))) {
    return 'bus_stop_negligence';
  }
  return 'other_bus_issue';
}
