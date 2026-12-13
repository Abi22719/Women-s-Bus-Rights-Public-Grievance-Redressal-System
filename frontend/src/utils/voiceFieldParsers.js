import { DISTRICT_ALIASES } from '../data/voiceQuestions';

export const FIELD_VOICE_PROMPTS = {
  reporter_name: {
    en: 'Please tell me your full name.',
    ta: 'உங்கள் முழு பெயரைச் சொல்லுங்கள்.',
  },
  reporter_phone: {
    en: 'Please say your ten-digit mobile number.',
    ta: 'உங்கள் பத்து இலக்கக் கைபேசி எண்ணைச் சொல்லுங்கள்.',
  },
  reporter_email: {
    en: 'Please say your email address, if available.',
    ta: 'உங்கள் மின்னஞ்சல் முகவரியைச் சொல்லுங்கள்.',
  },
  preferred_language: {
    en: 'Please say your preferred language, English or Tamil.',
    ta: 'உங்கள் விருப்ப மொழியைச் சொல்லுங்கள்: தமிழ் அல்லது ஆங்கிலம்.',
  },
  district: {
    en: 'Please tell me your district name.',
    ta: 'உங்கள் மாவட்டத்தின் பெயரைச் சொல்லுங்கள்.',
  },
  town_area: {
    en: 'Please tell me your town or area name.',
    ta: 'ஊர் அல்லது பகுதியின் பெயரைச் சொல்லுங்கள்.',
  },
  boarding_stop: {
    en: 'Please tell me the bus stop where you were waiting.',
    ta: 'நீங்கள் காத்திருந்த பேருந்து நிறுத்தத்தின் பெயரைச் சொல்லுங்கள்.',
  },
  location_search: {
    en: 'Please say the bus stop or landmark to search on the map.',
    ta: 'வரைபடத்தில் தேட வேண்டிய பேருந்து நிறுத்தத்தைச் சொல்லுங்கள்.',
  },
  route_number: {
    en: 'Please tell me the bus route number.',
    ta: 'பேருந்து வழித்தட எண்ணைச் சொல்லுங்கள்.',
  },
  bus_registration: {
    en: 'Please tell me the bus registration number, if available.',
    ta: 'பேருந்து பதிவு எண்ணைச் சொல்லுங்கள்.',
  },
  incident_date: {
    en: 'On which date did this incident happen?',
    ta: 'இந்தச் சம்பவம் எந்தத் தேதியில் நடந்தது?',
  },
  incident_time_only: {
    en: 'At approximately what time did the incident happen?',
    ta: 'இந்தச் சம்பவம் சுமார் எத்தனை மணிக்கு நடந்தது?',
  },
  category: {
    en: 'Please tell me the type of complaint.',
    ta: 'புகாரின் வகையைச் சொல்லுங்கள்.',
  },
  description: {
    en: 'Please explain what happened. You can speak naturally in Tamil or English.',
    ta: 'என்ன நடந்தது என்பதைத் தமிழ் அல்லது ஆங்கிலத்தில் தெளிவாகச் சொல்லுங்கள்.',
  },
  additional_info: {
    en: 'Would you like to provide any additional information?',
    ta: 'கூடுதல் தகவல்கள் ஏதேனும் வழங்க விரும்புகிறீர்களா?',
  },
};

const DIGIT_WORDS = {
  zero: 0, oh: 0, o: 0, nil: 0, பூஜ்யம்: 0, சுழியம்: 0,
  one: 1, first: 1, ஒன்று: 1, ஒன்னு: 1,
  two: 2, second: 2, இரண்டு: 2, ரெண்டு: 2,
  three: 3, third: 3, மூன்று: 3, மூணு: 3,
  four: 4, fourth: 4, நான்கு: 4, நாலு: 4,
  five: 5, fifth: 5, ஐந்து: 5, அஞ்சு: 5,
  six: 6, sixth: 6, ஆறு: 6,
  seven: 7, seventh: 7, ஏழு: 7,
  eight: 8, eighth: 8, எட்டு: 8,
  nine: 9, ninth: 9, ஒன்பது: 9,
  ten: 10, tenth: 10, பத்து: 10,
  eleven: 11, eleventh: 11,
  twelve: 12, twelfth: 12,
  thirteen: 13, thirteenth: 13,
  fourteen: 14, fourteenth: 14,
  fifteen: 15, fifteenth: 15,
  sixteen: 16, sixteenth: 16,
  seventeen: 17, seventeenth: 17,
  eighteen: 18, eighteenth: 18,
  nineteen: 19, nineteenth: 19,
};

const TENS_WORDS = {
  twenty: 20, twentieth: 20,
  thirty: 30, thirtieth: 30,
  forty: 40, fortieth: 40,
  fifty: 50, fiftieth: 50,
  sixty: 60, sixtieth: 60,
  seventy: 70, seventieth: 70,
  eighty: 80, eightieth: 80,
  ninety: 90, ninetieth: 90,
};

const MONTHS = {
  january: 1, jan: 1, ஜனவரி: 1,
  february: 2, feb: 2, பிப்ரவரி: 2,
  march: 3, mar: 3, மார்ச்: 3,
  april: 4, apr: 4, ஏப்ரல்: 4,
  may: 5, மே: 5,
  june: 6, jun: 6, ஜூன்: 6,
  july: 7, jul: 7, ஜூலை: 7,
  august: 8, aug: 8, ஆகஸ்ட்: 8,
  september: 9, sep: 9, sept: 9, செப்டம்பர்: 9,
  october: 10, oct: 10, அக்டோபர்: 10,
  november: 11, nov: 11, நவம்பர்: 11,
  december: 12, dec: 12, டிசம்பர்: 12,
};

/**
 * Convert spoken digits/number words into a compact digit string (supports double/triple & Tamil words).
 */
export function spokenWordsToDigits(rawText) {
  const tokens = String(rawText || '')
    .toLowerCase()
    .replace(/[.,!?]+/g, ' ')
    .split(/[\s\-]+/)
    .filter(Boolean);

  let out = '';
  let repeat = 1;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === 'double') {
      repeat = 2;
      continue;
    }
    if (tok === 'triple') {
      repeat = 3;
      continue;
    }
    if (/^\d+$/.test(tok)) {
      out += tok.repeat(repeat);
      repeat = 1;
      continue;
    }
    if (tok in TENS_WORDS) {
      let val = TENS_WORDS[tok];
      const next = tokens[i + 1];
      if (next && next in DIGIT_WORDS && DIGIT_WORDS[next] > 0 && DIGIT_WORDS[next] < 10) {
        val += DIGIT_WORDS[next];
        i += 1;
      }
      out += String(val);
      repeat = 1;
      continue;
    }
    if (tok in DIGIT_WORDS) {
      out += String(DIGIT_WORDS[tok]).repeat(repeat);
      repeat = 1;
      continue;
    }
    repeat = 1;
  }
  return out;
}

function parseSpokenYear(tokens) {
  for (let i = 0; i < tokens.length; i += 1) {
    if (/^(19|20)\d{2}$/.test(tokens[i])) {
      return Number(tokens[i]);
    }
  }
  // e.g. "two thousand twenty six" or "two thousand and twenty-six"
  const idx = tokens.indexOf('thousand');
  if (idx > 0 && DIGIT_WORDS[tokens[idx - 1]] === 2) {
    let year = 2000;
    for (let j = idx + 1; j < tokens.length; j += 1) {
      const t = tokens[j];
      if (t === 'and') continue;
      if (/^\d{1,2}$/.test(t)) {
        year += Number(t);
      } else if (t in TENS_WORDS) {
        year += TENS_WORDS[t];
      } else if (t in DIGIT_WORDS) {
        year += DIGIT_WORDS[t];
      }
    }
    if (year >= 2000 && year <= 2099) return year;
  }
  return null;
}

function parseSpokenDay(tokens) {
  for (const tok of tokens) {
    const numMatch = tok.match(/^(\d{1,2})(?:st|nd|rd|th)?$/);
    if (numMatch) {
      const v = Number(numMatch[1]);
      if (v >= 1 && v <= 31) return v;
    }
  }
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok in TENS_WORDS) {
      let val = TENS_WORDS[tok];
      const next = tokens[i + 1];
      if (next && next in DIGIT_WORDS && DIGIT_WORDS[next] < 10) {
        val += DIGIT_WORDS[next];
      }
      if (val >= 1 && val <= 31) return val;
    }
    if (tok in DIGIT_WORDS && DIGIT_WORDS[tok] >= 1 && DIGIT_WORDS[tok] <= 19) {
      return DIGIT_WORDS[tok];
    }
  }
  return null;
}

export function normalizeSpokenDate(rawText) {
  const raw = String(rawText || '').trim();
  const lower = raw.toLowerCase();
  const now = new Date();

  const isoMatch = raw.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  if (lower.includes('today') || raw.includes('இன்று')) {
    return now.toISOString().slice(0, 10);
  }
  if (lower.includes('yesterday') || raw.includes('நேற்று') || lower.includes('nethu')) {
    return new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
  }

  const tokens = lower.replace(/[.,!?]+/g, ' ').split(/[\s\-]+/).filter(Boolean);
  let month = null;
  let monthIdx = -1;
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] in MONTHS) {
      month = MONTHS[tokens[i]];
      monthIdx = i;
      break;
    }
  }
  if (!month) return null;

  const year = parseSpokenYear(tokens.slice(monthIdx + 1)) || parseSpokenYear(tokens) || now.getFullYear();
  const dayTokens = tokens.filter((_, idx) => idx !== monthIdx && idx <= monthIdx + 2);
  const day = parseSpokenDay(dayTokens.slice(0, monthIdx)) || parseSpokenDay(dayTokens) || now.getDate();

  if (day < 1 || day > 31) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function normalizeSpokenTime(rawText) {
  const raw = String(rawText || '').trim();
  const lower = raw.toLowerCase();

  if (lower.includes('noon') || raw.includes('மதியம் 12')) return '12:00';
  if (lower.includes('midnight') || raw.includes('நள்ளிரவு')) return '00:00';

  const isPm =
    /\b(pm|p\.m\.|evening|night|afternoon)\b/.test(lower) ||
    raw.includes('மாலை') ||
    raw.includes('இரவு') ||
    raw.includes('மதியம்');
  const isAm = /\b(am|a\.m\.|morning)\b/.test(lower) || raw.includes('காலை');

  const colonMatch = raw.match(/\b(\d{1,2}):(\d{2})\b/);
  let hour = null;
  let minute = 0;

  if (colonMatch) {
    hour = Number(colonMatch[1]);
    minute = Number(colonMatch[2]);
  } else {
    const cleaned = lower
      .replace(/\b(at|around|approximately|in|the|morning|evening|night|afternoon|am|pm|o'clock|oclock)\b/g, ' ')
      .replace(/[.,!?]+/g, ' ')
      .split(/[\s\-]+/)
      .filter(Boolean);

    const nums = [];
    for (let i = 0; i < cleaned.length; i += 1) {
      const tok = cleaned[i];
      if (/^\d{1,2}$/.test(tok)) {
        nums.push(Number(tok));
      } else if (tok in TENS_WORDS) {
        let v = TENS_WORDS[tok];
        const next = cleaned[i + 1];
        if (next && next in DIGIT_WORDS && DIGIT_WORDS[next] < 10) {
          v += DIGIT_WORDS[next];
          i += 1;
        }
        nums.push(v);
      } else if (tok in DIGIT_WORDS) {
        nums.push(DIGIT_WORDS[tok]);
      } else if (tok === 'half') {
        nums.push(30);
      }
    }

    if (nums.length === 0) return null;
    hour = nums[0];
    minute = nums[1] !== undefined && nums[1] <= 59 ? nums[1] : 0;
  }

  if (hour == null || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  if (isPm && hour < 12) hour += 12;
  if (isAm && hour === 12) hour = 0;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function mapSpokenCategory(rawText) {
  const raw = String(rawText || '').trim();
  const lower = raw.toLowerCase();
  if (!lower) return null;

  if (
    lower.includes('passed') ||
    lower.includes('without stopping') ||
    lower.includes('skipped') ||
    raw.includes('நிற்காமல்')
  ) {
    return 'bus_passed_without_stopping';
  }
  if (
    lower.includes('refused') ||
    lower.includes('deny') ||
    lower.includes('allow boarding') ||
    lower.includes('did not allow') ||
    lower.includes('free bus') ||
    raw.includes('மறு') ||
    raw.includes('ஏற விட')
  ) {
    return 'refused_travel';
  }
  if (
    lower.includes('did not stop') ||
    lower.includes("didn't stop") ||
    lower.includes('failed to stop') ||
    lower.includes('not stop') ||
    raw.includes('நிறுத்தவில்லை')
  ) {
    return 'driver_failed_to_stop';
  }
  if (
    lower.includes('stop negligence') ||
    lower.includes('unsafe stop') ||
    lower.includes('lighting') ||
    lower.includes('shelter') ||
    raw.includes('நிறுத்தப்')
  ) {
    return 'bus_stop_negligence';
  }
  if (
    lower.includes('inappropriately') ||
    lower.includes('misconduct') ||
    lower.includes('rude') ||
    lower.includes('harass') ||
    lower.includes('other') ||
    raw.includes('தகாத') ||
    raw.includes('மற்ற')
  ) {
    return 'other_bus_issue';
  }
  return null;
}

/**
 * Clean whitespace and English grammar/punctuation without translating Tamil text.
 */
export function cleanupComplaintText(rawText) {
  const cleaned = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  const hasTamil = /[\u0B80-\u0BFF]/.test(cleaned);
  if (hasTamil) {
    return cleaned;
  }

  // Capitalize first letter and sentence starts for English complaint text
  let formatted = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  formatted = formatted.replace(/([.!?]\s+)([a-z])/g, (_, p1, p2) => `${p1}${p2.toUpperCase()}`);
  if (!/[.!?]$/.test(formatted)) {
    formatted += '.';
  }
  return formatted;
}

export function parseSpokenFieldValue(fieldId, rawTranscript, { districts = [] } = {}) {
  const raw = String(rawTranscript || '').replace(/\s+/g, ' ').trim();
  if (!raw) {
    return { valid: false, value: '', warning: 'No speech detected. Please try again.' };
  }

  switch (fieldId) {
    case 'reporter_name': {
      const cleaned = raw
        .replace(/^(my name is|i am|this is|name is|எனது பெயர்|என் பெயர்|நான்)\s+/i, '')
        .replace(/[.!?]+$/, '')
        .trim();
      return { valid: cleaned.length >= 2, value: cleaned };
    }

    case 'reporter_phone': {
      const digits = spokenWordsToDigits(raw);
      const tenDigit = digits.length > 10 && digits.startsWith('91') ? digits.slice(2, 12) : digits;
      if (tenDigit.length === 10) {
        return { valid: true, value: tenDigit };
      }
      if (tenDigit.length >= 10 && tenDigit.length <= 15) {
        return { valid: true, value: tenDigit };
      }
      return {
        valid: false,
        value: tenDigit,
        warning: 'Please say a complete 10-digit mobile number.',
      };
    }

    case 'reporter_email': {
      const normalized = raw
        .toLowerCase()
        .replace(/\s+at\s+/g, '@')
        .replace(/\s+dot\s+/g, '.')
        .replace(/\s+/g, '')
        .replace(/[.!?]+$/, '');
      const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
      return {
        valid,
        value: normalized,
        warning: valid ? '' : 'Please say a clear email address (e.g. name at gmail dot com).',
      };
    }

    case 'route_number': {
      const stripped = raw
        .replace(/^(bus\s+route\s+number|route\s+number|route\s+no|route|bus|வழித்தட\s+எண்|பேருந்து)\s*/i, '')
        .replace(/[.!?]+$/, '')
        .trim();
      const directCode = stripped.match(/^([A-Za-z]{0,2}\s*\d{1,4}\s*[A-Za-z]{0,2})$/);
      if (directCode) {
        return { valid: true, value: directCode[1].replace(/\s+/g, '').toUpperCase() };
      }
      const digits = spokenWordsToDigits(stripped);
      if (digits) {
        const suffix = stripped.match(/\b([A-Za-z])\s*$/);
        return {
          valid: true,
          value: `${digits}${suffix ? suffix[1].toUpperCase() : ''}`,
        };
      }
      return { valid: stripped.length > 0, value: stripped.slice(0, 32).toUpperCase() };
    }

    case 'bus_registration': {
      const tokens = raw
        .replace(/^(bus\s+registration\s+number|registration\s+number|number\s+is|reg\s+no)\s+/i, '')
        .replace(/[.!?]+$/, '')
        .split(/[\s\-]+/)
        .filter(Boolean);
      const compact = tokens
        .map((tok) => {
          const lower = tok.toLowerCase();
          if (lower in DIGIT_WORDS) return String(DIGIT_WORDS[lower]);
          if (lower in TENS_WORDS) return String(TENS_WORDS[lower]);
          return tok.toUpperCase();
        })
        .join('')
        .replace(/[^A-Z0-9]/g, '');
      return { valid: compact.length > 0, value: compact.slice(0, 20) };
    }

    case 'boarding_stop':
    case 'town_area':
    case 'location_search': {
      const cleaned = raw
        .replace(/^(at|near|waiting at|bus stop is|stop is|town is|area is|பேருந்து நிறுத்தம்)\s+/i, '')
        .replace(/[.!?]+$/, '')
        .trim();
      return { valid: cleaned.length >= 2, value: cleaned };
    }

    case 'district': {
      const lower = raw.toLowerCase().replace(/[.!?]+$/, '').trim();
      for (const [alias, canonical] of Object.entries(DISTRICT_ALIASES)) {
        if (lower.includes(alias) || raw.includes(alias)) {
          return { valid: true, value: canonical };
        }
      }
      const matched = districts.find(
        (d) => d.toLowerCase() === lower || lower.includes(d.toLowerCase()) || d.toLowerCase().includes(lower)
      );
      if (matched) {
        return { valid: true, value: matched };
      }
      return {
        valid: false,
        value: '',
        warning: 'District not matched. Please repeat a Tamil Nadu district name.',
      };
    }

    case 'incident_date': {
      const isoDate = normalizeSpokenDate(raw);
      if (!isoDate) {
        return { valid: false, value: '', warning: 'Could not recognize the date. Please say e.g. 7 December 2026.' };
      }
      return { valid: true, value: isoDate };
    }

    case 'incident_time_only': {
      const time24 = normalizeSpokenTime(raw);
      if (!time24) {
        return {
          valid: false,
          value: '',
          warning: 'Could not recognize the time. Please say e.g. 9 30 AM.',
        };
      }
      return { valid: true, value: time24 };
    }

    case 'category': {
      const cat = mapSpokenCategory(raw);
      if (!cat) {
        return {
          valid: false,
          value: '',
          warning: 'Please say a complaint type such as "driver did not stop" or "refused boarding".',
        };
      }
      return { valid: true, value: cat };
    }

    case 'description':
    case 'additional_info': {
      const formatted = cleanupComplaintText(raw);
      return { valid: formatted.length > 0, value: formatted };
    }

    case 'preferred_language': {
      const lower = raw.toLowerCase();
      if (lower.includes('tamil') || raw.includes('தமிழ்') || lower === 'ta') {
        return { valid: true, value: 'ta' };
      }
      if (lower.includes('english') || raw.includes('ஆங்கிலம்') || raw.includes('இங்கிலீஷ்') || lower === 'en') {
        return { valid: true, value: 'en' };
      }
      return {
        valid: false,
        value: '',
        warning: 'Please say "English" or "Tamil".',
      };
    }

    default:
      return { valid: true, value: raw };
  }
}
