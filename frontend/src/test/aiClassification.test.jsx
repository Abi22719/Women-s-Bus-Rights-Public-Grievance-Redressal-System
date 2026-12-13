import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { ToastProvider } from '../context/ToastContext';
import { AiClassificationCard } from '../components/ai/AiClassificationCard';
import { aiService } from '../services/aiService';

vi.mock('../services/aiService', () => ({
  aiService: {
    reviewComplaintAi: vi.fn(),
  },
}));

const sampleAi = {
  id: 5,
  suggested_category: 'refused_travel',
  suggested_category_label: 'Eligible woman passenger refused travel',
  suggested_priority: 'high',
  confidence_score: 0.89,
  language_detected: 'en',
  extracted_keywords: ['zero ticket', 'free bus', 'vidiyal'],
  summary: 'AI triage summary (Eligible woman passenger refused travel): Conductor denied zero ticket.',
  model_version: 'sklearn-tfidf-logreg-v1',
  final_category: 'refused_travel',
  human_decision: 'pending',
};

describe('Module 13 — AI Classification & Human Review UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    aiService.reviewComplaintAi.mockResolvedValue({ data: { tracking_code: 'WBR-2026-100999' } });
  });

  it('displays suggested category, confidence, summary, human reviewer controls, and non-proof safeguard disclaimer', async () => {
    const onReviewed = vi.fn();
    render(
      <MemoryRouter>
        <AccessibilityProvider>
          <ToastProvider>
            <AiClassificationCard
              ai={sampleAi}
              trackingCode="WBR-2026-100999"
              canReview
              onReviewed={onReviewed}
            />
          </ToastProvider>
        </AccessibilityProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Eligible woman passenger refused travel')).toBeInTheDocument();
    expect(screen.getByText('89%')).toBeInTheDocument();
    expect(screen.getByText(/AI triage summary/i)).toBeInTheDocument();
    expect(screen.getByText('Pending Human Review')).toBeInTheDocument();
    expect(screen.getByText(/never treated as proof that any person committed misconduct/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Category' }));
    await waitFor(() => {
      expect(aiService.reviewComplaintAi).toHaveBeenCalledWith('WBR-2026-100999', {
        decision: 'confirmed',
        final_category: 'refused_travel',
        remarks: '',
      });
      expect(onReviewed).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Change Category' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Reviewer Decision' }));
    await waitFor(() => {
      expect(aiService.reviewComplaintAi).toHaveBeenCalledWith(
        'WBR-2026-100999',
        expect.objectContaining({ decision: 'overridden' })
      );
    });
  });
});
