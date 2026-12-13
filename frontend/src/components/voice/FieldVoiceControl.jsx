import { CheckCircle2, Mic, RotateCcw, Square, Trash2 } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import './FieldVoiceControl.css';

function formatDuration(ms) {
  if (!ms || ms < 250) return '';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function FieldVoiceControl({
  fieldId,
  fieldLabel,
  controller,
  hasValue = false,
  onEditFocus,
  children,
}) {
  const { language } = useTranslation();
  const isTa = language === 'ta';
  const state = controller?.fieldStates?.[fieldId] || { status: 'idle', interim: '', error: '', durationMs: 0 };
  const isListening = controller?.activeFieldId === fieldId && state.status === 'listening';
  const isProcessing = state.status === 'processing';
  const isCaptured = state.status === 'captured';
  const isError = state.status === 'error';
  const durationLabel = formatDuration(state.durationMs);

  const statusLabel = isListening
    ? isTa
      ? `கேட்கிறது...${durationLabel ? ` (${durationLabel})` : ''} — முடித்ததும் நிறுத்து அழுத்தவும்`
      : `Listening...${durationLabel ? ` (${durationLabel})` : ''} — Click Stop when finished`
    : isProcessing
    ? isTa
      ? 'பேச்சு செயலாக்கப்படுகிறது...'
      : 'Processing speech...'
    : isCaptured
    ? isTa
      ? 'குரல் வெற்றிகரமாகப் பதிவு செய்யப்பட்டது'
      : 'Voice captured successfully'
    : isError
    ? state.error || ''
    : isTa
    ? 'கேட்கத் தயாராக உள்ளது'
    : 'Ready to listen';

  return (
    <div className="fv-block" data-voice-field={fieldId}>
      <div className="fv-row">
        <div className="fv-input-slot">{children}</div>
        <div className="fv-actions">
          <button
            type="button"
            className={`fv-mic-btn ${isListening ? 'fv-mic-btn--listening' : ''}`}
            data-voice-mic={fieldId}
            onClick={() => controller?.startFieldListening(fieldId)}
            aria-label={isListening ? `Stop voice mic (${fieldId})` : `Voice mic (${fieldId})`}
            title={
              isListening
                ? isTa
                  ? `நிறுத்து: ${fieldLabel}`
                  : `Stop voice input for ${fieldLabel}`
                : `${isTa ? 'குரல் உள்ளீடு:' : 'Voice input:'} ${fieldLabel}`
            }
          >
            <Mic size={19} aria-hidden="true" />
          </button>

          {isListening && (
            <button
              type="button"
              className="fv-mini-btn fv-mini-btn--stop"
              onClick={() => controller?.stopAll()}
              aria-label={`Stop ${fieldId}`}
            >
              <Square size={13} aria-hidden="true" />
              <span>{isTa ? 'நிறுத்து' : 'Stop'}</span>
            </button>
          )}

          {(isCaptured || isError) && !isListening && (
            <button
              type="button"
              className="fv-mini-btn"
              onClick={() => controller?.repeatFieldListening(fieldId)}
              aria-label={`Repeat voice (${fieldId})`}
              title={isTa ? 'மீண்டும் பதிவு செய்' : 'Repeat recording'}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>{isTa ? 'மீண்டும்' : 'Repeat'}</span>
            </button>
          )}

          {hasValue && !isListening && (
            <button
              type="button"
              className="fv-mini-btn"
              onClick={() => controller?.clearFieldVoice(fieldId)}
              aria-label={`Clear (${fieldId})`}
              title={isTa ? 'உள்ளீட்டை அழி' : 'Clear input'}
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>{isTa ? 'அழி' : 'Clear'}</span>
            </button>
          )}
        </div>
      </div>

      {(isListening || isProcessing || isCaptured || (isError && statusLabel) || state.status === 'idle') && (
        <div
          className={`fv-status-bar fv-status-bar--${isError ? 'error' : isListening ? 'listening' : isProcessing ? 'processing' : isCaptured ? 'captured' : 'idle'}`}
          role={isError ? 'alert' : 'status'}
          aria-live="polite"
        >
          {isListening && (
            <span className="fv-wave" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
          )}
          {isCaptured && <CheckCircle2 size={15} aria-hidden="true" />}
          {isError && <strong>{isTa ? 'குரல் அறிதல் தோல்வி:' : 'Recognition failed:'}</strong>}
          <span>{statusLabel}</span>
          {state.interim && (
            <em style={{ opacity: 0.85 }}>&ldquo;{state.interim}&rdquo;</em>
          )}
          {isCaptured && typeof onEditFocus === 'function' && (
            <button
              type="button"
              className="fv-mini-btn"
              style={{ height: '24px', marginLeft: 'auto' }}
              onClick={onEditFocus}
            >
              {isTa ? 'திருத்து' : 'Edit'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
