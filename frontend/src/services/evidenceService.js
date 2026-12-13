import { ApiClientError, apiClient, getApiBaseUrl, getStoredAuthHeaders, uploadWithProgress } from './apiClient';

export const DEFAULT_EVIDENCE_CONFIG = {
  max_files: 5,
  max_file_mb: 25,
  max_size_mb_by_kind: { photo: 10, video: 25, audio: 15 },
  allowed_extensions: ['jpg', 'jpeg', 'png', 'mp4', 'mp3', 'wav', 'webm', 'ogg', 'm4a'],
};

const PHOTO_EXTS = new Set(['jpg', 'jpeg', 'png']);
const VIDEO_EXTS = new Set(['mp4', 'webm']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'webm', 'ogg', 'm4a']);

export const evidenceService = {
  getConfig: () => apiClient.get('/evidence/config'),

  listComplaintEvidence: (trackingCode) =>
    apiClient.get(`/evidence/complaint/${encodeURIComponent(trackingCode)}`),

  uploadAdditionalEvidence: (trackingCode, evidenceFiles, onProgress) => {
    const formData = new FormData();
    evidenceFiles.forEach((item) => {
      if (item.file) {
        formData.append('evidence', item.file);
      }
    });
    return uploadWithProgress(`/evidence/complaint/${encodeURIComponent(trackingCode)}`, formData, onProgress);
  },

  fetchProtectedMediaUrl: async (evidenceId) => {
    const url = `${getApiBaseUrl()}/evidence/${evidenceId}/file`;
    const response = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        ...getStoredAuthHeaders(),
      },
    });
    if (!response.ok) {
      throw new ApiClientError('Unable to load protected evidence file.', {
        status: response.status,
        code: 'EVIDENCE_ACCESS_ERROR',
      });
    }
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  },

  classifyKind: (file) => {
    const type = (file?.type || '').toLowerCase();
    const name = (file?.name || '').toLowerCase();
    const ext = name.includes('.') ? name.split('.').pop() : '';
    if (type.startsWith('image/') || PHOTO_EXTS.has(ext)) return 'photo';
    if (type.startsWith('audio/') || (AUDIO_EXTS.has(ext) && !VIDEO_EXTS.has(ext))) return 'audio';
    if (type.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
    return 'document';
  },

  formatFileSize: (bytes) => {
    const num = Number(bytes || 0);
    if (num >= 1024 * 1024) {
      return `${(num / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(num / 1024))} KB`;
  },

  validateSelection: (pickedFiles, existingFiles = [], config = DEFAULT_EVIDENCE_CONFIG) => {
    const maxFiles = Number(config?.max_files || DEFAULT_EVIDENCE_CONFIG.max_files);
    const maxDefaultMb = Number(config?.max_file_mb || DEFAULT_EVIDENCE_CONFIG.max_file_mb);
    const byKind = config?.max_size_mb_by_kind || DEFAULT_EVIDENCE_CONFIG.max_size_mb_by_kind;
    const allowedExts = new Set(
      (config?.allowed_extensions || DEFAULT_EVIDENCE_CONFIG.allowed_extensions).map((e) => e.toLowerCase())
    );

    if (existingFiles.length + pickedFiles.length > maxFiles) {
      return {
        accepted: [],
        errorKey: 'complaints.wizard.validation.maxFiles',
        errorParams: { max: maxFiles },
      };
    }

    const accepted = [];
    for (const file of pickedFiles) {
      const name = file?.name || '';
      const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
      const kind = evidenceService.classifyKind(file);

      if (!ext || !allowedExts.has(ext) || kind === 'document') {
        return {
          accepted: [],
          errorKey: 'evidence.validation.invalidType',
          errorParams: { name },
        };
      }

      if (!file.size || file.size <= 0) {
        return {
          accepted: [],
          errorKey: 'evidence.validation.emptyFile',
          errorParams: { name },
        };
      }

      const maxKindMb = Math.min(maxDefaultMb, Number(byKind[kind] || maxDefaultMb));
      if (file.size > maxKindMb * 1024 * 1024) {
        return {
          accepted: [],
          errorKey: 'evidence.validation.fileTooLargeKind',
          errorParams: { name, maxMb: maxKindMb },
        };
      }

      const isDup = [...existingFiles, ...accepted].some(
        (existing) => existing.name === file.name && existing.size === file.size
      );
      if (isDup) {
        return {
          accepted: [],
          errorKey: 'evidence.validation.duplicateFile',
          errorParams: { name },
        };
      }

      const previewUrl =
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(file)
          : null;

      accepted.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        size: file.size,
        mimeType: file.type || '',
        kind,
        previewUrl,
        file,
      });
    }

    return { accepted, errorKey: '', errorParams: {} };
  },
};
