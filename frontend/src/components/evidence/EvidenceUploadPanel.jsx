import { useEffect, useState } from 'react';
import {
  FileAudio,
  FileImage,
  FileVideo,
  Paperclip,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { DEFAULT_EVIDENCE_CONFIG, evidenceService } from '../../services/evidenceService';
import './EvidenceUploadPanel.css';

function KindIcon({ kind, size = 16 }) {
  if (kind === 'photo') return <FileImage size={size} aria-hidden="true" />;
  if (kind === 'video') return <FileVideo size={size} aria-hidden="true" />;
  if (kind === 'audio') return <FileAudio size={size} aria-hidden="true" />;
  return <Paperclip size={size} aria-hidden="true" />;
}

export function EvidenceUploadPanel({
  files = [],
  onAddFiles,
  onRemoveFile,
  errorKey = '',
  errorParams = {},
  onSetError,
  uploadProgress = null,
  uploading = false,
  existingCount = 0,
  inputId = 'wizard-evidence-input',
}) {
  const { t } = useTranslation();
  const [config, setConfig] = useState(DEFAULT_EVIDENCE_CONFIG);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    let active = true;
    evidenceService
      .getConfig()
      .then((res) => {
        if (active && res?.data?.max_files) {
          setConfig(res.data);
        }
      })
      .catch(() => {
        // Retain safe default client rules when config endpoint is unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  const maxFiles = Number(config.max_files || DEFAULT_EVIDENCE_CONFIG.max_files);
  const remainingSlots = Math.max(0, maxFiles - existingCount - files.length);
  const maxByKind = config.max_size_mb_by_kind || DEFAULT_EVIDENCE_CONFIG.max_size_mb_by_kind;

  const processSelectedFiles = (fileList) => {
    const picked = Array.from(fileList || []);
    if (picked.length === 0) return;

    const effectiveConfig = {
      ...config,
      max_files: Math.max(0, maxFiles - existingCount),
    };
    const { accepted, errorKey: nextErr, errorParams: nextParams } = evidenceService.validateSelection(
      picked,
      files,
      effectiveConfig
    );
    if (nextErr) {
      onSetError?.(nextErr, nextParams || {});
      return;
    }

    onSetError?.('', {});
    onAddFiles?.(accepted);
  };

  const handleInputChange = (event) => {
    processSelectedFiles(event.target.files);
    if (event.target) {
      event.target.value = '';
    }
  };

  const handleDragOver = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(true);
  };

  const handleDragLeave = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    processSelectedFiles(event.dataTransfer?.files);
  };

  return (
    <div className="ev-panel">
      <div className="ev-privacy-note" role="note">
        <ShieldCheck size={20} color="var(--color-primary)" style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
        <div>
          <strong style={{ display: 'block', marginBottom: '2px' }}>{t('evidence.explicitChoiceTitle')}</strong>
          <span>{t('evidence.explicitChoiceBody')}</span>
        </div>
      </div>

      <div
        className={`ev-dropzone ${dragActive ? 'ev-dropzone--active' : ''}`}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        data-testid="evidence-dropzone"
      >
        <div className="ev-dropzone__icon">
          <UploadCloud size={26} aria-hidden="true" />
        </div>

        <div className="ev-dropzone__input-wrap">
          <label htmlFor={inputId} className="ui-field__label" style={{ justifyContent: 'center' }}>
            <Paperclip size={16} aria-hidden="true" />
            <span>{t('complaints.wizard.evidenceMediaLabel')}</span>
          </label>
          <p className="ev-dropzone__title">{t('evidence.dropzoneTitle')}</p>
          <p className="ev-dropzone__sub">{t('evidence.dropzoneSub')}</p>
          <input
            id={inputId}
            type="file"
            multiple
            className="ev-file-input"
            accept=".jpg,.jpeg,.png,.mp4,.mp3,.wav,.webm,.ogg,.m4a,image/jpeg,image/png,video/mp4,video/webm,audio/mpeg,audio/wav,audio/webm"
            onChange={handleInputChange}
            disabled={uploading || remainingSlots === 0}
          />
        </div>

        <div className="ev-limits-row">
          <span className="ev-limit-pill">
            <KindIcon kind="photo" size={14} />
            {t('evidence.limitPhoto', { mb: maxByKind.photo || 10 })}
          </span>
          <span className="ev-limit-pill">
            <KindIcon kind="video" size={14} />
            {t('evidence.limitVideo', { mb: maxByKind.video || 25 })}
          </span>
          <span className="ev-limit-pill">
            <KindIcon kind="audio" size={14} />
            {t('evidence.limitAudio', { mb: maxByKind.audio || 15 })}
          </span>
          <span className="ev-limit-pill">
            {t('evidence.slotsUsed', { used: existingCount + files.length, max: maxFiles })}
          </span>
        </div>

        <p className="ui-field__helper" style={{ margin: 0 }}>
          {t('complaints.wizard.evidenceMediaHelper')}
        </p>
      </div>

      {errorKey && (
        <p className="ui-field__error" role="alert">
          {t(errorKey, errorParams)}
        </p>
      )}

      {(uploading || (uploadProgress !== null && uploadProgress > 0)) && (
        <div className="ev-progress-box">
          <div className="ev-progress-header">
            <span>{t('evidence.uploadingLabel')}</span>
            <span>{Math.min(100, Math.max(0, uploadProgress || 0))}%</span>
          </div>
          <div
            className="ev-progress-track"
            role="progressbar"
            aria-label={t('evidence.uploadingLabel')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.max(0, uploadProgress || 0))}
          >
            <div
              className="ev-progress-fill"
              style={{ width: `${Math.min(100, Math.max(0, uploadProgress || 0))}%` }}
            />
          </div>
        </div>
      )}

      {files.length > 0 && (
        <div className="stack-sm">
          <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--color-primary)' }}>
            {t('complaints.evidenceSelectedCount', { count: files.length })}
          </strong>

          <ul className="ev-preview-grid">
            {files.map((item) => (
              <li key={item.id} className="ev-preview-card">
                <div className="ev-preview-media">
                  {item.kind === 'photo' && item.previewUrl ? (
                    <img src={item.previewUrl} alt={item.name} className="ev-preview-img" />
                  ) : item.kind === 'video' && item.previewUrl ? (
                    <video
                      src={item.previewUrl}
                      controls
                      preload="metadata"
                      playsInline
                      className="ev-preview-video"
                      aria-label={t('evidence.videoPreviewAria', { name: item.name })}
                    />
                  ) : item.kind === 'audio' && item.previewUrl ? (
                    <div className="ev-preview-audio-wrap">
                      <KindIcon kind="audio" size={24} />
                      <audio
                        src={item.previewUrl}
                        controls
                        preload="metadata"
                        className="ev-preview-audio"
                        aria-label={t('evidence.audioPreviewAria', { name: item.name })}
                      />
                    </div>
                  ) : (
                    <div className="stack-sm" style={{ alignItems: 'center', padding: 'var(--space-3)' }}>
                      <KindIcon kind={item.kind} size={26} />
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                        {t(`complaints.wizard.mediaKinds.${item.kind}`)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="ev-preview-meta">
                  <div>
                    <span className="ev-preview-name">{item.name}</span>
                    <span className="ev-preview-sub">
                      {t(`complaints.wizard.mediaKinds.${item.kind}`)} &bull;{' '}
                      {evidenceService.formatFileSize(item.size)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="ev-remove-btn"
                    onClick={() => onRemoveFile?.(item.id)}
                    disabled={uploading}
                    aria-label={`${t('complaints.removeFile')} ${item.name}`}
                  >
                    <X size={14} aria-hidden="true" />
                    <span>{t('complaints.removeFile')}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
