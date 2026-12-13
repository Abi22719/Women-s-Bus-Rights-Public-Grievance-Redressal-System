import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Edit3, ShieldAlert } from 'lucide-react';
import { Alert, Button, Card, Dropdown, Input, StatusBadge } from '../ui';
import { COMPLAINT_CATEGORY_IDS } from '../../data/homepageContent';
import { useTranslation } from '../../i18n/useTranslation';
import { aiService } from '../../services/aiService';

export function AiClassificationCard({
  ai,
  trackingCode = null,
  canReview = false,
  onReviewed = null,
}) {
  const { t } = useTranslation();

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (ai) {
      setSelectedCategory(ai.final_category || ai.suggested_category || COMPLAINT_CATEGORY_IDS[0]);
      setRemarks(ai.review_remarks || '');
      setOverrideOpen(false);
      setErrorMsg('');
    }
  }, [ai]);

  if (!ai) {
    return null;
  }

  const confidencePct = Math.round((Number(ai.confidence_score) || 0) * 100);
  const keywords = Array.isArray(ai.extracted_keywords) ? ai.extracted_keywords : [];
  const decision = ai.human_decision || 'pending';
  const suggestedLabel = t(
    `categories.${ai.suggested_category}.title`,
    {},
    ai.suggested_category_label || ai.suggested_category
  );
  const finalLabel = t(
    `categories.${ai.final_category || ai.suggested_category}.title`,
    {},
    ai.final_category_label || suggestedLabel
  );

  const handleReviewSubmit = async (reviewDecision) => {
    if (!trackingCode) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await aiService.reviewComplaintAi(trackingCode, {
        decision: reviewDecision,
        final_category: reviewDecision === 'confirmed' ? ai.suggested_category : selectedCategory,
        remarks: remarks.trim(),
      });
      setOverrideOpen(false);
      await onReviewed?.();
    } catch (err) {
      setErrorMsg(err.message || t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const decisionLabel =
    decision === 'confirmed'
      ? t('aiReview.decisionConfirmed')
      : decision === 'overridden'
        ? t('aiReview.decisionOverridden', { category: finalLabel })
        : t('aiReview.decisionPending');

  return (
    <Card
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
          <Bot size={18} aria-hidden="true" />
          <span>{t('aiReview.cardTitle')}</span>
        </span>
      }
      subtitle={`${t('aiReview.modelLabel')}: ${ai.model_version || 'sklearn-tfidf-logreg-v1'}`}
      headerActions={<StatusBadge status={ai.suggested_priority || 'medium'} />}
    >
      <div className="stack-gap">
        {errorMsg && (
          <Alert variant="danger" title={t('common.error')}>
            {errorMsg}
          </Alert>
        )}

        <dl className="off-detail-kv">
          <div>
            <dt>{t('aiReview.suggestedCategoryLabel')}</dt>
            <dd>{suggestedLabel}</dd>
          </div>
          <div>
            <dt>{t('aiReview.confidenceLabel')}</dt>
            <dd>{confidencePct}%</dd>
          </div>
          <div>
            <dt>{t('aiReview.humanDecisionLabel')}</dt>
            <dd>
              <strong>{decisionLabel}</strong>
              {ai.reviewer_name && (
                <div className="muted-copy" style={{ fontSize: 'var(--text-xs)' }}>
                  {ai.reviewer_name}
                </div>
              )}
            </dd>
          </div>
        </dl>

        {ai.summary && (
          <div>
            <strong style={{ display: 'block', fontSize: 'var(--text-xs)', marginBottom: '0.2rem' }}>
              {t('aiReview.summaryLabel')}
            </strong>
            <p style={{ margin: 0, fontSize: 'var(--text-sm)', lineHeight: 1.5 }}>{ai.summary}</p>
          </div>
        )}

        {keywords.length > 0 && (
          <div>
            <strong style={{ display: 'block', fontSize: 'var(--text-xs)', marginBottom: '0.3rem' }}>
              {t('aiReview.keywordsLabel')}
            </strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {keywords.map((kw) => (
                <span key={kw} className="off-tag">
                  {kw}
                </span>
              ))}
            </div>
          </div>
        )}

        {ai.review_remarks && decision !== 'pending' && (
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
            <strong>{t('aiReview.reviewerRemarksLabel')}:</strong> {ai.review_remarks}
          </div>
        )}

        {canReview && trackingCode && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingTop: '0.35rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <Button
                type="button"
                size="sm"
                variant="primary"
                loading={submitting}
                onClick={() => handleReviewSubmit('confirmed')}
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>{t('aiReview.confirmBtn')}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={submitting}
                onClick={() => setOverrideOpen((prev) => !prev)}
              >
                <Edit3 size={14} aria-hidden="true" />
                <span>{t('aiReview.changeBtn')}</span>
              </Button>
            </div>

            {overrideOpen && (
              <div className="stack-sm" style={{ padding: '0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                <Dropdown
                  label={t('aiReview.overrideCategoryLabel')}
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  placeholder=""
                  options={COMPLAINT_CATEGORY_IDS.map((id) => ({
                    value: id,
                    label: t(`categories.${id}.title`),
                  }))}
                />
                <Input
                  label={t('aiReview.reviewerRemarksLabel')}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={t('aiReview.remarksPlaceholder')}
                />
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={submitting}
                    onClick={() => handleReviewSubmit('overridden')}
                  >
                    {t('aiReview.saveOverrideBtn')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <Alert variant="warning">
          <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '0.4rem', fontSize: 'var(--text-xs)' }}>
            <ShieldAlert size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{t('aiReview.safeguardNotice')}</span>
          </span>
        </Alert>
      </div>
    </Card>
  );
}
