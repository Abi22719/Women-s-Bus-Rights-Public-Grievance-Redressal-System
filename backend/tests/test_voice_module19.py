"""Module 19 tests for bilingual voice assistant API, question library, parsing, and pluggable STT."""

import io
from tests.test_app import client, store  # noqa: F401


TAMIL_WELCOME = (
    "வணக்கம்! பெண்கள் பேருந்து உரிமை இணையதளத்திற்கு உங்களை வரவேற்கிறோம். "
    "உங்கள் புகாரை குரல் மூலம் பதிவு செய்யலாம். தொடங்க மைக்ரோஃபோனை அழுத்தவும்."
)
ENGLISH_WELCOME = (
    "Welcome to Women's Bus Rights. You can register your complaint using your voice. "
    "Press the microphone button to get started."
)


def test_voice_config_and_question_library(client):  # noqa: F811
    cfg = client.get("/api/v1/voice/config")
    assert cfg.status_code == 200
    data = cfg.get_json()["data"]
    locales = [loc["code"] for loc in data["supported_locales"]]
    assert "ta-IN" in locales
    assert "en-IN" in locales
    assert data["welcome_messages"]["ta-IN"] == TAMIL_WELCOME
    assert data["welcome_messages"]["en-IN"] == ENGLISH_WELCOME
    assert "limitations_notice" in data and "experimental" in data["limitations_notice"].lower()
    assert "privacy_notice" in data

    q_res = client.get("/api/v1/voice/questions")
    assert q_res.status_code == 200
    q_data = q_res.get_json()["data"]
    assert q_data["total_steps"] == 7
    assert [q["key"] for q in q_data["questions"]] == [
        "reporter_name",
        "district",
        "route_number",
        "boarding_stop",
        "incident_datetime",
        "description",
        "wants_evidence",
    ]


def test_voice_parse_response_english_tamil_tanglish_and_navigation(client):  # noqa: F811
    # 1. Tamil district matching
    ta_dist = client.post(
        "/api/v1/voice/parse-response",
        json={"question_key": "district", "transcript": "சென்னை மாவட்டத்தில் நடந்தது", "language_code": "ta-IN"},
    )
    assert ta_dist.status_code == 200
    assert ta_dist.get_json()["data"]["extracted_fields"]["district"] == "Chennai"
    assert ta_dist.get_json()["data"]["detected_language"]["locale"] == "ta-IN"

    # 2. Route extraction
    route_res = client.post(
        "/api/v1/voice/parse-response",
        json={"question_key": "route_number", "transcript": "Route 21G bus", "language_code": "en-IN"},
    )
    assert route_res.get_json()["data"]["extracted_fields"]["route_number"] == "21G"

    # 3. Relative date + evening time extraction
    dt_res = client.post(
        "/api/v1/voice/parse-response",
        json={"question_key": "incident_datetime", "transcript": "yesterday evening 6:15", "language_code": "en-IN"},
    )
    assert dt_res.get_json()["data"]["extracted_fields"]["incident_time_only"] == "18:15"

    # 4. Experimental Tanglish detection
    tan_res = client.post(
        "/api/v1/voice/parse-response",
        json={"question_key": "description", "transcript": "21G bus stop la nirkala", "language_code": "en-IN"},
    )
    assert tan_res.get_json()["data"]["detected_language"]["experimental_tanglish"] is True

    # 5. Voice navigation command
    nav_res = client.post(
        "/api/v1/voice/parse-response",
        json={"question_key": "description", "transcript": "Open complaint form", "language_code": "en-IN"},
    )
    assert nav_res.get_json()["data"]["navigation_command"] == "open_complaint_form"


def test_voice_transcribe_consent_and_stateless_fallback(client):  # noqa: F811
    no_consent = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"RIFFdata"), "clip.wav"), "consent": "false"},
        content_type="multipart/form-data",
    )
    assert no_consent.status_code == 422

    ok_fallback = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"RIFFdata"), "clip.wav"), "language_code": "ta-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert ok_fallback.status_code == 200
    res_data = ok_fallback.get_json()["data"]
    assert res_data["fallback_required"] is True
    assert res_data["transcribed"] is False

    # Configured Whisper provider handles unreachable upstream cleanly without raising 500
    client.application.config["VOICE_STT_PROVIDER"] = "whisper_http"
    client.application.config["VOICE_WHISPER_URL"] = "http://127.0.0.1:59999/transcribe"
    whisper_err = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"RIFFdata"), "clip.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert whisper_err.status_code == 200
    assert whisper_err.get_json()["data"]["fallback_required"] is True
    assert whisper_err.get_json()["data"]["provider"] == "whisper_http"


def test_phase1_sarvam_config_loaded_and_secret_redacted(client):  # noqa: F811
    import sarvamai

    assert hasattr(sarvamai, "SarvamAI")
    client.application.config["SARVAM_API_KEY"] = "secret-sarvam-test-key"
    cfg_res = client.get("/api/v1/voice/config")
    assert cfg_res.status_code == 200
    raw_text = cfg_res.get_data(as_text=True)
    assert "secret-sarvam-test-key" not in raw_text
    assert client.application.config["SARVAM_STT_MODEL"] == "saaras:v4"
    assert client.application.config["SARVAM_STT_MODE"] == "transcribe"


def test_phase2_sarvam_saaras_v4_transcribe_tamil_english_validation_and_timeout(client, monkeypatch):  # noqa: F811
    captured_calls = []

    class FakeSTT:
        def transcribe(self, **kwargs):
            captured_calls.append(kwargs)
            lang = kwargs.get("language_code")
            if kwargs.get("filename_override") == "timeout":
                raise TimeoutError("Sarvam request timed out")
            transcript = (
                "21G பேருந்து கிண்டி நிறுத்தத்தில் நிற்காமல் சென்றது"
                if lang == "ta-IN"
                else "Bus 21G failed to stop at Guindy"
            )
            return type(
                "FakeResp",
                (),
                {"transcript": transcript, "language_code": lang, "language_probability": 0.98, "request_id": "req-1"},
            )()

    class FakeSarvamClient:
        def __init__(self):
            self.speech_to_text = FakeSTT()

    client.application.config["SARVAM_API_KEY"] = "test-sarvam-key"
    client.application.config["VOICE_STT_PROVIDER"] = "sarvam"
    monkeypatch.setattr("app.voice.providers.SarvamSpeechProvider._build_client", lambda self: FakeSarvamClient())

    # 1. Invalid audio extension blocked cleanly (422)
    bad_ext = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"MZexecutable"), "evil.exe"), "language_code": "ta-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert bad_ext.status_code == 422

    # 2. Tamil (ta-IN) preserves Tamil script using saaras:v4 + mode="transcribe"
    ta_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"webm-audio-bytes"), "ta_clip.webm"), "language_code": "ta-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert ta_res.status_code == 200
    ta_data = ta_res.get_json()["data"]
    assert ta_data["transcribed"] is True
    assert ta_data["provider"] == "sarvam"
    assert ta_data["model"] == "saaras:v4"
    assert ta_data["mode"] == "transcribe"
    assert ta_data["language_code"] == "ta-IN"
    assert "பேருந்து" in ta_data["original_transcript"]
    assert ta_data["text"] == ta_data["original_transcript"]
    assert captured_calls[-1]["model"] == "saaras:v4"
    assert captured_calls[-1]["mode"] == "transcribe"
    assert captured_calls[-1]["language_code"] == "ta-IN"

    # 3. English (en-IN) preserves English transcript
    en_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"RIFFwavbytes"), "en_clip.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert en_res.status_code == 200
    en_data = en_res.get_json()["data"]
    assert en_data["transcribed"] is True
    assert en_data["text"] == "Bus 21G failed to stop at Guindy"

    # 4. Upstream timeout triggers clean fallback without HTTP 500
    def timeout_transcribe(**_kwargs):
        raise TimeoutError("Read timed out")

    monkeypatch.setattr(
        "app.voice.providers.SarvamSpeechProvider._build_client",
        lambda self: type("TimeoutClient", (), {"speech_to_text": type("S", (), {"transcribe": staticmethod(timeout_transcribe)})()})(),
    )
    to_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"RIFFwavbytes"), "clip.wav"), "language_code": "ta-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert to_res.status_code == 200
    to_data = to_res.get_json()["data"]
    assert to_data["transcribed"] is False
    assert to_data["fallback_required"] is True
    assert to_data["error_code"] == "TimeoutError"


def test_phase3_tamil_to_english_translation_preserves_both_transcripts(client, monkeypatch):  # noqa: F811
    class FakeSTT:
        def transcribe(self, **_kwargs):
            return type(
                "FakeResp",
                (),
                {
                    "transcript": "கிண்டி நிறுத்தத்தில் 21G பேருந்து நிற்கவில்லை",
                    "language_code": "ta-IN",
                    "language_probability": 0.99,
                    "request_id": "stt-req-3",
                },
            )()

    class FakeText:
        def translate(self, **kwargs):
            assert kwargs["source_language_code"] == "ta-IN"
            assert kwargs["target_language_code"] == "en-IN"
            return type(
                "FakeTr",
                (),
                {
                    "translated_text": "Bus 21G did not stop at Guindy stop.",
                    "source_language_code": "ta-IN",
                    "request_id": "tr-req-3",
                },
            )()

    class FakeSarvamFull:
        def __init__(self):
            self.speech_to_text = FakeSTT()
            self.text = FakeText()

    client.application.config["SARVAM_API_KEY"] = "test-sarvam-key"
    client.application.config["VOICE_STT_PROVIDER"] = "sarvam"
    monkeypatch.setattr("app.voice.providers.SarvamSpeechProvider._build_client", lambda self: FakeSarvamFull())

    # 1. Audio transcribe + translate_to_english preserves both original_transcript and translated_transcript
    tr_audio = client.post(
        "/api/v1/voice/transcribe",
        data={
            "audio": (io.BytesIO(b"webmbytes"), "ta_clip.webm"),
            "language_code": "ta-IN",
            "consent": "true",
            "translate_to_english": "true",
        },
        content_type="multipart/form-data",
    )
    assert tr_audio.status_code == 200
    d1 = tr_audio.get_json()["data"]
    assert d1["original_transcript"] == "கிண்டி நிறுத்தத்தில் 21G பேருந்து நிற்கவில்லை"
    assert d1["translated_transcript"] == "Bus 21G did not stop at Guindy stop."
    assert d1["translation_applied"] is True

    # 2. Text preview translate_to_english preserves both transcripts separately
    tr_text = client.post(
        "/api/v1/voice/transcript-preview",
        json={
            "transcript": "கிண்டி நிறுத்தத்தில் 21G பேருந்து நிற்கவில்லை",
            "language_code": "ta-IN",
            "translate_to_english": True,
        },
    )
    assert tr_text.status_code == 200
    d2 = tr_text.get_json()["data"]
    assert d2["original_transcript"] == "கிண்டி நிறுத்தத்தில் 21G பேருந்து நிற்கவில்லை"
    assert d2["translated_transcript"] == "Bus 21G did not stop at Guindy stop."
    assert d2["translation_applied"] is True
    assert d2["translation_provider"] == "sarvam"


def test_phase5_sarvam_tts_synthesis_and_fallback(client, monkeypatch):  # noqa: F811
    class FakeTTS:
        def convert(self, **kwargs):
            assert kwargs["model"] == "bulbul:v3"
            assert kwargs["language_code"] == "ta-IN"
            assert kwargs["speaker"] == "kavitha"
            return type("FakeTTSResp", (), {"audios": ["UklGRg=="], "request_id": "tts-req-1"})()

    class FakeTTSClient:
        def __init__(self):
            self.text_to_speech = FakeTTS()

    client.application.config["SARVAM_API_KEY"] = "test-sarvam-key"
    client.application.config["VOICE_STT_PROVIDER"] = "sarvam"
    monkeypatch.setattr("app.voice.providers.SarvamSpeechProvider._build_client", lambda self: FakeTTSClient())

    tts_ok = client.post(
        "/api/v1/voice/transcript-preview",
        json={"transcript": "வணக்கம்", "language_code": "ta-IN", "generate_tts": True},
    )
    assert tts_ok.status_code == 200
    tts_data = tts_ok.get_json()["data"]["tts"]
    assert tts_data["synthesized"] is True
    assert tts_data["audio_base64"] == "UklGRg=="
    assert tts_data["fallback_required"] is False

    # Missing key triggers clean fallback_required=True without error
    client.application.config["SARVAM_API_KEY"] = ""
    tts_fb = client.post(
        "/api/v1/voice/transcript-preview",
        json={"transcript": "Hello", "language_code": "en-IN", "generate_tts": True},
    )
    assert tts_fb.status_code == 200
    assert tts_fb.get_json()["data"]["tts"]["synthesized"] is False
    assert tts_fb.get_json()["data"]["tts"]["fallback_required"] is True


def test_phase6_voice_transcripts_database_integration_preserves_original_and_translation(client, store):  # noqa: F811
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Voice Citizen",
            "phone": "9876598765",
            "password": "UserPass@123",
            "confirm_password": "UserPass@123",
            "preferred_language": "ta",
            "privacy_consent": True,
        },
    )
    assert reg.status_code == 201
    token = reg.get_json()["data"]["token"]
    headers = {"Authorization": f"Bearer {token}"}

    comp = client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "route_number": "21G",
            "boarding_stop": "Guindy",
            "category": "bus_passed_without_stopping",
            "description": "கிண்டி நிறுத்தத்தில் 21G பேருந்து நிற்கவில்லை",
            "incident_date": "2026-12-06",
            "incident_time_only": "09:15",
            "language_code": "ta",
            "voice_original_transcript": "கிண்டி நிறுத்தத்தில் 21G பேருந்து நிற்கவில்லை",
            "voice_translated_transcript": "Bus 21G did not stop at Guindy stop.",
            "voice_language_code": "ta-IN",
            "confirmed": True,
        },
    )
    assert comp.status_code == 201
    code = comp.get_json()["data"]["tracking_code"]

    detail = client.get(f"/api/v1/passenger/complaints/{code}", headers=headers)
    assert detail.status_code == 200
    vt = detail.get_json()["data"]["voice_transcripts"]
    assert len(vt) == 2
    assert vt[0]["language_code"] == "ta-IN"
    assert vt[0]["transcript_text"] == "கிண்டி நிறுத்தத்தில் 21G பேருந்து நிற்கவில்லை"
    assert vt[1]["language_code"] == "en-translated"
    assert vt[1]["transcript_text"] == "Bus 21G did not stop at Guindy stop."


def test_phase2_voice_service_validation_and_locale_guardrails(client):  # noqa: F811
    from app.errors import ValidationError
    from app.voice.service import validate_stt_language_code

    assert validate_stt_language_code("ta-IN") == "ta-IN"
    assert validate_stt_language_code("en-IN") == "en-IN"
    assert validate_stt_language_code("ta") == "ta-IN"
    assert validate_stt_language_code("auto") == "unknown"

    try:
        validate_stt_language_code("fr-FR")
        raise AssertionError("Expected ValidationError for unsupported locale fr-FR")
    except ValidationError as exc:
        assert exc.details["field"] == "language_code"

    bad_lang_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b"RIFFwavbytes"), "clip.wav"), "language_code": "fr-FR", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert bad_lang_res.status_code == 422

    empty_audio_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(b""), "empty.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert empty_audio_res.status_code == 422


def test_phase6_sarvam_silence_empty_and_network_error_classification(client, monkeypatch):  # noqa: F811
    import wave

    def build_wav_bytes(sample_val):
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            wf.writeframes((int(sample_val).to_bytes(2, "little", signed=True)) * 4000)
        return buf.getvalue()

    class EmptyTranscriptSTT:
        def transcribe(self, **_kwargs):
            return type("Resp", (), {"transcript": "", "language_code": "en-IN"})()

    class BrokenRuntimeSTT:
        def transcribe(self, **_kwargs):
            raise RuntimeError("Codec decode failure")

    client.application.config["SARVAM_API_KEY"] = "test-sarvam-key"
    client.application.config["VOICE_STT_PROVIDER"] = "sarvam"
    monkeypatch.setattr(
        "app.voice.providers.SarvamSpeechProvider._build_client",
        lambda self: type("C", (), {"speech_to_text": EmptyTranscriptSTT()})(),
    )

    # 1. All-zero digital silence WAV caught cleanly as no_speech
    zero_wav = build_wav_bytes(0)
    zero_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(zero_wav), "silent.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert zero_res.status_code == 200
    assert zero_res.get_json()["data"]["error_category"] == "no_speech"

    # 2. Non-silent WAV sent to Sarvam -> empty transcript marked cleanly as no_speech
    audible_wav = build_wav_bytes(1200)
    aud_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(audible_wav), "speech.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert aud_res.status_code == 200
    assert aud_res.get_json()["data"]["error_category"] == "no_speech"

    # 3. Runtime/codec failure classified as transcription_error, never no_speech
    monkeypatch.setattr(
        "app.voice.providers.SarvamSpeechProvider._build_client",
        lambda self: type("C", (), {"speech_to_text": BrokenRuntimeSTT()})(),
    )
    err_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(audible_wav), "speech.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert err_res.status_code == 200
    err_data = err_res.get_json()["data"]
    assert err_data["error_category"] == "transcription_error"
    assert "no speech detected" not in err_data["message"].lower()

    # 4. 401/403 authentication failure classified cleanly as auth_failed
    class AuthError(Exception):
        status_code = 401

    class AuthFailSTT:
        def transcribe(self, **_kwargs):
            raise AuthError("Unauthorized: invalid API subscription key")

    monkeypatch.setattr(
        "app.voice.providers.SarvamSpeechProvider._build_client",
        lambda self: type("C", (), {"speech_to_text": AuthFailSTT()})(),
    )
    auth_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(audible_wav), "speech.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert auth_res.status_code == 200
    assert auth_res.get_json()["data"]["error_category"] == "auth_failed"

    # 5. 429 rate limit classified cleanly as rate_limited
    class RateError(Exception):
        status_code = 429

    class RateFailSTT:
        def transcribe(self, **_kwargs):
            raise RateError("Too many requests")

    monkeypatch.setattr(
        "app.voice.providers.SarvamSpeechProvider._build_client",
        lambda self: type("C", (), {"speech_to_text": RateFailSTT()})(),
    )
    rate_res = client.post(
        "/api/v1/voice/transcribe",
        data={"audio": (io.BytesIO(audible_wav), "speech.wav"), "language_code": "en-IN", "consent": "true"},
        content_type="multipart/form-data",
    )
    assert rate_res.status_code == 200
    assert rate_res.get_json()["data"]["error_category"] == "rate_limited"
