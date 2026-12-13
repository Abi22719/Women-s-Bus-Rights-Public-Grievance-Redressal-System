"""Voice accessibility & bilingual voice complaint API blueprint."""

from flask import Blueprint, current_app, request
from app.common.responses import success_response
from app.errors import ValidationError
from app.voice.assistant import (
    VOICE_QUESTIONS,
    WELCOME_MESSAGES,
    detect_spoken_language,
    parse_voice_answer,
)
from app.voice.providers import SarvamSpeechProvider, get_stt_provider
from app.voice.service import process_voice_transcription

voice_bp = Blueprint("voice", __name__, url_prefix="/api/v1/voice")


@voice_bp.get("/config")
def get_voice_config():
    provider = get_stt_provider(current_app.config)
    return success_response(
        data={
            "default_language": current_app.config["VOICE_DEFAULT_LANG"],
            "supported_locales": [
                {"code": "ta-IN", "label": "தமிழ் (Tamil - India)"},
                {"code": "en-IN", "label": "English (India)"},
            ],
            "welcome_messages": WELCOME_MESSAGES,
            "provider": provider.get_capabilities(),
            "features": {
                "speech_to_text": True,
                "text_to_speech_readout": True,
                "accessible_voice_prompts": True,
                "voice_navigation": True,
                "experimental_tanglish_mixed": True,
            },
            "limitations_notice": (
                "Speech recognition accuracy depends on device microphone hardware, background bus/street noise, "
                "regional accents, and browser support. Mixed Tamil-English (Tanglish) recognition is experimental; "
                "please review and edit transcripts before submitting."
            ),
            "privacy_notice": (
                "Microphone access is requested only after you click a voice button. Raw audio is never stored on "
                "the server unless you explicitly attach an audio clip as complaint evidence."
            ),
        },
        message="Voice accessibility configuration loaded.",
    )


@voice_bp.get("/questions")
def get_voice_questions():
    return success_response(
        data={
            "welcome_messages": WELCOME_MESSAGES,
            "questions": VOICE_QUESTIONS,
            "total_steps": len(VOICE_QUESTIONS),
        },
        message="Bilingual voice question library loaded.",
    )


@voice_bp.post("/transcript-preview")
def preview_voice_transcript():
    body = request.get_json(silent=True) or {}
    transcript = (body.get("transcript") or "").strip()
    language_code = (body.get("language_code") or current_app.config["VOICE_DEFAULT_LANG"]).strip()
    translate_to_english = bool(body.get("translate_to_english")) or (
        (body.get("target_language_code") or "").strip() == "en-IN"
    )
    generate_tts = bool(body.get("generate_tts"))

    if not transcript:
        raise ValidationError("Transcript text is required.", details={"field": "transcript"})

    normalized_text = " ".join(transcript.split())
    lang_info = detect_spoken_language(normalized_text, language_code)

    translated_transcript = None
    translation_applied = False
    translation_fallback = False
    translation_provider = None
    translation_message = None

    provider = None
    if translate_to_english or generate_tts:
        provider = get_stt_provider(current_app.config)
        if not isinstance(provider, SarvamSpeechProvider):
            provider = SarvamSpeechProvider(
                api_key=current_app.config.get("SARVAM_API_KEY", ""),
                translate_model=current_app.config.get("SARVAM_TRANSLATE_MODEL", "mayura:v1"),
                tts_model=current_app.config.get("SARVAM_TTS_MODEL", "bulbul:v3"),
                tts_speaker_ta=current_app.config.get("SARVAM_TTS_SPEAKER_TA", "kavitha"),
                tts_speaker_en=current_app.config.get("SARVAM_TTS_SPEAKER_EN", "simran"),
                timeout_sec=current_app.config.get("SARVAM_TIMEOUT_SEC", 25),
            )

    if translate_to_english:
        src_locale = lang_info.get("locale") or language_code
        tr = provider.translate_text(normalized_text, source_language_code=src_locale, target_language_code="en-IN")
        translated_transcript = tr.get("translated_transcript")
        translation_applied = bool(tr.get("translated"))
        translation_fallback = bool(tr.get("fallback_required"))
        translation_provider = tr.get("provider")
        translation_message = tr.get("message")

    tts_result = None
    if generate_tts:
        tts_result = provider.synthesize_speech(normalized_text, language_code=language_code)

    return success_response(
        data={
            "language_code": language_code,
            "detected_language": lang_info,
            "normalized_text": normalized_text,
            "original_transcript": normalized_text,
            "translated_transcript": translated_transcript,
            "translation_applied": translation_applied,
            "translation_fallback": translation_fallback,
            "translation_provider": translation_provider,
            "translation_message": translation_message,
            "tts": tts_result,
            "character_count": len(transcript),
        },
        message="Voice transcript normalized.",
    )


@voice_bp.post("/parse-response")
def parse_voice_question_response():
    body = request.get_json(silent=True) or {}
    question_key = (body.get("question_key") or "description").strip()
    transcript = (body.get("transcript") or "").strip()
    preferred_locale = (body.get("language_code") or current_app.config["VOICE_DEFAULT_LANG"]).strip()

    if not transcript:
        raise ValidationError("Spoken transcript is required.", details={"field": "transcript"})

    parsed = parse_voice_answer(question_key, transcript, preferred_locale)
    return success_response(data=parsed, message="Voice response parsed.")


@voice_bp.post("/transcribe")
def transcribe_voice_fallback():
    """Stateless pluggable speech-to-text endpoint (Sarvam Saaras v4 + fallback; never saves raw audio)."""
    audio_file = request.files.get("audio")
    language_code = (request.form.get("language_code") or current_app.config["VOICE_DEFAULT_LANG"]).strip()
    consent = str(request.form.get("consent") or "").lower() in {"1", "true", "yes"}
    translate_to_english = str(request.form.get("translate_to_english") or "").lower() in {"1", "true", "yes"}

    result = process_voice_transcription(
        current_app.config,
        audio_file=audio_file,
        language_code=language_code,
        consent=consent,
        translate_to_english=translate_to_english,
    )
    return success_response(data=result, message="Speech recognition provider processed request.")
