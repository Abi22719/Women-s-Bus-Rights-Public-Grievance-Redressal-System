"""Pluggable Speech-to-Text, Translation, and TTS provider abstraction layer (Sarvam AI + Web Speech fallback)."""

from abc import ABC, abstractmethod
import io
import json
import logging
from pathlib import Path
import struct
from urllib import error as urlerror
from urllib import request as urlrequest
import wave

logger = logging.getLogger(__name__)

ALLOWED_AUDIO_EXTENSIONS = {
    ".webm": ("webm", "audio/webm"),
    ".wav": ("wav", "audio/wav"),
    ".mp3": ("mp3", "audio/mpeg"),
    ".ogg": ("ogg", "audio/ogg"),
    ".opus": ("opus", "audio/opus"),
    ".m4a": ("x-m4a", "audio/mp4"),
    ".mp4": ("mp4", "audio/mp4"),
    ".aac": ("aac", "audio/aac"),
    ".flac": ("flac", "audio/flac"),
}


def validate_voice_audio_file(filename: str, content_type: str | None = None) -> tuple[str, str, str]:
    """Validate uploaded audio extension and return (safe_filename, sarvam_codec, mime_type)."""
    raw_name = Path(filename or "").name
    ext = Path(raw_name).suffix.lower()
    if ext in ALLOWED_AUDIO_EXTENSIONS:
        codec, mime = ALLOWED_AUDIO_EXTENSIONS[ext]
        return raw_name, codec, mime

    ct = (content_type or "").split(";")[0].strip().lower()
    mime_map = {
        "audio/webm": ("webm", "audio/webm"),
        "audio/wav": ("wav", "audio/wav"),
        "audio/x-wav": ("wav", "audio/wav"),
        "audio/wave": ("wav", "audio/wav"),
        "audio/mpeg": ("mp3", "audio/mpeg"),
        "audio/mp3": ("mp3", "audio/mpeg"),
        "audio/ogg": ("ogg", "audio/ogg"),
        "audio/opus": ("opus", "audio/opus"),
        "audio/mp4": ("mp4", "audio/mp4"),
        "audio/x-m4a": ("x-m4a", "audio/mp4"),
        "audio/aac": ("aac", "audio/aac"),
        "audio/flac": ("flac", "audio/flac"),
    }
    if not ext and ct in mime_map:
        codec, mime = mime_map[ct]
        return raw_name or f"voice.{codec}", codec, mime

    raise ValueError("Unsupported audio format. Allowed formats: WebM, WAV, MP3, OGG, OPUS, M4A, AAC, FLAC.")


class SpeechToTextProvider(ABC):
    """Base adapter interface so speech recognition backends can be swapped cleanly."""

    name = "base"

    @abstractmethod
    def get_capabilities(self) -> dict:
        raise NotImplementedError

    @abstractmethod
    def transcribe_audio(self, audio_bytes: bytes, filename: str, language_code: str = "ta-IN") -> dict:
        raise NotImplementedError


class WebSpeechBrowserProvider(SpeechToTextProvider):
    """Default provider delegating live streaming speech recognition to browser Web Speech API."""

    name = "webspeech_with_fallback"

    def get_capabilities(self) -> dict:
        return {
            "provider": self.name,
            "server_stt_configured": False,
            "supports_streaming": True,
            "supported_locales": ["ta-IN", "en-IN"],
            "tanglish_experimental": True,
        }

    def transcribe_audio(self, audio_bytes: bytes, filename: str, language_code: str = "ta-IN") -> dict:
        return {
            "transcribed": False,
            "provider": self.name,
            "language_code": language_code,
            "text": "",
            "fallback_required": True,
            "message": (
                "Server-side Whisper STT endpoint is not configured. "
                "Use browser speech recognition or type/edit your transcript directly."
            ),
        }


class WhisperHTTPProvider(SpeechToTextProvider):
    """Optional external multilingual Whisper/FastAPI inference adapter (stateless, zero audio retention)."""

    name = "whisper_http"

    def __init__(self, endpoint_url: str, timeout_sec: int = 20):
        self.endpoint_url = (endpoint_url or "").strip()
        self.timeout_sec = timeout_sec

    def get_capabilities(self) -> dict:
        return {
            "provider": self.name,
            "server_stt_configured": bool(self.endpoint_url),
            "supports_streaming": False,
            "supported_locales": ["ta-IN", "en-IN", "ta-EN-mixed"],
            "tanglish_experimental": True,
        }

    def transcribe_audio(self, audio_bytes: bytes, filename: str, language_code: str = "ta-IN") -> dict:
        if not self.endpoint_url:
            return WebSpeechBrowserProvider().transcribe_audio(audio_bytes, filename, language_code)

        boundary = "----WBRVoiceBoundary7MA4YWxkTrZu0gW"
        safe_name = (filename or "voice.webm").replace('"', "")
        body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="language"\r\n\r\n{language_code}\r\n'
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="audio"; filename="{safe_name}"\r\n'
            f"Content-Type: application/octet-stream\r\n\r\n"
        ).encode("utf-8") + audio_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")

        req = urlrequest.Request(
            self.endpoint_url,
            data=body,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )
        try:
            with urlrequest.urlopen(req, timeout=self.timeout_sec) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                return {
                    "transcribed": True,
                    "provider": self.name,
                    "language_code": payload.get("language", language_code),
                    "text": (payload.get("text") or "").strip(),
                    "fallback_required": False,
                }
        except (urlerror.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            return {
                "transcribed": False,
                "provider": self.name,
                "language_code": language_code,
                "text": "",
                "fallback_required": True,
                "message": f"External speech-to-text service unreachable: {type(exc).__name__}",
            }


class SarvamSpeechProvider(SpeechToTextProvider):
    """Official Sarvam AI Saaras v4 STT, official text translation, and Bulbul TTS adapter."""

    name = "sarvam"

    def __init__(
        self,
        api_key: str = "",
        stt_model: str = "saaras:v4",
        stt_mode: str = "transcribe",
        translate_model: str = "mayura:v1",
        tts_model: str = "bulbul:v3",
        tts_speaker_ta: str = "kavitha",
        tts_speaker_en: str = "simran",
        timeout_sec: int = 25,
    ):
        self.api_key = (api_key or "").strip()
        self.stt_model = (stt_model or "saaras:v4").strip()
        self.stt_mode = (stt_mode or "transcribe").strip()
        self.translate_model = (translate_model or "mayura:v1").strip()
        self.tts_model = (tts_model or "bulbul:v3").strip()
        self.tts_speaker_ta = (tts_speaker_ta or "kavitha").strip()
        self.tts_speaker_en = (tts_speaker_en or "simran").strip()
        self.timeout_sec = max(5, int(timeout_sec or 25))

    def is_configured(self) -> bool:
        return bool(self.api_key)

    def _build_client(self):
        from sarvamai import SarvamAI

        return SarvamAI(api_subscription_key=self.api_key, timeout=float(self.timeout_sec))

    @staticmethod
    def _normalize_locale(language_code: str) -> str:
        loc = (language_code or "").strip()
        if loc in {"ta-IN", "en-IN"}:
            return loc
        if loc.lower().startswith("ta"):
            return "ta-IN"
        if loc.lower().startswith("en"):
            return "en-IN"
        return "unknown"

    def get_capabilities(self) -> dict:
        return {
            "provider": self.name,
            "server_stt_configured": self.is_configured(),
            "sarvam_configured": self.is_configured(),
            "stt_model": self.stt_model,
            "stt_mode": self.stt_mode,
            "translate_model": self.translate_model,
            "tts_model": self.tts_model,
            "supports_streaming": False,
            "supports_browser_fallback": True,
            "translation_supported": True,
            "server_tts_configured": self.is_configured(),
            "supported_locales": ["ta-IN", "en-IN"],
            "tanglish_experimental": True,
        }

    def translate_text(
        self,
        text: str,
        source_language_code: str = "ta-IN",
        target_language_code: str = "en-IN",
    ) -> dict:
        cleaned = " ".join((text or "").strip().split())
        if not cleaned:
            return {
                "translated": False,
                "provider": self.name,
                "model": self.translate_model,
                "source_language_code": source_language_code,
                "target_language_code": target_language_code,
                "original_transcript": "",
                "translated_transcript": None,
                "fallback_required": False,
            }

        src = self._normalize_locale(source_language_code)
        if src == "unknown":
            src = "auto"
        dst = target_language_code if target_language_code in {"en-IN", "ta-IN"} else "en-IN"

        if src == dst:
            return {
                "translated": False,
                "provider": self.name,
                "model": self.translate_model,
                "source_language_code": src,
                "target_language_code": dst,
                "original_transcript": cleaned,
                "translated_transcript": cleaned,
                "fallback_required": False,
            }

        if not self.is_configured():
            return {
                "translated": False,
                "provider": self.name,
                "model": self.translate_model,
                "source_language_code": src,
                "target_language_code": dst,
                "original_transcript": cleaned,
                "translated_transcript": None,
                "fallback_required": True,
                "message": "Sarvam AI API key is not configured; original transcript preserved without translation.",
            }

        try:
            client = self._build_client()
            response = client.text.translate(
                input=cleaned,
                source_language_code=src,
                target_language_code=dst,
                model=self.translate_model,
            )
            translated_text = (getattr(response, "translated_text", None) or "").strip()
            return {
                "translated": bool(translated_text),
                "provider": self.name,
                "model": self.translate_model,
                "source_language_code": getattr(response, "source_language_code", None) or src,
                "target_language_code": dst,
                "request_id": getattr(response, "request_id", None),
                "original_transcript": cleaned,
                "translated_transcript": translated_text or None,
                "fallback_required": not bool(translated_text),
            }
        except Exception as exc:
            logger.warning("Sarvam translation failed cleanly (%s); preserving original transcript.", type(exc).__name__)
            return {
                "translated": False,
                "provider": self.name,
                "model": self.translate_model,
                "source_language_code": src,
                "target_language_code": dst,
                "original_transcript": cleaned,
                "translated_transcript": None,
                "fallback_required": True,
                "error_code": type(exc).__name__,
                "message": f"Sarvam translation unavailable ({type(exc).__name__}); original transcript preserved.",
            }

    def synthesize_speech(self, text: str, language_code: str = "ta-IN") -> dict:
        cleaned = " ".join((text or "").strip().split())[:1500]
        locale = "ta-IN" if (language_code or "").startswith("ta") else "en-IN"
        speaker = self.tts_speaker_ta if locale == "ta-IN" else self.tts_speaker_en

        if not cleaned:
            return {
                "synthesized": False,
                "provider": self.name,
                "model": self.tts_model,
                "language_code": locale,
                "audio_base64": None,
                "fallback_required": True,
            }

        if not self.is_configured():
            return {
                "synthesized": False,
                "provider": self.name,
                "model": self.tts_model,
                "language_code": locale,
                "audio_base64": None,
                "fallback_required": True,
                "message": "Sarvam AI API key is not configured; using browser speech synthesis fallback.",
            }

        try:
            client = self._build_client()
            response = client.text_to_speech.convert(
                text=cleaned,
                language_code=locale,
                model=self.tts_model,
                speaker=speaker,
                output_audio_codec="mp3",
            )
            audios = getattr(response, "audios", None) or []
            audio_b64 = audios[0] if audios else None
            return {
                "synthesized": bool(audio_b64),
                "provider": self.name,
                "model": self.tts_model,
                "speaker": speaker,
                "language_code": locale,
                "mime_type": "audio/mpeg",
                "audio_base64": audio_b64,
                "request_id": getattr(response, "request_id", None),
                "fallback_required": not bool(audio_b64),
            }
        except Exception as exc:
            logger.warning("Sarvam TTS failed cleanly (%s); triggering browser speech fallback.", type(exc).__name__)
            return {
                "synthesized": False,
                "provider": self.name,
                "model": self.tts_model,
                "language_code": locale,
                "audio_base64": None,
                "fallback_required": True,
                "error_code": type(exc).__name__,
                "message": f"Sarvam TTS unavailable ({type(exc).__name__}); using browser speech synthesis fallback.",
            }

    def transcribe_audio(
        self,
        audio_bytes: bytes,
        filename: str,
        language_code: str = "ta-IN",
        content_type: str | None = None,
    ) -> dict:
        resolved_locale = self._normalize_locale(language_code)
        if not self.is_configured():
            return {
                "transcribed": False,
                "provider": self.name,
                "model": self.stt_model,
                "mode": self.stt_mode,
                "language_code": resolved_locale if resolved_locale != "unknown" else "ta-IN",
                "text": "",
                "original_transcript": "",
                "translated_transcript": None,
                "translation_applied": False,
                "fallback_required": True,
                "error_code": "auth_failed",
                "error_category": "auth_failed",
                "message": (
                    "Sarvam AI API key is missing or unconfigured on the server. "
                    "Please configure SARVAM_API_KEY in backend/.env."
                ),
            }

        safe_name, codec, mime_type = validate_voice_audio_file(filename, content_type)
        if not audio_bytes:
            return {
                "transcribed": False,
                "provider": self.name,
                "model": self.stt_model,
                "mode": self.stt_mode,
                "language_code": resolved_locale if resolved_locale != "unknown" else "ta-IN",
                "text": "",
                "original_transcript": "",
                "translated_transcript": None,
                "translation_applied": False,
                "fallback_required": True,
                "error_code": "empty_audio",
                "error_category": "empty_audio",
                "message": "Recorded audio clip is empty. Please speak into your microphone and try again.",
            }

        # Check WAV digital silence only when peak sample amplitude is literal zero (hardware mute)
        wav_peak = None
        wav_duration_sec = None
        if codec == "wav" and len(audio_bytes) > 44:
            try:
                with wave.open(io.BytesIO(audio_bytes), "rb") as wav_in:
                    n_frames = wav_in.getnframes()
                    sampwidth = wav_in.getsampwidth()
                    framerate = wav_in.getframerate() or 16000
                    wav_duration_sec = round(n_frames / float(framerate), 2)
                    raw_frames = wav_in.readframes(min(n_frames, 48000 * 30))
                if sampwidth == 2 and len(raw_frames) >= 2:
                    sample_count = len(raw_frames) // 2
                    samples = struct.unpack(f"<{sample_count}h", raw_frames[: sample_count * 2])
                    if samples:
                        wav_peak = max(abs(s) for s in samples)
                    if samples and wav_peak == 0:
                        logger.info(
                            "[VoiceSTT] Rejected zero-amplitude WAV (%s bytes, %ss)",
                            len(audio_bytes),
                            wav_duration_sec,
                        )
                        return {
                            "transcribed": False,
                            "provider": self.name,
                            "model": self.stt_model,
                            "mode": self.stt_mode,
                            "language_code": resolved_locale if resolved_locale != "unknown" else "ta-IN",
                            "text": "",
                            "original_transcript": "",
                            "translated_transcript": None,
                            "translation_applied": False,
                            "fallback_required": True,
                            "error_code": "no_speech",
                            "error_category": "no_speech",
                            "message": "No microphone audio signal detected (all silent samples). Check mic mute settings and try again.",
                        }
            except Exception:
                # Proceed to Sarvam if client uploaded a mock or non-standard WAV header
                pass

        logger.info(
            "[VoiceSTT] Uploading clip to Sarvam: file=%s codec=%s mime=%s bytes=%s lang=%s wav_dur=%s wav_peak=%s",
            safe_name,
            codec,
            mime_type,
            len(audio_bytes),
            resolved_locale,
            wav_duration_sec,
            wav_peak,
        )

        try:
            client = self._build_client()
            response = client.speech_to_text.transcribe(
                file=(safe_name, io.BytesIO(audio_bytes), mime_type),
                model=self.stt_model,
                mode=self.stt_mode,
                language_code=resolved_locale,
                input_audio_codec=codec,
            )
            transcript_text = (getattr(response, "transcript", None) or "").strip()
            detected_lang = getattr(response, "language_code", None) or (
                resolved_locale if resolved_locale != "unknown" else "ta-IN"
            )
            logger.info(
                "[VoiceSTT] Sarvam response: req_id=%s detected_lang=%s prob=%s transcript_len=%s",
                getattr(response, "request_id", None),
                detected_lang,
                getattr(response, "language_probability", None),
                len(transcript_text),
            )
            return {
                "transcribed": bool(transcript_text),
                "provider": self.name,
                "model": self.stt_model,
                "mode": self.stt_mode,
                "language_code": detected_lang,
                "language_probability": getattr(response, "language_probability", None),
                "request_id": getattr(response, "request_id", None),
                "text": transcript_text,
                "original_transcript": transcript_text,
                "translated_transcript": None,
                "translation_applied": False,
                "fallback_required": not bool(transcript_text),
                **({} if transcript_text else {"error_code": "no_speech", "error_category": "no_speech"}),
                "message": (
                    "Transcribed successfully via Sarvam Saaras v4."
                    if transcript_text
                    else "Empty transcription response: Sarvam AI returned no spoken text for this audio clip."
                ),
            }
        except Exception as exc:
            exc_name = type(exc).__name__
            status_code = getattr(exc, "status_code", None)
            exc_text = f"{exc_name} {str(exc or '')}".lower()

            if status_code in (401, 403) or any(
                tok in exc_text
                for tok in ("unauthorized", "forbidden", "authentication", "invalid api", "api key", "invalid_api_key")
            ):
                err_cat = "auth_failed"
                err_msg = "Sarvam API authentication failed. Please verify the backend SARVAM_API_KEY."
            elif status_code == 429 or any(
                tok in exc_text for tok in ("rate limit", "ratelimit", "too many requests", "quota")
            ):
                err_cat = "rate_limited"
                err_msg = "Sarvam AI API rate limit reached. Please wait a moment and click Repeat."
            elif status_code in (400, 415) and any(
                tok in exc_text for tok in ("format", "codec", "unsupported media", "audio")
            ):
                err_cat = "unsupported_format"
                err_msg = "Unsupported audio format sent to Sarvam AI. Please try again or type manually."
            elif any(tok in exc_name.lower() for tok in ("timeout", "connect", "network", "dns", "ssl", "http")) or any(
                tok in exc_text for tok in ("connection error", "timed out", "getaddrinfo", "name resolution")
            ):
                err_cat = "network_error"
                err_msg = f"Network connection failure contacting Sarvam AI ({exc_name}). Check your internet and try again."
            else:
                err_cat = "transcription_error"
                err_msg = f"Transcription failure ({exc_name}). Please click Repeat or type manually."

            logger.warning("Sarvam STT failed cleanly (%s / %s).", exc_name, err_cat)
            return {
                "transcribed": False,
                "provider": self.name,
                "model": self.stt_model,
                "mode": self.stt_mode,
                "language_code": resolved_locale if resolved_locale != "unknown" else "ta-IN",
                "text": "",
                "original_transcript": "",
                "translated_transcript": None,
                "translation_applied": False,
                "fallback_required": True,
                "error_code": exc_name,
                "error_category": err_cat,
                "message": err_msg,
            }


def get_stt_provider(app_config) -> SpeechToTextProvider:
    mode = (app_config.get("VOICE_STT_PROVIDER") or "sarvam").strip().lower()
    whisper_url = (app_config.get("VOICE_WHISPER_URL") or "").strip()
    if mode in {"whisper", "whisper_http"} or (whisper_url and mode != "sarvam"):
        return WhisperHTTPProvider(whisper_url)
    if mode == "webspeech_with_fallback":
        return WebSpeechBrowserProvider()
    return SarvamSpeechProvider(
        api_key=app_config.get("SARVAM_API_KEY", ""),
        stt_model=app_config.get("SARVAM_STT_MODEL", "saaras:v4"),
        stt_mode=app_config.get("SARVAM_STT_MODE", "transcribe"),
        translate_model=app_config.get("SARVAM_TRANSLATE_MODEL", "mayura:v1"),
        tts_model=app_config.get("SARVAM_TTS_MODEL", "bulbul:v3"),
        tts_speaker_ta=app_config.get("SARVAM_TTS_SPEAKER_TA", "kavitha"),
        tts_speaker_en=app_config.get("SARVAM_TTS_SPEAKER_EN", "simran"),
        timeout_sec=app_config.get("SARVAM_TIMEOUT_SEC", 25),
    )
