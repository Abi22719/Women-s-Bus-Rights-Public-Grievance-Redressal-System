import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { EvidenceUploadPanel } from '../components/evidence/EvidenceUploadPanel';
import { AppRoutes } from '../App';
import { useState } from 'react';

function PanelHarness({ uploading = false, uploadProgress = null }) {
  const [files, setFiles] = useState([]);
  const [errKey, setErrKey] = useState('');
  const [errParams, setErrParams] = useState({});

  return (
    <EvidenceUploadPanel
      files={files}
      onAddFiles={(items) => setFiles((prev) => [...prev, ...items])}
      onRemoveFile={(id) => setFiles((prev) => prev.filter((f) => f.id !== id))}
      errorKey={errKey}
      errorParams={errParams}
      onSetError={(k, p) => {
        setErrKey(k);
        setErrParams(p || {});
      }}
      uploading={uploading}
      uploadProgress={uploadProgress}
    />
  );
}

function renderWithProviders(ui) {
  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 8: Photo, Video & Audio Evidence Upload', () => {
  beforeEach(() => {
    localStorage.clear();
    let seq = 0;
    global.URL.createObjectURL = vi.fn(() => `blob:mock-preview-${++seq}`);
    global.URL.revokeObjectURL = vi.fn();
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/evidence/config')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                max_files: 3,
                max_file_mb: 25,
                max_size_mb_by_kind: { photo: 10, video: 25, audio: 15 },
                allowed_extensions: ['jpg', 'jpeg', 'png', 'mp4', 'mp3', 'wav', 'webm'],
              },
            }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true, data: {} }),
      });
    });
  });

  it('shows explicit user choice notice, renders image/video/audio previews, supports drag-drop, validates, and removes attachments', async () => {
    renderWithProviders(<PanelHarness />);

    expect(screen.getByText(/Explicit User Attachment Only/i)).toBeInTheDocument();
    expect(screen.getByText(/never secretly records audio or video/i)).toBeInTheDocument();

    // Wait for config to load (3 max files)
    expect(await screen.findByText(/0 \/ 3 files attached/i)).toBeInTheDocument();

    // Reject unsupported executable file
    const badExe = new File(['MZ'], 'payload.exe', { type: 'application/x-msdownload' });
    fireEvent.change(screen.getByLabelText(/Photographs, Videos, or Audio Recordings/i), {
      target: { files: [badExe] },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/Unsupported file type/i);

    // Select photo + video via file input
    const photo = new File(['jpgdata'], 'stop-board.jpg', { type: 'image/jpeg' });
    const video = new File(['mp4data'], 'bus-skipped.mp4', { type: 'video/mp4' });
    fireEvent.change(screen.getByLabelText(/Photographs, Videos, or Audio Recordings/i), {
      target: { files: [photo, video] },
    });

    expect(screen.getByAltText('stop-board.jpg')).toBeInTheDocument();
    expect(screen.getByLabelText(/Video preview for bus-skipped\.mp4/i)).toBeInTheDocument();
    expect(screen.getByText(/2 \/ 3 files attached/i)).toBeInTheDocument();

    // Drag and drop WebM audio file on desktop
    const audio = new File(['webmdata'], 'passenger-note.webm', { type: 'audio/webm' });
    fireEvent.drop(screen.getByTestId('evidence-dropzone'), {
      dataTransfer: { files: [audio] },
    });
    expect(screen.getByLabelText(/Audio playback preview for passenger-note\.webm/i)).toBeInTheDocument();
    expect(screen.getByText(/3 \/ 3 files attached/i)).toBeInTheDocument();

    // Remove attachment before submission
    fireEvent.click(screen.getByRole('button', { name: /Remove bus-skipped\.mp4/i }));
    expect(screen.queryByText('bus-skipped.mp4')).not.toBeInTheDocument();
    expect(screen.getByText(/2 \/ 3 files attached/i)).toBeInTheDocument();
  });

  it('displays upload progress bar when uploading evidence during submission', async () => {
    renderWithProviders(<PanelHarness uploading={true} uploadProgress={64} />);

    const bar = await screen.findByRole('progressbar', { name: /Uploading evidence securely/i });
    expect(bar).toHaveAttribute('aria-valuenow', '64');
    expect(screen.getByText('64%')).toBeInTheDocument();
  });

  it('allows authenticated passenger detail view to load protected evidence preview safely', async () => {
    localStorage.setItem(
      'wbr_auth_session',
      JSON.stringify({
        token: 'passenger-tok',
        user: { id: 3, full_name: 'Ananya', role: 'citizen', preferred_language: 'en' },
      })
    );

    global.fetch = vi.fn((url) => {
      if (String(url).includes('/passenger/complaints/WBR-2026-00055')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                complaint: {
                  tracking_code: 'WBR-2026-00055',
                  route_number: '21G',
                  district: 'Chennai',
                  boarding_stop: 'Guindy',
                  incident_time: '2026-12-03T09:00:00',
                  category: 'bus_passed_without_stopping',
                  priority: 'medium',
                  status: 'submitted',
                  description: 'Evidence preview integration test.',
                },
                evidence: [
                  {
                    id: 12,
                    file_name: 'stop-photo.png',
                    file_type: 'image/png',
                    media_kind: 'photo',
                    file_size_bytes: 2048,
                    scan_status: 'clean',
                    has_file: true,
                    uploaded_at: '2026-12-03T09:05:00',
                  },
                ],
                timeline: [],
              },
            }),
        });
      }
      if (String(url).includes('/evidence/12/file')) {
        return Promise.resolve({
          ok: true,
          blob: () => Promise.resolve(new Blob(['pngdata'], { type: 'image/png' })),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true, data: {} }),
      });
    });

    render(
      <AccessibilityProvider>
        <ToastProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={['/dashboard/complaints/WBR-2026-00055']}>
              <AppRoutes />
            </MemoryRouter>
          </AuthProvider>
        </ToastProvider>
      </AccessibilityProvider>
    );

    expect(await screen.findByText('stop-photo.png')).toBeInTheDocument();
    expect(screen.getByText(/Verified & Scanned/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Preview \/ Play/i }));
    await waitFor(() => {
      expect(screen.getByAltText('stop-photo.png')).toBeInTheDocument();
    });
  });
});
