import { apiClient } from './apiClient';

export const voiceService = {
  getConfig: () => apiClient.get('/voice/config'),
  getQuestions: () => apiClient.get('/voice/questions'),
  normalizeTranscript: (
    transcript,
    languageCode = 'ta-IN',
    translateToEnglish = false,
    generateTts = false
  ) =>
    apiClient.post('/voice/transcript-preview', {
      transcript,
      language_code: languageCode,
      translate_to_english: Boolean(translateToEnglish),
      generate_tts: Boolean(generateTts),
    }),
  parseResponse: (questionKey, transcript, languageCode = 'ta-IN') =>
    apiClient.post('/voice/parse-response', {
      question_key: questionKey,
      transcript,
      language_code: languageCode,
    }),
  transcribeAudio: (
    audioBlob,
    filename = 'voice-clip.webm',
    languageCode = 'ta-IN',
    consent = false,
    translateToEnglish = false
  ) => {
    const formData = new FormData();
    formData.append('audio', audioBlob, filename);
    formData.append('language_code', languageCode);
    formData.append('consent', consent ? 'true' : 'false');
    formData.append('translate_to_english', translateToEnglish ? 'true' : 'false');
    return apiClient.post('/voice/transcribe', formData);
  },
};
