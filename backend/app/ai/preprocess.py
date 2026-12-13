"""Data cleaning, PII scrubbing, bilingual keyword extraction, and summarization."""

from __future__ import annotations

import re
import unicodedata

CANONICAL_CATEGORIES = (
    "bus_passed_without_stopping",
    "driver_failed_to_stop",
    "refused_travel",
    "bus_stop_negligence",
    "other_bus_issue",
)

CATEGORY_LABELS = {
    "bus_passed_without_stopping": "Bus passed without stopping",
    "driver_failed_to_stop": "Failure to stop at designated bus stop",
    "refused_travel": "Eligible woman passenger refused travel",
    "bus_stop_negligence": "Bus-stop negligence",
    "other_bus_issue": "Other bus-service-related issue",
}

LEGACY_TO_CANONICAL = {
    "bus_skip": "bus_passed_without_stopping",
    "free_bus_refusal": "refused_travel",
    "safety_lighting": "bus_stop_negligence",
    "harassment": "other_bus_issue",
    "seat_denial": "other_bus_issue",
    "conductor_misconduct": "other_bus_issue",
}

DOMAIN_KEYWORDS = {
    "bus_passed_without_stopping": [
        "passed without stopping", "skipped", "drove past", "zoomed past", "ignored hand",
        "did not stop", "didn't stop", "bypassed", "sped away",
        "நிற்காமல்", "கடந்து", "விட்டுச் சென்றது", "தாண்டிச் சென்றது", "ஏற்றாமல்",
    ],
    "driver_failed_to_stop": [
        "designated bus stop", "designated stop", "100 meters", "far away", "middle road",
        "halted", "overshot", "bell", "boarding bay", "bus bay", "authorized stop",
        "குறிப்பிட்ட பேருந்து நிறுத்த", "குறிப்பிட்ட நிறுத்த", "தள்ளி நிறுத்தினார்", "நடுரோட்டில்",
        "அங்கீகரிக்கப்பட்ட நிறுத்த", "நிறுத்தவில்லை", "ஓட்டுநர்",
    ],
    "refused_travel": [
        "refused travel", "denied boarding", "zero ticket", "zero-ticket", "free bus",
        "vidiyal", "pink bus", "free pass", "women ticket", "step off",
        "பயணம் மறுக்க", "பயணச் சீட்டு", "கட்டணமில்லா", "விடியல்", "இலவச", "பூஜ்யக் கட்டண",
        "ஏற விடாமல்", "ஏற்ற மறுத்து",
    ],
    "bus_stop_negligence": [
        "shelter", "roof", "streetlight", "streetlamp", "darkness", "bench", "signboard",
        "sewage", "waterlogged", "encroached", "garbage", "lighting", "bus stop",
        "கூரை", "தெருவிளக்கு", "இருட்டு", "கழிவுநீர்", "குப்பை", "ஆக்கிரமித்து", "இருக்கை",
        "நடைபாதை", "அடையாளப் பலகை",
    ],
    "other_bus_issue": [
        "rudely", "cancelled", "delayed", "overcrowding", "footboard", "reserved",
        "harassment", "ticket machine", "balance change", "timetable", "rashly",
        "மரியாதையின்றி", "ரத்து", "தாமதமாக", "சில்லறை", "படிக்கட்டு", "தொந்தரவு", "கூட்ட நெரிசல்",
    ],
}

URGENT_SAFETY_HINTS = {
    "harass", "assault", "unsafe", "dark", "darkness", "night", "threat", "rude", "speed",
    "door", "injur", "panic", "stalk",
    "துன்புறுத்தல்", "இருட்டு", "பாதுகாப்பற்ற", "அதிவேக", "மிரட்டல்", "தொந்தரவு",
}

_STOPWORDS_EN = {
    "the", "and", "for", "with", "that", "this", "from", "was", "were", "have", "had",
    "not", "but", "into", "onto", "near", "even", "when", "they", "their", "them",
    "there", "here", "very", "also", "bus", "stop", "route",
}
_STOPWORDS_TA = {"மற்றும்", "உள்ள", "ஆக", "ஒரு", "இது", "அது", "போல்", "என", "உம்"}

_PHONE_RE = re.compile(r"(?:\+?\d[\d\s\-]{7,}\d)")
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_TAMIL_RE = re.compile(r"[\u0B80-\u0BFF]")
_TOKEN_RE = re.compile(r"[\w\u0B80-\u0BFF]{3,}", re.UNICODE)


def strip_pii_for_ai(text: str) -> str:
    """Scrub accidental phone numbers and email addresses before inference or storage."""
    if not text:
        return ""
    scrubbed = _EMAIL_RE.sub("[email]", text)
    scrubbed = _PHONE_RE.sub("[phone]", scrubbed)
    return scrubbed


def detect_language(text: str) -> str:
    """Return 'ta' if Tamil Unicode script is present, otherwise 'en'."""
    if _TAMIL_RE.search(text or ""):
        return "ta"
    return "en"


def clean_text(text: str) -> str:
    """Normalize Tamil/English text, scrub PII, preserve Unicode Tamil marks, and collapse whitespace."""
    normalized = unicodedata.normalize("NFKC", strip_pii_for_ai(text or ""))
    cleaned_chars = []
    for ch in normalized:
        cat = unicodedata.category(ch)
        if ch.isspace():
            cleaned_chars.append(" ")
        elif "\u0B80" <= ch <= "\u0BFF" or ch.isalnum():
            cleaned_chars.append(ch.lower() if "A" <= ch <= "Z" else ch)
        elif cat.startswith("M"):
            # Preserve Tamil combining vowel signs and pulli marks
            cleaned_chars.append(ch)
        else:
            cleaned_chars.append(" ")
    return " ".join("".join(cleaned_chars).split())


def extract_keywords(text: str, category: str | None = None, top_k: int = 6) -> list[str]:
    """Extract salient bilingual domain phrases and content keywords from cleaned text."""
    raw = strip_pii_for_ai(text or "")
    lowered = raw.lower()
    keywords: list[str] = []

    if category and category in DOMAIN_KEYWORDS:
        for kw in DOMAIN_KEYWORDS[category]:
            if kw in lowered or kw in raw:
                if kw not in keywords:
                    keywords.append(kw)

    for cat_key, kw_list in DOMAIN_KEYWORDS.items():
        if cat_key == category:
            continue
        for kw in kw_list:
            if (kw in lowered or kw in raw) and kw not in keywords:
                keywords.append(kw)
                if len(keywords) >= top_k:
                    return keywords[:top_k]

    cleaned = clean_text(raw)
    for tok in _TOKEN_RE.findall(cleaned):
        if tok in _STOPWORDS_EN or tok in _STOPWORDS_TA or tok.isdigit():
            continue
        if tok not in keywords:
            keywords.append(tok)
        if len(keywords) >= top_k:
            break

    return keywords[:top_k]


def generate_short_summary(
    text: str,
    category: str,
    language: str,
    keywords: list[str] | None = None,
) -> str:
    """Create a concise, PII-scrubbed triage summary for reviewers and passengers."""
    scrubbed = " ".join(strip_pii_for_ai(text or "").split())
    snippet = scrubbed[:115].rstrip(" ,.;:")
    if len(scrubbed) > 115:
        snippet += "..."
    label = CATEGORY_LABELS.get(category, category)
    kw_part = f" [{', '.join((keywords or [])[:3])}]" if keywords else ""
    if language == "ta":
        return f"AI வகை பரிந்துரை: {label}{kw_part} — {snippet}"
    return f"AI triage summary ({label}){kw_part}: {snippet}"


def infer_priority(text: str, category: str) -> str:
    """Suggest operational triage priority using category and safety urgency cues."""
    lowered = (text or "").lower()
    urgent_hits = sum(1 for hint in URGENT_SAFETY_HINTS if hint in lowered or hint in (text or ""))
    if urgent_hits >= 2 or ("harass" in lowered) or ("அத்துமீறல்" in (text or "")) or ("துன்புறுத்தல்" in (text or "")):
        return "critical"
    if category in {"refused_travel", "bus_passed_without_stopping", "driver_failed_to_stop"} or urgent_hits == 1:
        return "high"
    if category == "bus_stop_negligence":
        return "medium"
    return "medium"
