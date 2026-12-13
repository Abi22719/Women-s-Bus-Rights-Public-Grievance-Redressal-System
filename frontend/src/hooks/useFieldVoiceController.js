import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkMicrophonePermission,
  inspectMicrophoneInput,
  isMediaRecorderSupported,
  isSpeechRecognitionSupported,
  speakVoicePrompt,
  startControlledAudioRecording,
  startFieldVoiceRecognition,
  stopActiveFieldVoiceRecognition,
  stopVoicePrompt,
} from '../services/voiceEngine';
import { voiceService } from '../services/voiceService';
import { FIELD_VOICE_PROMPTS, parseSpokenFieldValue } from '../utils/voiceFieldParsers';

export function getFriendlyVoiceError(code, locale = 'en-IN') {
  const isTa = String(locale || '').startsWith('ta');
  switch (code) {
    case 'unsupported_browser':
      return isTa
        ? 'இந்த உலாவியில் குரல் அறிதல் ஆதரிக்கப்படவில்லை. Google Chrome பயன்படுத்தவும் அல்லது தட்டச்சு செய்யவும்.'
        : 'Speech recognition is not supported in this browser. Please use Google Chrome or type manually.';
    case 'mic_denied':
      return isTa
        ? 'மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. உலாவி அமைப்புகளில் மைக்ரோஃபோனை அனுமதிக்கவும்.'
        : 'Microphone permission denied. Please allow microphone access in Chrome site settings.';
    case 'no_speech':
      return isTa
        ? 'பேச்சு கண்டறியப்படவில்லை. மீண்டும் பொத்தானை அழுத்தி மைக்ரோஃபோன் அருகில் பேசவும்.'
        : 'No speech detected. Click Repeat and speak clearly into your microphone.';
    case 'empty_transcript':
      return isTa
        ? 'காலியான உரையாக்கப் பதில்: ஒலி அனுப்பப்பட்டது ஆனால் வார்த்தைகள் அடையாளம் காணப்படவில்லை. மைக்ரோஃபோன் அருகில் தெளிவாகப் பேசி மீண்டும் முயற்சிக்கவும்.'
        : 'Empty transcription response: audio reached Sarvam AI but contained no recognizable words. Speak closer to your active mic and click Repeat.';
    case 'mic_silent':
      return isTa
        ? 'மைக்ரோஃபோனிலிருந்து ஒலி சிக்னல் கிடைக்கவில்லை. மைக் மியூட் உள்ளதா எனச் சரிபார்த்து மீண்டும் பேசவும்.'
        : 'Empty audio recording: no microphone audio signal was detected. Check that your mic is unmuted and click Repeat.';
    case 'empty_audio':
      return isTa
        ? 'பதிவு செய்யப்பட்ட ஒலி காலியாக உள்ளது. சற்று நேரம் பேசி நிறுத்தவும்.'
        : 'Empty audio recording: recorded clip had 0 bytes. Speak clearly before clicking Stop.';
    case 'mic_busy':
      return isTa
        ? 'மைக்ரோஃபோன் வேறொரு செயலியால் பயன்படுத்தப்படுகிறது. அதை மூடி மீண்டும் முயற்சிக்கவும்.'
        : 'Microphone is busy or used by another app. Close the other app and click Repeat.';
    case 'unsupported_format':
      return isTa
        ? 'ஆதரிக்கப்படாத ஒலி வடிவம். மீண்டும் முயற்சிக்கவும் அல்லது தட்டச்சு செய்யவும்.'
        : 'Unsupported audio format. Please record again or type manually.';
    case 'auth_failed':
      return isTa
        ? 'செல்லுபடியாகாத Sarvam API விசை அல்லது அங்கீகாரப் பிழை.'
        : 'Invalid API key / Sarvam API authentication failure. Check backend SARVAM_API_KEY.';
    case 'rate_limited':
      return isTa
        ? 'API கோரிக்கை வரம்பு எட்டப்பட்டது. சற்று நேரத்தில் மீண்டும் முயற்சிக்கவும்.'
        : 'API request failure: Sarvam AI rate limit reached. Please wait a moment and click Repeat.';
    case 'transcription_error':
      return isTa
        ? 'API கோரிக்கைப் பிழை: குரல் உரையாக்கச் சேவையை முடிக்க முடியவில்லை.'
        : 'API request failure: Speech recognition request failed. Click Repeat to try again or type manually.';
    case 'network_poor':
      return isTa
        ? 'இணைய இணைப்புத் தோல்வி. இணையத்தைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.'
        : 'Network failure connecting to speech recognition service. Check your connection and try again.';
    case 'mic_unavailable':
      return isTa
        ? 'மைக்ரோஃபோன் கண்டறியப்படவில்லை. மைக்ரோஃபோனை இணைக்கவும் அல்லது தட்டச்சு செய்யவும்.'
        : 'Microphone not detected. Please connect a microphone or type manually.';
    case 'ta_unavailable':
      return isTa
        ? 'இந்த உலாவியில் தமிழ் குரல் அறிதல் கிடைக்கவில்லை. மீண்டும் முயற்சிக்கவும் அல்லது தட்டச்சு செய்யவும்.'
        : 'Tamil speech recognition is unavailable in this browser. Switch language or type manually.';
    case 'en_unavailable':
      return isTa
        ? 'இந்த உலாவியில் ஆங்கில குரல் அறிதல் கிடைக்கவில்லை. மீண்டும் முயற்சிக்கவும் அல்லது தட்டச்சு செய்யவும்.'
        : 'English speech recognition is unavailable in this browser. Please type manually.';
    case 'recognition_timeout':
      return isTa
        ? 'குரல் பதிவு நேரம் முடிந்தது. மீண்டும் பொத்தானை அழுத்தி முயற்சிக்கவும்.'
        : 'Speech recognition timed out. Click Repeat to try again.';
    case 'service_unavailable':
    case 'recognition_failed':
    default:
      return isTa
        ? 'குரல் அறிதல் தோல்வி. மீண்டும் பொத்தானை அழுத்தி முயற்சிக்கவும் அல்லது தட்டச்சு செய்யவும்.'
        : 'Speech recognition failure. Click Repeat to try again or type manually.';
  }
}

/**
 * Coordinates individual-field voice input across the entire complaint form.
 * Guarantees a single active mic session, speaks field prompts, handles confidence & Sarvam fallback,
 * and inserts parsed text strictly into the targeted fieldId.
 */
export function useFieldVoiceController({
  voiceLocale = 'en-IN',
  speakQuestions = false,
  districts = [],
  onApplyValue,
  onClearValue,
}) {
  const [activeFieldId, setActiveFieldId] = useState(null);
  const [fieldStates, setFieldStates] = useState({});
  const [micDevices, setMicDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [micPermission, setMicPermission] = useState('unknown');
  const recorderRef = useRef(null);
  const activeFieldRef = useRef(null);
  const mountedRef = useRef(true);

  const refreshMicDiagnostics = useCallback(async () => {
    const diag = await inspectMicrophoneInput();
    if (!mountedRef.current) return diag;
    setMicPermission(diag.permission);
    setMicDevices(diag.audioInputs);
    return diag;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    refreshMicDiagnostics();
    return () => {
      mountedRef.current = false;
      stopActiveFieldVoiceRecognition();
      recorderRef.current?.cancelRecording?.();
      recorderRef.current = null;
      stopVoicePrompt();
    };
  }, [refreshMicDiagnostics]);

  const updateFieldState = useCallback((fieldId, patch) => {
    if (!mountedRef.current) return;
    setFieldStates((prev) => ({
      ...prev,
      [fieldId]: { ...(prev[fieldId] || {}), ...patch },
    }));
  }, []);

  const runInternalWebSpeechFallback = useCallback(
    (fieldId, { primaryErrorCode = '' } = {}) => {
      if (!isSpeechRecognitionSupported()) {
        activeFieldRef.current = null;
        if (mountedRef.current) setActiveFieldId(null);
        updateFieldState(fieldId, {
          status: 'error',
          interim: '',
          error: getFriendlyVoiceError(primaryErrorCode || 'unsupported_browser', voiceLocale),
        });
        return false;
      }

      activeFieldRef.current = fieldId;
      setActiveFieldId(fieldId);
      updateFieldState(fieldId, {
        status: 'listening',
        interim: '',
        durationMs: 0,
        error: '',
      });

      if (!primaryErrorCode) {
        checkMicrophonePermission().then((permState) => {
          if (permState === 'denied' && activeFieldRef.current === fieldId) {
            stopActiveFieldVoiceRecognition();
            activeFieldRef.current = null;
            setActiveFieldId(null);
            updateFieldState(fieldId, {
              status: 'error',
              interim: '',
              error: getFriendlyVoiceError('mic_denied', voiceLocale),
            });
          }
        });
      }

      startFieldVoiceRecognition(fieldId, {
        locale: voiceLocale === 'en-IN' ? 'en-IN' : 'ta-IN',
        timeoutMs: 25000,
        onAudioStart: (id) => {
          if (activeFieldRef.current === id) {
            updateFieldState(id, { status: 'listening', audioActive: true });
          }
        },
        onSpeechStart: (id) => {
          if (activeFieldRef.current === id) {
            updateFieldState(id, { status: 'listening', speechDetected: true });
          }
        },
        onSpeechEnd: (id) => {
          if (activeFieldRef.current === id) {
            updateFieldState(id, { status: 'processing' });
          }
        },
        onInterim: (id, interimText) => {
          updateFieldState(id, { status: 'listening', interim: interimText });
        },
        onResult: (id, { transcript, confidence }) => {
          updateFieldState(id, { status: 'processing', interim: '' });

          if (typeof confidence === 'number' && confidence > 0 && confidence < 0.45) {
            updateFieldState(id, {
              status: 'error',
              interim: '',
              error: 'Low recognition confidence. Previous answer kept; please click Repeat and speak clearly.',
            });
            activeFieldRef.current = null;
            setActiveFieldId(null);
            return;
          }

          const parsed = parseSpokenFieldValue(id, transcript, { districts });
          if (!parsed.valid) {
            updateFieldState(id, {
              status: 'error',
              interim: '',
              error: parsed.warning || 'Unclear speech. Previous answer kept; please repeat.',
            });
          } else {
            onApplyValue?.(id, parsed.value, { raw: transcript, locale: voiceLocale });
            updateFieldState(id, {
              status: 'captured',
              interim: '',
              transcript,
              error: '',
            });
            if (speakQuestions) {
              const confirmText = String(voiceLocale || '').startsWith('ta')
                ? 'குரல் பதிவு செய்யப்பட்டது'
                : 'Voice captured';
              speakVoicePrompt(confirmText, voiceLocale, {});
            }
          }
          activeFieldRef.current = null;
          setActiveFieldId(null);
        },
        onError: (id, code) => {
          activeFieldRef.current = null;
          setActiveFieldId(null);
          if (code === 'aborted') {
            updateFieldState(id, { status: 'idle', interim: '' });
            return;
          }
          const finalErrorCode =
            primaryErrorCode && (code === 'network_poor' || code === 'service_unavailable' || code === 'recognition_failed')
              ? primaryErrorCode
              : code;
          updateFieldState(id, {
            status: 'error',
            interim: '',
            error: getFriendlyVoiceError(finalErrorCode, voiceLocale),
          });
        },
        onEnd: (id) => {
          if (activeFieldRef.current === id) {
            activeFieldRef.current = null;
            setActiveFieldId(null);
            setFieldStates((prev) => {
              const cur = prev[id];
              if (!cur || cur.status !== 'listening') return prev;
              return { ...prev, [id]: { ...cur, status: 'idle', interim: '' } };
            });
          }
        },
      });
      return true;
    },
    [districts, onApplyValue, speakQuestions, updateFieldState, voiceLocale]
  );

  const stopAll = useCallback(async () => {
    const currentId = activeFieldRef.current;
    stopActiveFieldVoiceRecognition();
    stopVoicePrompt();

    if (recorderRef.current) {
      const rec = recorderRef.current;
      recorderRef.current = null;
      const recorded = await rec.stopRecording();
      if (currentId && recorded?.errorCode) {
        updateFieldState(currentId, {
          status: 'error',
          interim: '',
          durationMs: recorded.durationMs || 0,
          error: getFriendlyVoiceError(recorded.errorCode, voiceLocale),
        });
      } else if (currentId && (!recorded?.blob || recorded.blob.size === 0)) {
        updateFieldState(currentId, {
          status: 'error',
          interim: '',
          durationMs: recorded?.durationMs || 0,
          error: getFriendlyVoiceError('empty_audio', voiceLocale),
        });
      } else if (recorded?.blob && currentId) {
        const mime = (recorded.mimeType || recorded.blob.type || 'audio/wav').toLowerCase();
        const supportedMime =
          mime.includes('wav') ||
          mime.includes('webm') ||
          mime.includes('ogg') ||
          mime.includes('opus') ||
          mime.includes('mp4') ||
          mime.includes('mpeg') ||
          mime.includes('mp3') ||
          mime.includes('aac') ||
          mime.includes('flac');
        if (!supportedMime) {
          updateFieldState(currentId, {
            status: 'error',
            interim: '',
            durationMs: recorded.durationMs || 0,
            error: getFriendlyVoiceError('unsupported_format', voiceLocale),
          });
          activeFieldRef.current = null;
          if (mountedRef.current) setActiveFieldId(null);
          return;
        }
        updateFieldState(currentId, {
          status: 'processing',
          interim: '',
          durationMs: recorded.durationMs || 0,
        });
        const targetLocale = voiceLocale === 'auto' ? 'unknown' : voiceLocale;
        try {
          console.info('[VoiceDebug] Uploading to /api/v1/voice/transcribe:', {
            fieldId: currentId,
            fileName: recorded.fileName || `${currentId}.wav`,
            mimeType: recorded.mimeType || recorded.blob.type,
            size: recorded.blob.size,
            durationMs: recorded.durationMs,
            targetLocale,
          });
          const res = await voiceService.transcribeAudio(
            recorded.blob,
            recorded.fileName || `${currentId}.wav`,
            targetLocale,
            true,
            false
          );
          const payload = res?.data || {};
          console.info('[VoiceDebug] Transcription response:', payload);
          const text = payload.original_transcript || payload.text || '';
          if (text) {
            const parsed = parseSpokenFieldValue(currentId, text, { districts });
            if (parsed.valid) {
              onApplyValue?.(currentId, parsed.value, { raw: text, locale: payload.language_code || targetLocale });
              updateFieldState(currentId, {
                status: 'captured',
                interim: '',
                transcript: text,
                durationMs: recorded.durationMs || 0,
                error: '',
              });
              if (speakQuestions) {
                const confirmText = String(voiceLocale || '').startsWith('ta')
                  ? 'குரல் பதிவு செய்யப்பட்டது'
                  : 'Voice captured';
                speakVoicePrompt(confirmText, voiceLocale, {});
              }
            } else {
              updateFieldState(currentId, {
                status: 'error',
                interim: '',
                error: parsed.warning || 'Unclear speech. Previous value preserved; please repeat.',
              });
            }
          } else {
            const cat = payload.error_category || payload.error_code;
            const errCodeMap = {
              no_speech: 'empty_transcript',
              network_error: 'network_poor',
              empty_audio: 'empty_audio',
              unsupported_format: 'unsupported_format',
              auth_failed: 'auth_failed',
              rate_limited: 'rate_limited',
              transcription_error: 'transcription_error',
            };
            const mappedCode = errCodeMap[cat] || 'transcription_error';
            const engineUnavailable =
              mappedCode === 'auth_failed' ||
              mappedCode === 'rate_limited' ||
              mappedCode === 'network_poor' ||
              mappedCode === 'transcription_error';
            if (engineUnavailable && isSpeechRecognitionSupported()) {
              if (runInternalWebSpeechFallback(currentId, { primaryErrorCode: mappedCode })) {
                return;
              }
            }
            updateFieldState(currentId, {
              status: 'error',
              interim: '',
              error: getFriendlyVoiceError(mappedCode, voiceLocale),
            });
          }
        } catch (err) {
          const isNet = !err?.response;
          const detailsCat = err?.response?.data?.error?.details?.error_category;
          const errCode = isNet
            ? 'network_poor'
            : detailsCat || (err?.response?.status === 401 || err?.response?.status === 403 ? 'auth_failed' : err?.response?.status === 429 ? 'rate_limited' : 'transcription_error');
          if (errCode !== 'unsupported_format' && errCode !== 'empty_audio' && isSpeechRecognitionSupported()) {
            if (runInternalWebSpeechFallback(currentId, { primaryErrorCode: errCode })) {
              return;
            }
          }
          updateFieldState(currentId, {
            status: 'error',
            interim: '',
            error: getFriendlyVoiceError(errCode, voiceLocale),
          });
        }
      }
    }

    activeFieldRef.current = null;
    if (mountedRef.current) {
      setActiveFieldId(null);
    }
  }, [districts, onApplyValue, runInternalWebSpeechFallback, speakQuestions, updateFieldState, voiceLocale]);

  const startFieldListening = useCallback(
    async (fieldId) => {
      if (activeFieldRef.current === fieldId) {
        await stopAll();
        return;
      }

      if (recorderRef.current) {
        await stopAll();
      } else {
        stopActiveFieldVoiceRecognition();
        stopVoicePrompt();
      }

      activeFieldRef.current = fieldId;
      setActiveFieldId(fieldId);
      updateFieldState(fieldId, {
        status: 'listening',
        interim: '',
        durationMs: 0,
        error: '',
      });

      const promptEntry = FIELD_VOICE_PROMPTS[fieldId];
      if (speakQuestions && promptEntry) {
        const promptText = voiceLocale.startsWith('ta') ? promptEntry.ta : promptEntry.en;
        speakVoicePrompt(promptText, voiceLocale, {});
      }

      // PRIMARY ENGINE: MediaRecorder -> Sarvam AI Speech-to-Text
      if (isMediaRecorderSupported()) {
        const rec = await startControlledAudioRecording({
          deviceId: selectedDeviceId,
          onProgress: (elapsedMs) => {
            if (activeFieldRef.current === fieldId) {
              updateFieldState(fieldId, { durationMs: elapsedMs });
            }
          },
          onError: (errCode) => {
            activeFieldRef.current = null;
            setActiveFieldId(null);
            updateFieldState(fieldId, {
              status: 'error',
              error: getFriendlyVoiceError(errCode || 'mic_unavailable', voiceLocale),
            });
          },
        });
        if (rec) {
          recorderRef.current = rec;
        }
        return;
      }

      // INTERNAL FALLBACK ENGINE: Web Speech API when MediaRecorder is unsupported
      if (runInternalWebSpeechFallback(fieldId)) {
        return;
      }

      activeFieldRef.current = null;
      setActiveFieldId(null);
      updateFieldState(fieldId, {
        status: 'error',
        error: getFriendlyVoiceError('unsupported_browser', voiceLocale),
      });
    },
    [runInternalWebSpeechFallback, selectedDeviceId, speakQuestions, stopAll, updateFieldState, voiceLocale]
  );

  const repeatFieldListening = useCallback(
    async (fieldId) => {
      if (activeFieldRef.current === fieldId) {
        await stopAll();
      }
      await startFieldListening(fieldId);
    },
    [startFieldListening, stopAll]
  );

  const clearFieldVoice = useCallback(
    (fieldId) => {
      if (activeFieldRef.current === fieldId) {
        stopActiveFieldVoiceRecognition();
        activeFieldRef.current = null;
        setActiveFieldId(null);
      }
      onClearValue?.(fieldId);
      updateFieldState(fieldId, { status: 'idle', interim: '', transcript: '', error: '' });
    },
    [onClearValue, updateFieldState]
  );

  return {
    activeFieldId,
    fieldStates,
    micDevices,
    micPermission,
    selectedDeviceId,
    setSelectedDeviceId,
    refreshMicDiagnostics,
    startFieldListening,
    stopAll,
    repeatFieldListening,
    clearFieldVoice,
  };
}
