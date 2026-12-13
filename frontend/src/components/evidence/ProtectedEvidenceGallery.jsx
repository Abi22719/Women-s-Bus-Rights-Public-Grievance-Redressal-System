import { useEffect, useRef, useState } from 'react';
import { Download, Eye, FileAudio, FileImage, FileText, FileVideo, ShieldCheck } from 'lucide-react';
import { Button } from '../ui';
import { useTranslation } from '../../i18n/useTranslation';
import { evidenceService } from '../../services/evidenceService';
import './EvidenceUploadPanel.css';

function SavedIcon({ kind, fileType }) {
  const mime = (fileType || '').toLowerCase();
  if (kind === 'photo' || mime.startsWith('image/')) return <FileImage size={16} color="var(--color-primary)" aria-hidden="true" />;
  if (kind === 'video' || mime.startsWith('video/')) return <FileVideo size={16} color="var(--color-primary)" aria-hidden="true" />;
  if (kind === 'audio' || mime.startsWith('audio/')) return <FileAudio size={16} color="var(--color-primary)" aria-hidden="true" />;
  return <FileText size={16} color="var(--color-primary)" aria-hidden="true" />;
}

export function ProtectedEvidenceGallery({ evidence = [], formatDateTime }) {
  const { t } = useTranslation();
  const [previewUrls, setPreviewUrls] = useState({});
  const urlsRef = useRef({});
  const [loadingId, setLoadingId] = useState(null);
  const [errorById, setErrorById] = useState({});

  useEffect(() => {
    urlsRef.current = previewUrls;
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      Object.values(urlsRef.current).forEach((url) => {
        if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(url);
        }
      });
    };
  }, []);

  const handleLoadPreview = async (ev) => {
    if (previewUrls[ev.id]) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrls[ev.id]);
      }
      setPreviewUrls((prev) => {
        const next = { ...prev };
        delete next[ev.id];
        return next;
      });
      return;
    }
    setLoadingId(ev.id);
    setErrorById((prev) => ({ ...prev, [ev.id]: '' }));
    try {
      const objUrl = await evidenceService.fetchProtectedMediaUrl(ev.id);
      setPreviewUrls((prev) => ({ ...prev, [ev.id]: objUrl }));
    } catch {
      setErrorById((prev) => ({ ...prev, [ev.id]: t('evidence.previewLoadError') }));
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <ul className="ev-saved-list">
      {evidence.map((ev) => {
        const kind = ev.media_kind || evidenceService.classifyKind({ name: ev.file_name, type: ev.file_type });
        const loadedUrl = previewUrls[ev.id];
        const canPreview = ev.has_file !== false;

        return (
          <li key={ev.id} className="ev-saved-item">
            <div className="ev-saved-header">
              <div className="stack-sm" style={{ gap: '2px' }}>
                <span className="cluster" style={{ gap: '6px' }}>
                  <SavedIcon kind={kind} fileType={ev.file_type} />
                  <strong>{ev.file_name}</strong>
                  {ev.scan_status === 'clean' && (
                    <span className="ev-scan-badge">
                      <ShieldCheck size={12} aria-hidden="true" />
                      {t('evidence.scanCleanBadge')}
                    </span>
                  )}
                </span>
                {ev.notes && (
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-secondary)' }}>{ev.notes}</span>
                )}
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                  {ev.file_type}
                  {ev.file_size_bytes ? ` • ${evidenceService.formatFileSize(ev.file_size_bytes)}` : ''}
                  {ev.uploaded_at && formatDateTime ? ` • ${formatDateTime(ev.uploaded_at)}` : ''}
                </span>
              </div>

              {canPreview && (
                <div className="cluster">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    leftIcon={<Eye size={14} />}
                    onClick={() => handleLoadPreview(ev)}
                    loading={loadingId === ev.id}
                  >
                    {loadedUrl ? t('evidence.hidePreviewBtn') : t('evidence.viewPreviewBtn')}
                  </Button>
                  {loadedUrl && (
                    <a href={loadedUrl} download={ev.file_name} style={{ textDecoration: 'none' }}>
                      <Button type="button" size="sm" variant="secondary" leftIcon={<Download size={14} />}>
                        {t('evidence.downloadBtn')}
                      </Button>
                    </a>
                  )}
                </div>
              )}
            </div>

            {errorById[ev.id] && (
              <p className="ui-field__error" role="alert">
                {errorById[ev.id]}
              </p>
            )}

            {loadedUrl && (
              <div className="ev-preview-media">
                {kind === 'photo' ? (
                  <img src={loadedUrl} alt={ev.file_name} className="ev-preview-img" />
                ) : kind === 'video' ? (
                  <video src={loadedUrl} controls preload="metadata" playsInline className="ev-preview-video" />
                ) : kind === 'audio' ? (
                  <div className="ev-preview-audio-wrap">
                    <audio src={loadedUrl} controls preload="metadata" className="ev-preview-audio" />
                  </div>
                ) : null}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
