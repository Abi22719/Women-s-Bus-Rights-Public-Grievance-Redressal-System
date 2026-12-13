/**
 * Pluggable Speech Recognition, Speech Synthesis, and User-Controlled MediaRecorder engine.
 * Never requests microphone access until explicitly initiated by user click.
 */
import { voiceService } from './voiceService';

let activeTtsAudio = null;

export function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  if (typeof window.SpeechRecognition === 'function') return window.SpeechRecognition;
  if (typeof window.webkitSpeechRecognition === 'function') return window.webkitSpeechRecognition;
  return null;
}

export function isSpeechRecognitionSupported() {
  return Boolean(getSpeechRecognitionCtor());
}

export async function checkMicrophonePermission() {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'microphone' });
    return status?.state || 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function inspectMicrophoneInput() {
  const permission = await checkMicrophonePermission();
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { permission, audioInputs: [], hasMic: true, activeLabel: '' };
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = (devices || [])
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId || `mic-${idx}`,
        label: d.label || `Microphone ${idx + 1}`,
      }));
    return {
      permission,
      audioInputs,
      hasMic: audioInputs.length > 0,
      activeLabel: audioInputs[0]?.label || '',
    };
  } catch {
    return { permission, audioInputs: [], hasMic: true, activeLabel: '' };
  }
}

export function isSpeechSynthesisSupported() {
  return typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined';
}

export function isMediaRecorderSupported() {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder === 'function'
  );
}

export function mapSpeechErrorCode(rawError, locale = 'ta-IN') {
  const err = String(rawError || '').toLowerCase();
  if (err === 'not-allowed' || err === 'permission-denied') {
    return 'mic_denied';
  }
  if (err === 'service-not-allowed') {
    return 'service_unavailable';
  }
  if (err === 'no-speech') return 'no_speech';
  if (err === 'network') return 'network_poor';
  if (err === 'language-not-supported') {
    return locale.startsWith('ta') ? 'ta_unavailable' : 'en_unavailable';
  }
  if (err === 'audio-capture') return 'mic_unavailable';
  if (err === 'timeout') return 'recognition_timeout';
  if (err === 'aborted') return 'aborted';
  return 'recognition_failed';
}

export function createSpeechRecognitionSession({
  locale = 'ta-IN',
  timeoutMs = 25000,
  onStart,
  onAudioStart,
  onSpeechStart,
  onSpeechEnd,
  onResult,
  onError,
  onEnd,
} = {}) {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    return {
      supported: false,
      start: () => {
        onError?.('unsupported_browser');
      },
      stop: () => {},
      abort: () => {},
    };
  }

  let recognition;
  try {
    recognition = new Ctor();
  } catch (err) {
    console.error('[VoiceDebug] Failed to instantiate SpeechRecognition:', err);
    return {
      supported: false,
      start: () => {
        onError?.('service_unavailable');
      },
      stop: () => {},
      abort: () => {},
    };
  }

  recognition.lang = locale === 'en-IN' ? 'en-IN' : 'ta-IN';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 2;

  let timeoutHandle = null;
  let closed = false;
  let started = false;
  let audioStarted = false;
  let speechDetected = false;
  let finalEmitted = false;
  let bestInterimText = '';
  let bestConfidence = 1;

  const clearTimer = () => {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
  };

  const armTimeout = () => {
    clearTimer();
    timeoutHandle = setTimeout(() => {
      if (!closed) {
        if (bestInterimText && !finalEmitted) {
          finalEmitted = true;
          try {
            recognition.stop();
          } catch {
            // ignore
          }
          onResult?.({
            finalText: bestInterimText,
            interimText: '',
            confidence: bestConfidence,
          });
          return;
        }
        try {
          recognition.abort();
        } catch {
          // ignore
        }
        onError?.('recognition_timeout');
      }
    }, timeoutMs);
  };

  recognition.onstart = () => {
    started = true;
    console.info('[VoiceDebug] SpeechRecognition onstart', { lang: recognition.lang });
    onStart?.();
  };

  recognition.onaudiostart = () => {
    audioStarted = true;
    armTimeout();
    console.info('[VoiceDebug] SpeechRecognition onaudiostart (browser capturing audio)', {
      lang: recognition.lang,
    });
    onAudioStart?.();
  };

  recognition.onspeechstart = () => {
    speechDetected = true;
    armTimeout();
    stopVoicePrompt();
    console.info('[VoiceDebug] SpeechRecognition onspeechstart (speech energy detected)');
    onSpeechStart?.();
  };

  recognition.onspeechend = () => {
    console.info('[VoiceDebug] SpeechRecognition onspeechend');
    onSpeechEnd?.();
  };

  recognition.onresult = (event) => {
    armTimeout();
    let finalText = '';
    let interimText = '';
    let minConfidence = 1;
    let hasConfidence = false;
    for (let i = 0; i < event.results.length; i += 1) {
      const piece = event.results[i]?.[0]?.transcript || '';
      const rawConf = event.results[i]?.[0]?.confidence;
      if (typeof rawConf === 'number' && rawConf > 0) {
        hasConfidence = true;
        minConfidence = Math.min(minConfidence, rawConf);
      }
      if (event.results[i]?.isFinal) {
        finalText += (finalText ? ' ' : '') + piece;
      } else {
        interimText += (interimText ? ' ' : '') + piece;
      }
    }
    const cleanFinal = finalText.trim();
    const cleanInterim = interimText.trim();
    const resolvedConfidence = hasConfidence ? minConfidence : 1;

    // Never overwrite captured non-empty interim text with empty output
    if (cleanInterim) {
      bestInterimText = cleanInterim;
      bestConfidence = resolvedConfidence;
    }
    if (cleanFinal) {
      finalEmitted = true;
      clearTimer();
      bestInterimText = cleanFinal;
      console.info('[VoiceDebug] SpeechRecognition final result:', cleanFinal);
    }

    onResult?.({
      finalText: cleanFinal,
      interimText: cleanInterim || (!cleanFinal ? bestInterimText : ''),
      confidence: resolvedConfidence,
    });
  };

  recognition.onerror = (event) => {
    clearTimer();
    const rawErr = event?.error || 'unknown';
    console.warn('[VoiceDebug] SpeechRecognition onerror:', {
      error: rawErr,
      lang: recognition.lang,
      audioStarted,
      speechDetected,
      hasInterim: Boolean(bestInterimText),
    });

    // If speech was already captured as interim text right before no-speech/timeout, preserve and emit it
    if ((rawErr === 'no-speech' || rawErr === 'timeout') && bestInterimText && !finalEmitted && !closed) {
      finalEmitted = true;
      onResult?.({
        finalText: bestInterimText,
        interimText: '',
        confidence: bestConfidence,
      });
      return;
    }

    if (!closed) {
      onError?.(mapSpeechErrorCode(event?.error, recognition.lang));
    }
  };

  recognition.onend = () => {
    clearTimer();
    console.info('[VoiceDebug] SpeechRecognition onend', {
      finalEmitted,
      hasInterim: Boolean(bestInterimText),
      closed,
    });
    if (!closed && !finalEmitted && bestInterimText) {
      finalEmitted = true;
      onResult?.({
        finalText: bestInterimText,
        interimText: '',
        confidence: bestConfidence,
      });
    }
    if (!closed) {
      onEnd?.();
    }
  };

  return {
    supported: true,
    start: () => {
      closed = false;
      started = false;
      audioStarted = false;
      speechDetected = false;
      finalEmitted = false;
      bestInterimText = '';
      bestConfidence = 1;
      armTimeout();
      try {
        recognition.start();
      } catch (err) {
        clearTimer();
        console.error('[VoiceDebug] recognition.start() threw:', err);
        const errName = String(err?.name || '');
        if (errName === 'InvalidStateError' && !closed && !started) {
          setTimeout(() => {
            if (closed) return;
            try {
              armTimeout();
              recognition.start();
            } catch {
              onError?.('service_unavailable');
            }
          }, 120);
          return;
        }
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          onError?.('mic_denied');
        } else if (errName === 'NotFoundError' || errName === 'AudioCaptureError') {
          onError?.('mic_unavailable');
        } else {
          onError?.('service_unavailable');
        }
      }
    },
    stop: () => {
      clearTimer();
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
    abort: () => {
      closed = true;
      clearTimer();
      try {
        recognition.abort();
      } catch {
        // ignore
      }
    },
  };
}

function speakWithBrowserSynthesis(text, locale = 'ta-IN', { onStart, onEnd, onUnavailable } = {}) {
  if (!isSpeechSynthesisSupported() || !text) {
    onUnavailable?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    const targetPrefix = locale.startsWith('ta') ? 'ta' : 'en';
    const matchingVoice =
      voices.find((v) => v.lang?.toLowerCase() === locale.toLowerCase()) ||
      voices.find((v) => v.lang?.toLowerCase().startsWith(targetPrefix));
    if (matchingVoice) {
      utterance.voice = matchingVoice;
      utterance.lang = matchingVoice.lang;
    } else {
      utterance.lang = locale;
    }
    utterance.rate = 0.96;
    utterance.onstart = () => onStart?.();
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onUnavailable?.();
    return false;
  }
}

export function isSensitiveAuthSpeech(text) {
  const raw = String(text || '');
  if (!raw.trim()) return false;
  // Never speak password fields, reset tokens, or 6-digit OTP verification codes aloud
  if (/(password|passcode|கடவுச்சொல்)\s*[:=\-]/i.test(raw)) return true;
  if (/(otp|verification code|ஒருமுறைக் கடவுச்சொல்)\s*[:=\-]?\s*\d{4,8}/i.test(raw)) return true;
  if (/^\s*\d{6}\s*$/.test(raw)) return true;
  return false;
}

export function speakVoicePrompt(
  text,
  locale = 'ta-IN',
  { onStart, onEnd, onUnavailable, serverTtsConfigured = false } = {}
) {
  if (!text || isSensitiveAuthSpeech(text)) {
    onUnavailable?.();
    return false;
  }

  stopVoicePrompt();

  if (serverTtsConfigured && typeof window !== 'undefined' && typeof window.Audio === 'function') {
    voiceService
      .normalizeTranscript(text, locale, false, true)
      .then((res) => {
        const tts = res?.data?.tts;
        if (tts?.synthesized && tts?.audio_base64) {
          const mime = tts.mime_type || 'audio/mpeg';
          const audio = new window.Audio(`data:${mime};base64,${tts.audio_base64}`);
          activeTtsAudio = audio;
          audio.onended = () => {
            if (activeTtsAudio === audio) activeTtsAudio = null;
            onEnd?.();
          };
          audio.onerror = () => {
            if (activeTtsAudio === audio) activeTtsAudio = null;
            speakWithBrowserSynthesis(text, locale, { onStart, onEnd, onUnavailable });
          };
          onStart?.();
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              if (activeTtsAudio === audio) activeTtsAudio = null;
              speakWithBrowserSynthesis(text, locale, { onStart, onEnd, onUnavailable });
            });
          }
          return;
        }
        speakWithBrowserSynthesis(text, locale, { onStart, onEnd, onUnavailable });
      })
      .catch(() => {
        speakWithBrowserSynthesis(text, locale, { onStart, onEnd, onUnavailable });
      });
    return true;
  }

  return speakWithBrowserSynthesis(text, locale, { onStart, onEnd, onUnavailable });
}

export function stopVoicePrompt() {
  if (activeTtsAudio) {
    try {
      activeTtsAudio.pause();
      activeTtsAudio.currentTime = 0;
    } catch {
      // ignore
    }
    activeTtsAudio = null;
  }
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

let activeFieldVoiceHandle = null;

/**
 * Reusable field-scoped Web Speech recognition controller that accepts target input fieldId,
 * stops any previous active microphone session, and triggers Sarvam fallback notice if unsupported.
 */
export function startFieldVoiceRecognition(
  fieldId,
  {
    locale = 'en-IN',
    timeoutMs = 25000,
    onStart,
    onAudioStart,
    onSpeechStart,
    onSpeechEnd,
    onInterim,
    onResult,
    onError,
    onEnd,
  } = {}
) {
  if (activeFieldVoiceHandle) {
    activeFieldVoiceHandle.abort();
    activeFieldVoiceHandle = null;
  }

  let settled = false;
  const session = createSpeechRecognitionSession({
    locale,
    timeoutMs,
    onStart: () => {
      onStart?.(fieldId);
    },
    onAudioStart: () => {
      onAudioStart?.(fieldId);
    },
    onSpeechStart: () => {
      onSpeechStart?.(fieldId);
    },
    onSpeechEnd: () => {
      onSpeechEnd?.(fieldId);
    },
    onResult: ({ finalText, interimText, confidence }) => {
      if (interimText) {
        onInterim?.(fieldId, interimText);
      }
      if (finalText) {
        settled = true;
        onResult?.(fieldId, { transcript: finalText, confidence: confidence ?? 1 });
        if (activeFieldVoiceHandle?.fieldId === fieldId) {
          activeFieldVoiceHandle = null;
        }
      }
    },
    onError: (code) => {
      if (activeFieldVoiceHandle?.fieldId === fieldId) {
        activeFieldVoiceHandle = null;
      }
      if (!settled) {
        onError?.(fieldId, code);
      }
    },
    onEnd: () => {
      if (activeFieldVoiceHandle?.fieldId === fieldId) {
        activeFieldVoiceHandle = null;
      }
      onEnd?.(fieldId);
    },
  });

  const handle = {
    fieldId,
    supported: session.supported,
    stop: () => session.stop(),
    abort: () => session.abort(),
  };
  activeFieldVoiceHandle = handle;
  session.start();
  return handle;
}

export function stopActiveFieldVoiceRecognition() {
  if (activeFieldVoiceHandle) {
    activeFieldVoiceHandle.abort();
    activeFieldVoiceHandle = null;
  }
}

export function getSupportedAudioMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder !== 'function') {
    return '';
  }
  if (typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/wav',
  ];
  return candidates.find((type) => window.MediaRecorder.isTypeSupported(type)) || '';
}

function downsampleAndNormalizeMono16k(chunks, sourceSampleRate) {
  let totalLength = 0;
  for (const ch of chunks) totalLength += ch.length;
  const merged = new Float32Array(totalLength);
  let offset = 0;
  let sumSq = 0;
  let peak = 0;
  for (const ch of chunks) {
    merged.set(ch, offset);
    for (let i = 0; i < ch.length; i += 1) {
      const v = ch[i];
      const absV = v < 0 ? -v : v;
      if (absV > peak) peak = absV;
      sumSq += v * v;
    }
    offset += ch.length;
  }
  const rms = totalLength > 0 ? Math.sqrt(sumSq / totalLength) : 0;
  const targetRate = 16000;
  let resampled = merged;
  if (sourceSampleRate && sourceSampleRate !== targetRate) {
    const ratio = sourceSampleRate / targetRate;
    const outLength = Math.max(1, Math.round(merged.length / ratio));
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
      let acc = 0;
      let count = 0;
      for (let j = start; j < end; j += 1) {
        acc += merged[j];
        count += 1;
      }
      out[i] = count > 0 ? acc / count : merged[Math.min(merged.length - 1, start)] || 0;
    }
    resampled = out;
  }

  // Boost quiet Windows laptop microphones cleanly while leaving digital silence untouched
  if (peak >= 0.002 && peak < 0.35) {
    const gain = Math.min(12, 0.55 / peak);
    for (let i = 0; i < resampled.length; i += 1) {
      resampled[i] = Math.max(-0.98, Math.min(0.98, resampled[i] * gain));
    }
  }

  return { samples: resampled, sampleRate: targetRate, rms, peak };
}

function encodeFloat32ToWavBlob(samples, sampleRate = 16000) {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeStr = (pos, s) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(pos + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  let idx = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(idx, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    idx += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function startControlledAudioRecording({ deviceId = '', onError, onProgress } = {}) {
  if (!isMediaRecorderSupported()) {
    onError?.('unsupported_recorder');
    return null;
  }
  try {
    let stream;
    const baseAudioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: baseAudioConstraints });
    } catch (constraintErr) {
      if (constraintErr?.name === 'OverconstrainedError') {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { ideal: deviceId } } : true,
        });
      } else {
        throw constraintErr;
      }
    }

    const activeTrack = stream.getAudioTracks?.()?.[0];
    console.info('[VoiceDebug] MediaRecorder stream active:', {
      label: activeTrack?.label || 'default',
      enabled: activeTrack?.enabled,
      muted: activeTrack?.muted,
      readyState: activeTrack?.readyState,
    });

    const chunks = [];
    const selectedMime = getSupportedAudioMimeType();
    const recorder = selectedMime
      ? new window.MediaRecorder(stream, { mimeType: selectedMime })
      : new window.MediaRecorder(stream);
    const actualMime = (recorder.mimeType || selectedMime || 'audio/webm').split(';')[0].trim() || 'audio/webm';

    // Parallel Web Audio tap produces a clean 16kHz Mono PCM WAV + RMS level telemetry in Chromium
    const pcmChunks = [];
    let audioCtx = null;
    let sourceNode = null;
    let processorNode = null;
    let silentGain = null;
    let sampleRate = 48000;
    const AudioCtx =
      typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext || null : null;
    if (AudioCtx) {
      try {
        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
          await audioCtx.resume().catch(() => {});
        }
        sampleRate = audioCtx.sampleRate || 48000;
        sourceNode = audioCtx.createMediaStreamSource(stream);
        processorNode = audioCtx.createScriptProcessor(4096, Math.min(2, activeTrack?.getSettings?.().channelCount || 1), 1);
        silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;
        processorNode.onaudioprocess = (audioEvt) => {
          const chCount = audioEvt.inputBuffer?.numberOfChannels || 1;
          const ch0 = audioEvt.inputBuffer?.getChannelData?.(0);
          if (!ch0 || ch0.length === 0) return;
          if (chCount === 1) {
            pcmChunks.push(new Float32Array(ch0));
          } else {
            const mixed = new Float32Array(ch0.length);
            for (let c = 0; c < chCount; c += 1) {
              const chData = audioEvt.inputBuffer.getChannelData(c);
              for (let i = 0; i < ch0.length; i += 1) {
                mixed[i] += chData[i] / chCount;
              }
            }
            pcmChunks.push(mixed);
          }
        };
        sourceNode.connect(processorNode);
        processorNode.connect(silentGain);
        silentGain.connect(audioCtx.destination);
      } catch (audioTapErr) {
        console.warn('[VoiceDebug] AudioContext tap skipped:', audioTapErr);
        audioCtx = null;
      }
    }

    const cleanupAudioTap = () => {
      try {
        processorNode?.disconnect?.();
        sourceNode?.disconnect?.();
        silentGain?.disconnect?.();
        if (audioCtx && audioCtx.state !== 'closed') {
          audioCtx.close().catch(() => {});
        }
      } catch {
        // ignore
      }
    };

    const startedAt = Date.now();
    const progressTimer =
      typeof onProgress === 'function'
        ? setInterval(() => {
            onProgress(Date.now() - startedAt);
          }, 250)
        : null;

    let chunkEventCount = 0;
    recorder.ondataavailable = (evt) => {
      if (evt.data && evt.data.size > 0) {
        chunks.push(evt.data);
        chunkEventCount += 1;
      }
    };

    const stopRecording = () =>
      new Promise((resolve) => {
        const finalize = async () => {
          if (progressTimer) clearInterval(progressTimer);
          const durationMs = Math.max(0, Date.now() - startedAt);
          const rawBlob = new Blob(chunks, { type: actualMime });

          let wavSamplesList = pcmChunks;
          let wavSourceRate = sampleRate;

          // If live ScriptProcessor missed samples (e.g. suspended context), decode the MediaRecorder blob directly
          if (
            wavSamplesList.length === 0 &&
            rawBlob.size > 0 &&
            audioCtx &&
            typeof audioCtx.decodeAudioData === 'function' &&
            typeof rawBlob.arrayBuffer === 'function'
          ) {
            try {
              const arrBuf = await rawBlob.arrayBuffer();
              const decoded = await audioCtx.decodeAudioData(arrBuf);
              wavSourceRate = decoded.sampleRate || sampleRate;
              const decodedCh0 = decoded.getChannelData(0);
              if (decodedCh0 && decodedCh0.length > 0) {
                wavSamplesList = [new Float32Array(decodedCh0)];
              }
            } catch (decodeErr) {
              console.warn('[VoiceDebug] decodeAudioData fallback skipped:', decodeErr);
            }
          }

          cleanupAudioTap();
          stream.getTracks().forEach((track) => track.stop());

          if (wavSamplesList.length > 0) {
            const { samples, sampleRate: wavRate, rms, peak } = downsampleAndNormalizeMono16k(
              wavSamplesList,
              wavSourceRate
            );
            console.info('[VoiceDebug] Recording stopped (PCM WAV):', {
              durationMs,
              chunkEventCount,
              rawBlobSize: rawBlob.size,
              rawMime: actualMime,
              rms: Number(rms.toFixed(5)),
              peak: Number(peak.toFixed(5)),
            });
            // Very conservative hardware-mute check: only reject literal/near digital zero
            if (samples.length > 0 && peak < 0.0018 && rms < 0.00015) {
              resolve({
                blob: null,
                durationMs,
                rms,
                peak,
                mimeType: 'audio/wav',
                fileName: `voice-clip-${Date.now()}.wav`,
                errorCode: 'mic_silent',
              });
              return;
            }
            const wavBlob = encodeFloat32ToWavBlob(samples, wavRate);
            if (wavBlob.size > 44) {
              console.info('[VoiceDebug] Generated WAV Blob:', {
                size: wavBlob.size,
                mimeType: 'audio/wav',
                durationMs,
              });
              const previewUrl =
                typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
                  ? URL.createObjectURL(wavBlob)
                  : '';
              resolve({
                blob: wavBlob,
                previewUrl,
                durationMs,
                rms,
                peak,
                mimeType: 'audio/wav',
                fileName: `voice-clip-${Date.now()}.wav`,
              });
              return;
            }
          }

          console.info('[VoiceDebug] Recording stopped (MediaRecorder Blob):', {
            durationMs,
            chunkEventCount,
            blobSize: rawBlob?.size || 0,
            mimeType: actualMime,
          });
          if (!rawBlob || rawBlob.size === 0) {
            resolve({
              blob: null,
              durationMs,
              mimeType: actualMime,
              fileName: `voice-clip-${Date.now()}.webm`,
              errorCode: 'empty_audio',
            });
            return;
          }
          const ext = actualMime.includes('ogg')
            ? 'ogg'
            : actualMime.includes('mp4')
            ? 'mp4'
            : actualMime.includes('wav')
            ? 'wav'
            : 'webm';
          const previewUrl =
            typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
              ? URL.createObjectURL(rawBlob)
              : '';
          resolve({
            blob: rawBlob,
            previewUrl,
            durationMs,
            mimeType: actualMime,
            fileName: `voice-clip-${Date.now()}.${ext}`,
          });
        };

        recorder.onstop = finalize;
        if (recorder.state !== 'inactive') {
          try {
            recorder.requestData?.();
          } catch {
            // ignore if unsupported
          }
          recorder.stop();
        } else {
          finalize();
        }
      });

    const cancelRecording = () => {
      if (progressTimer) clearInterval(progressTimer);
      cleanupAudioTap();
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      stream.getTracks().forEach((track) => track.stop());
    };

    try {
      recorder.start(250);
    } catch {
      recorder.start();
    }
    console.info('[VoiceDebug] Recording started:', {
      state: recorder.state,
      selectedMime: selectedMime || 'default',
      actualMime,
      deviceLabel: activeTrack?.label || 'default',
    });
    return { stopRecording, cancelRecording };
  } catch (err) {
    const errName = String(err?.name || '');
    if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
      onError?.('mic_unavailable');
    } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
      onError?.('mic_busy');
    } else {
      onError?.('mic_denied');
    }
    return null;
  }
}
