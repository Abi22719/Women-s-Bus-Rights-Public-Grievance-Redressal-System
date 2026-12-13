import { Check, Clock, XCircle } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import './TrackingTimeline.css';

const PIPELINE_STAGES = [
  { key: 'submitted', statuses: ['submitted'] },
  { key: 'received', statuses: ['received'] },
  { key: 'under_review', statuses: ['under_review'] },
  { key: 'assigned', statuses: ['assigned'] },
  { key: 'investigation', statuses: ['investigation', 'urgent'] },
  { key: 'action_taken', statuses: ['action_taken'] },
  { key: 'resolved_or_closed', statuses: ['resolved', 'closed'] },
];

function stageIndexForStatus(statusKey) {
  const normalized = String(statusKey || 'submitted').toLowerCase();
  const idx = PIPELINE_STAGES.findIndex((s) => s.statuses.includes(normalized));
  return idx >= 0 ? idx : 0;
}

export function TrackingTimeline({ status, history = [], rejectionReason = '', formatDateTime }) {
  const { t } = useTranslation();
  const normalized = String(status || 'submitted').toLowerCase();
  const isRejected = normalized === 'rejected';

  // Determine highest non-rejected workflow stage reached
  let activeStageIdx = stageIndexForStatus(normalized);
  if (isRejected) {
    const priorIndices = history
      .map((item) => item.new_status)
      .filter((s) => s && s.toLowerCase() !== 'rejected')
      .map((s) => stageIndexForStatus(s));
    activeStageIdx = priorIndices.length > 0 ? Math.max(...priorIndices) : 2;
  }

  const historyByStage = {};
  history.forEach((entry) => {
    const sIdx = stageIndexForStatus(entry.new_status);
    if (!isRejected || String(entry.new_status || '').toLowerCase() !== 'rejected') {
      historyByStage[sIdx] = entry;
    }
  });
  const rejectionEntry = [...history]
    .reverse()
    .find((entry) => String(entry.new_status || '').toLowerCase() === 'rejected');

  return (
    <ol className="trk-timeline" aria-label={t('track.timelineTitle')}>
      {PIPELINE_STAGES.map((stage, idx) => {
        const entry = historyByStage[idx];
        let state = 'pending';
        if (isRejected) {
          state = idx <= activeStageIdx ? 'done' : 'pending';
        } else if (idx < activeStageIdx || (idx === PIPELINE_STAGES.length - 1 && ['resolved', 'closed'].includes(normalized))) {
          state = 'done';
        } else if (idx === activeStageIdx) {
          state = 'current';
        }

        const stepNum = idx + 1;
        return (
          <li key={stage.key} className={`trk-step trk-step--${state}`}>
            <span className="trk-step__marker" aria-hidden="true">
              {state === 'done' ? (
                <Check size={16} />
              ) : state === 'current' ? (
                <Clock size={16} />
              ) : (
                stepNum
              )}
            </span>

            <div className="trk-step__body">
              <div className="trk-step__head">
                <span className="trk-step__title">
                  {stepNum}. {t(`track.stages.${stage.key}`)}
                </span>
                <span className="trk-step__state">{t(`track.stageStates.${state}`)}</span>
              </div>

              {entry?.created_at && (
                <span className="trk-step__time">
                  {formatDateTime ? formatDateTime(entry.created_at) : entry.created_at}
                </span>
              )}
              {entry?.remarks && <p className="trk-step__remark">{entry.remarks}</p>}
            </div>
          </li>
        );
      })}

      {isRejected && (
        <li className="trk-step trk-step--rejected">
          <span className="trk-step__marker" aria-hidden="true">
            <XCircle size={17} />
          </span>
          <div className="trk-step__body">
            <div className="trk-step__head">
              <span className="trk-step__title">{t('statuses.rejected')}</span>
              <span className="trk-step__state">{t('track.stageStates.rejected')}</span>
            </div>
            {rejectionEntry?.created_at && (
              <span className="trk-step__time">
                {formatDateTime ? formatDateTime(rejectionEntry.created_at) : rejectionEntry.created_at}
              </span>
            )}
            {(rejectionReason || rejectionEntry?.remarks) && (
              <p className="trk-step__remark">{rejectionReason || rejectionEntry?.remarks}</p>
            )}
          </div>
        </li>
      )}
    </ol>
  );
}
