# Bilingual Voice Accessibility Testing Guide (`ta-IN`, `en-IN`, Tanglish)

This document details automated verification completed in this workspace alongside step-by-step live device QA procedures for Android, iOS, and desktop browsers.

---

## 1. Transparent Recognition Limitations

Speech recognition (`Web Speech API` / external Whisper STT) cannot guarantee 100% accuracy across all devices, noisy bus stops, regional dialects, or code-switched Tamil-English speech.
- **Tamil (`ta-IN`)** and **English (`en-IN`)** rely on browser speech engines (e.g., Chrome/Android Google Speech Services, Edge, Safari) or an optional configured `VOICE_WHISPER_URL` backend.
- **Mixed Tamil-English ("Tanglish")** is explicitly marked **Experimental** in the UI.
- Every recognized response opens in an **editable transcript box** and a **Summary confirmation screen**, and the entire portal remains **100% usable without voice**.

---

## 2. Automated Verification Matrix

- **Backend API & Parsing (`backend/tests/test_voice_module19.py`)**:
  - Verifies exact Tamil & English welcome messages (`GET /api/v1/voice/config`, `GET /api/v1/voice/questions`).
  - Verifies all 7 bilingual questions (`reporter_name`, `district`, `route_number`, `boarding_stop`, `incident_datetime`, `description`, `wants_evidence`).
  - Verifies Tamil Unicode & English phrase extraction, experimental Tanglish detection (`21G bus stop la nirkala`), voice navigation command detection, and consent-enforced stateless `/api/v1/voice/transcribe` fallback.
- **Frontend Assistant & Error Flows (`frontend/src/test/voiceAssistant.test.jsx`)**:
  - Verifies floating microphone launcher, explicit consent gating before instantiating `SpeechRecognition`, live 7-step walkthrough, language switch preservation, `SpeechSynthesis` summary readout + visible text fallback, and explicit form prefill confirmation without auto-submission.
  - Verifies graceful fallback on `unsupported_browser`, `not-allowed`, `no-speech`, `network`, and `language-not-supported` (`ta-IN` unavailable).

---

## 3. Manual Cross-Device & Real-Speech QA Checklist (Required on Real Hardware)

### A. Device & Browser Matrix
1. **Android Phone (Chrome)**: Test `ta-IN` and `en-IN` dictation, `SpeechSynthesis` Tamil playback, and `MediaRecorder` WebM audio clip attach/delete.
2. **iPhone / iPad (iOS Safari 16+)**: Test Siri/WebKit dictation (`en-IN`, `ta-IN` availability), microphone permission prompt, and verify fallback typing works seamlessly if `ta-IN` STT is unsupported on iOS locale.
3. **Desktop Chrome / Edge / Firefox**:
   - Confirm Chrome/Edge support `SpeechRecognition` (`ta-IN` / `en-IN`).
   - Confirm Firefox gracefully displays `unsupported_browser` guidance with full manual typing fallback.

### B. Real-World Speech Scenarios to Verify Manually
1. **Pure Tamil (`ta-IN`)**: Speak `"சென்னை"`, `"21G"`, `"கிண்டி பேருந்து நிலையம்"`, `"நேற்று மாலை 6 மணி"`, `"பேருந்து நிறுத்தத்தில் நிற்காமல் சென்றது"`. Verify field placement and edit accuracy.
2. **Pure Indian English (`en-IN`)**: Test accents across Chennai/Madurai/Coimbatore speakers (`"Forty-seven A"` / `"47A"`, `"Periyar bus stand"`).
3. **Mixed / Tanglish (Experimental)**: Test `"21G bus Guindy stop la nirkala"` in `Auto / Mixed` mode and verify the experimental accuracy disclaimer is shown.
4. **Bus-Stop Background Noise**: Record near traffic noise -> verify error recovery (`no-speech` or inaccurate words -> manual edit or Repeat button).
5. **Interruptions & Silence Timeout**: Trigger silence for 15+ seconds -> verify clean `recognition_timeout` alert without UI freeze; press Pause / Cancel -> verify zero orphaned microphone indicator lights.
6. **Navigation Commands**: Say `"Open complaint form"`, `"Track complaint"`, `"Read complaint summary"`, `"Change language"` and confirm both spoken commands and visible buttons navigate accurately.
7. **Privacy Verification**: Confirm browser mic indicator turns ON **only** after consent + `Start Listening` / `Record Audio Clip`, turns OFF immediately on `Stop` / `Cancel` / panel minimize, and zero audio files hit `/api/v1/evidence` unless manually confirmed by the user on the complaint form.
