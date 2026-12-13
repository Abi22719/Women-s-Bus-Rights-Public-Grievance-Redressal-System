"""Bilingual Tamil/English voice assistant question library, field extraction, and navigation parser."""

from datetime import datetime, timedelta, timezone
import re

WELCOME_MESSAGES = {
    "ta-IN": (
        "வணக்கம்! பெண்கள் பேருந்து உரிமை இணையதளத்திற்கு உங்களை வரவேற்கிறோம். "
        "உங்கள் புகாரை குரல் மூலம் பதிவு செய்யலாம். தொடங்க மைக்ரோஃபோனை அழுத்தவும்."
    ),
    "en-IN": (
        "Welcome to Women's Bus Rights. You can register your complaint using your voice. "
        "Press the microphone button to get started."
    ),
}

VOICE_QUESTIONS = [
    {
        "step": 1,
        "key": "reporter_name",
        "optional": True,
        "en": "What is your name?",
        "ta": "உங்கள் பெயர் என்ன?",
        "hint_en": "Say your name, or say 'skip' to remain anonymous.",
        "hint_ta": "உங்கள் பெயரைச் சொல்லுங்கள், அல்லது அடையாளம் மறைக்க 'தவிர்' (skip) எனக் கூறலாம்.",
    },
    {
        "step": 2,
        "key": "district",
        "optional": False,
        "en": "Which district did the incident happen in?",
        "ta": "சம்பவம் எந்த மாவட்டத்தில் நடந்தது?",
        "hint_en": "Example: Chennai, Madurai, Coimbatore, Salem.",
        "hint_ta": "எடுத்துக்காட்டு: சென்னை, மதுரை, கோயம்புத்தூர், சேலம்.",
    },
    {
        "step": 3,
        "key": "route_number",
        "optional": False,
        "en": "What is the bus route number?",
        "ta": "பேருந்து வழித்தட எண் என்ன?",
        "hint_en": "Example: 21G, 47A, M70, 500.",
        "hint_ta": "எடுத்துக்காட்டு: 21G, 47A, M70, 500.",
    },
    {
        "step": 4,
        "key": "boarding_stop",
        "optional": False,
        "en": "What is the bus-stop name?",
        "ta": "பேருந்து நிறுத்தத்தின் பெயர் என்ன?",
        "hint_en": "Example: Guindy Race Course, Periyar Bus Stand.",
        "hint_ta": "எடுத்துக்காட்டு: கிண்டி, பெரியார் பேருந்து நிலையம்.",
    },
    {
        "step": 5,
        "key": "incident_datetime",
        "optional": False,
        "en": "What was the date and time?",
        "ta": "சம்பவம் நடந்த தேதி மற்றும் நேரம் என்ன?",
        "hint_en": "Example: Today at 8:30 AM, or yesterday evening 6 PM.",
        "hint_ta": "எடுத்துக்காட்டு: இன்று காலை 8:30, அல்லது நேற்று மாலை 6 மணி.",
    },
    {
        "step": 6,
        "key": "description",
        "optional": False,
        "en": "What happened?",
        "ta": "என்ன நடந்தது என்பதை விவரிக்கவும்.",
        "hint_en": "Describe briefly what happened at the bus stop or inside the bus.",
        "hint_ta": "பேருந்து நிறுத்தத்தில் அல்லது பேருந்தில் நடந்ததைச் சுருக்கமாகக் கூறவும்.",
    },
    {
        "step": 7,
        "key": "wants_evidence",
        "optional": True,
        "en": "Would you like to attach evidence?",
        "ta": "ஆதாரம் இணைக்க விரும்புகிறீர்களா?",
        "hint_en": "Say Yes to attach photos/audio/video on the form, or No/Skip.",
        "hint_ta": "படிவத்தில் புகைப்படம்/ஒலி இணைக்க 'ஆம்' எனவும், இல்லையெனில் 'இல்லை' எனவும் கூறவும்.",
    },
]

DISTRICT_ALIASES = {
    "chennai": "Chennai",
    "சென்னை": "Chennai",
    "madurai": "Madurai",
    "மதுரை": "Madurai",
    "coimbatore": "Coimbatore",
    "கோயம்புத்தூர்": "Coimbatore",
    "கோவை": "Coimbatore",
    "salem": "Salem",
    "சேலம்": "Salem",
    "tiruchirappalli": "Tiruchirappalli",
    "trichy": "Tiruchirappalli",
    "திருச்சி": "Tiruchirappalli",
    "திருச்சிராப்பள்ளி": "Tiruchirappalli",
    "tirunelveli": "Tirunelveli",
    "திருநெல்வேலி": "Tirunelveli",
    "vellore": "Vellore",
    "வேலூர்": "Vellore",
    "erode": "Erode",
    "ஈரோடு": "Erode",
    "thanjavur": "Thanjavur",
    "தஞ்சாவூர்": "Thanjavur",
    "chengalpattu": "Chengalpattu",
    "செங்கல்பட்டு": "Chengalpattu",
    "kancheepuram": "Kancheepuram",
    "காஞ்சிபுரம்": "Kancheepuram",
    "tiruppur": "Tiruppur",
    "திருப்பூர்": "Tiruppur",
    "thoothukudi": "Thoothukudi",
    "தூத்துக்குடி": "Thoothukudi",
}

TANGLISH_MARKERS = {
    "nirkala",
    "nikkala",
    "ponanga",
    "ponan",
    "sonnanga",
    "illai",
    "illa",
    "bus",
    "stop",
    "la",
    "kitta",
    "vandhu",
    "varala",
    "poga",
    "ticket",
    "kudukala",
    "eranga",
    "kaalai",
    "maalai",
    "inniku",
    "nethu",
}

TAMIL_UNICODE_RE = re.compile(r"[\u0B80-\u0BFF]")
ROUTE_CODE_RE = re.compile(r"\b([A-Za-z]{0,2}\d{1,4}[A-Za-z]{0,2})\b")
TIME_RE = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b", re.IGNORECASE)
ISO_DATE_RE = re.compile(r"\b(20\d{2}-\d{2}-\d{2})\b")


def detect_spoken_language(text: str, preferred_locale: str = "ta-IN") -> dict:
    cleaned = (text or "").strip()
    if not cleaned:
        return {"locale": preferred_locale, "mode": "empty", "experimental_tanglish": False}

    tamil_chars = len(TAMIL_UNICODE_RE.findall(cleaned))
    latin_chars = len(re.findall(r"[A-Za-z]", cleaned))
    tokens = set(re.findall(r"[a-z]+", cleaned.lower()))
    tanglish_hits = len(tokens & TANGLISH_MARKERS)

    if tamil_chars > 0 and latin_chars > 2:
        return {"locale": "ta-IN", "mode": "bilingual_mixed", "experimental_tanglish": True}
    if tamil_chars > 0:
        return {"locale": "ta-IN", "mode": "tamil", "experimental_tanglish": False}
    if tanglish_hits >= 1:
        return {"locale": "en-IN", "mode": "tanglish_experimental", "experimental_tanglish": True}
    return {"locale": "en-IN" if latin_chars > 0 else preferred_locale, "mode": "english", "experimental_tanglish": False}


def detect_voice_navigation_command(transcript: str) -> str | None:
    lower = (transcript or "").strip().lower()
    if not lower:
        return None
    if any(p in lower for p in ("open complaint form", "new complaint", "register complaint", "புகார் படிவம்", "புதிய புகார்")):
        return "open_complaint_form"
    if any(p in lower for p in ("open dashboard", "go to dashboard", "my dashboard", "டாஷ்போர்டு", "முகப்புப் பலகை")):
        return "open_dashboard"
    if any(p in lower for p in ("track complaint", "complaint status", "புகார் கண்காணி", "நிலை பார்")):
        return "track_complaint"
    if any(p in lower for p in ("go back", "previous step", "back", "பின் செல்ல")):
        return "go_back"
    if any(p in lower for p in ("read complaint summary", "read summary", "சுருக்கத்தை வாசி", "சுருக்கம்")):
        return "read_summary"
    if any(p in lower for p in ("change language", "switch language", "switch to tamil", "switch to english", "மொழி மாற்று")):
        return "change_language"
    if any(p in lower for p in ("forgot password", "reset password", "கடவுச்சொல் மறந்து", "கடவுச்சொல் மீட்டமை")):
        return "open_forgot_password"
    if any(p in lower for p in ("create account", "open register", "sign up", "பதிவு செய்", "கணக்கு தொடங்கு")):
        return "open_register"
    if any(p in lower for p in ("open login", "sign in", "login page", "உள்நுழை")):
        return "open_login"
    return None


def parse_voice_answer(question_key: str, transcript: str, preferred_locale: str = "ta-IN") -> dict:
    raw = " ".join((transcript or "").strip().split())
    lang_info = detect_spoken_language(raw, preferred_locale)
    nav_command = detect_voice_navigation_command(raw)
    lower = raw.lower()

    fields: dict = {}
    is_skip = lower in {"skip", "pass", "anonymous", "தவிர்", "வேண்டாம்"}

    if question_key == "reporter_name":
        if is_skip:
            fields = {"reporter_name": "", "is_anonymous": True}
        else:
            cleaned_name = re.sub(r"^(my name is|i am|நான்|என் பெயர்)\s+", "", raw, flags=re.IGNORECASE).strip(" .")
            fields = {"reporter_name": cleaned_name or raw, "is_anonymous": False}

    elif question_key == "district":
        matched_district = ""
        for alias, canonical in DISTRICT_ALIASES.items():
            if alias in lower or alias in raw:
                matched_district = canonical
                break
        fields = {"district": matched_district or raw}

    elif question_key == "route_number":
        m = ROUTE_CODE_RE.search(raw)
        fields = {"route_number": (m.group(1).upper() if m else raw[:32])}

    elif question_key == "boarding_stop":
        cleaned_stop = re.sub(
            r"^(at |near |bus stop is |stop is |பேருந்து நிறுத்தம் )\s*", "", raw, flags=re.IGNORECASE
        ).strip(" .")
        fields = {"boarding_stop": cleaned_stop or raw}

    elif question_key == "incident_datetime":
        now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        date_val = now.strftime("%Y-%m-%d")
        iso_match = ISO_DATE_RE.search(raw)
        if iso_match:
            date_val = iso_match.group(1)
        elif any(w in lower or w in raw for w in ("yesterday", "நேற்று", "nethu")):
            date_val = (now - timedelta(days=1)).strftime("%Y-%m-%d")

        time_val = "09:00"
        t_match = TIME_RE.search(raw)
        if t_match:
            hr = int(t_match.group(1))
            mn = int(t_match.group(2) or "0")
            ampm = (t_match.group(3) or "").lower().replace(".", "")
            if ampm == "pm" and hr < 12:
                hr += 12
            elif ampm == "am" and hr == 12:
                hr = 0
            elif not ampm and any(w in lower or w in raw for w in ("evening", "night", "மாலை", "இரவு", "maalai")) and hr < 12:
                hr += 12
            if 0 <= hr <= 23 and 0 <= mn <= 59:
                time_val = f"{hr:02d}:{mn:02d}"
        fields = {"incident_date": date_val, "incident_time_only": time_val}

    elif question_key == "description":
        fields = {"description": raw}

    elif question_key == "wants_evidence":
        wants = any(w in lower or w in raw for w in ("yes", "yeah", "attach", "photo", "audio", "video", "ஆம்", "ஆமாம்"))
        fields = {"wants_evidence": wants}

    return {
        "question_key": question_key,
        "cleaned_text": raw,
        "skipped": is_skip,
        "extracted_fields": fields,
        "detected_language": lang_info,
        "navigation_command": nav_command,
    }
