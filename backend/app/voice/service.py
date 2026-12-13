"""Voice transcription service layer orchestrating Sarvam Saaras v4 STT and safe fallbacks."""

from __future__ import annotations

from app.errors import ValidationError
from app.voice.providers import SarvamSpeechProvider, get_stt_provider, validate_voice_audio_file

MAX_VOICE_AUDIO_BYTES = 5 * 1024 * 1024

_LOCALE_ALIASES = {
    "ta-in": "ta-IN",
    "ta": "ta-IN",
    "en-in": "en-IN",
    "en": "en-IN",
    "auto": "unknown",
    "unknown": "unknown",
}


def validate_stt_language_code(language_code: str | None, default_lang: str = "ta-IN") -> str:
    """Validate and canonicalize supported STT locales (Tamil ta-IN, English en-IN, or unknown)."""
    raw = (language_code or default_lang or "ta-IN").strip()
    canonical = _LOCALE_ALIASES.get(raw.lower())
    if not canonical:
        raise ValidationError(
            "Unsupported voice language code. Supported locales are Tamil (ta-IN) and English (en-IN).",
            details={"field": "language_code", "supported_locales": ["ta-IN", "en-IN"]},
        )
    return canonical


def process_voice_transcription(
    app_config,
    audio_file,
    language_code: str | None = None,
    consent: bool = False,
    translate_to_english: bool = False,
) -> dict:
    """Validate consent and audio clip, transcribe statelessly via Sarvam Saaras v4 or fallback provider."""
    if not consent:
        raise ValidationError(
            "Explicit user consent is required before sending audio for speech transcription.",
            details={"field": "consent"},
        )
    if not audio_file or not getattr(audio_file, "filename", None):
        raise ValidationError("Audio clip is required.", details={"field": "audio"})

    normalized_locale = validate_stt_language_code(
        language_code,
        app_config.get("VOICE_DEFAULT_LANG", "ta-IN"),
    )

    try:
        safe_filename, _codec, mime_type = validate_voice_audio_file(
            audio_file.filename,
            getattr(audio_file, "mimetype", None),
        )
    except ValueError as exc:
        raise ValidationError(str(exc), details={"field": "audio", "error_category": "unsupported_format"}) from exc

    raw_bytes = audio_file.read(MAX_VOICE_AUDIO_BYTES + 1)
    if not raw_bytes:
        raise ValidationError(
            "Audio clip is empty.",
            details={"field": "audio", "error_category": "empty_audio"},
        )
    if len(raw_bytes) > MAX_VOICE_AUDIO_BYTES:
        raise ValidationError(
            "Audio clip exceeds the 5 MB voice-transcription limit.",
            details={"field": "audio"},
        )

    provider = get_stt_provider(app_config)
    if isinstance(provider, SarvamSpeechProvider):
        result = provider.transcribe_audio(
            raw_bytes,
            safe_filename,
            normalized_locale,
            content_type=mime_type,
        )
        if translate_to_english and result.get("transcribed") and result.get("original_transcript"):
            src_lang = result.get("language_code") or normalized_locale
            tr = provider.translate_text(
                result["original_transcript"],
                source_language_code=src_lang,
                target_language_code="en-IN",
            )
            result["translated_transcript"] = tr.get("translated_transcript")
            result["translation_applied"] = bool(tr.get("translated"))
            result["translation_model"] = tr.get("model")
            result["translation_fallback"] = bool(tr.get("fallback_required"))
        return result

    return provider.transcribe_audio(raw_bytes, safe_filename, normalized_locale)
