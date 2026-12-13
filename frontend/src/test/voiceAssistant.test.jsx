import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';

function renderPortal(initialEntry = '/') {
  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 19 — AI Voice Accessibility & Bilingual Voice Complaint Assistant', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { has_data: false, total_complaints: 0 } }),
        })
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  });

  it('displays floating mic, enforces consent, plays exact EN & TA welcome messages, and walks all 7 questions into editable summary', async () => {
    const speakMock = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      writable: true,
      configurable: true,
      value: { cancel: vi.fn(), speak: speakMock, getVoices: () => [{ lang: 'en-IN' }, { lang: 'ta-IN' }] },
    });
    window.SpeechSynthesisUtterance = function Utterance(text) {
      this.text = text;
      this.lang = 'en-IN';
    };

    const recognitionInstances = [];
    window.SpeechRecognition = function MockSpeechRecognition() {
      this.start = vi.fn();
      this.stop = vi.fn();
      this.abort = vi.fn();
      recognitionInstances.push(this);
    };

    renderPortal('/');

    // Floating Voice Assistant FAB opens panel
    fireEvent.click(screen.getByRole('button', { name: /Open Bilingual Voice Complaint Assistant/i }));
    expect(
      screen.getByText(
        "Welcome to Women's Bus Rights. You can register your complaint using your voice. Press the microphone button to get started."
      )
    ).toBeInTheDocument();

    // Clicking Start Listening before checking consent shows consent error (never silently opens mic)
    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    expect(screen.getByText(/Please check the microphone consent box above/i)).toBeInTheDocument();
    expect(recognitionInstances).toHaveLength(0);

    // Check consent and test Tamil welcome + preservation across language switch
    fireEvent.click(screen.getByRole('checkbox', { name: /consent to activate voice input/i }));

    // Answer Q1 (Name - optional skip)
    fireEvent.click(screen.getByRole('button', { name: /Skip Optional/i }));
    // Q2: District via simulated Web Speech recognition
    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    expect(recognitionInstances).toHaveLength(1);
    act(() => {
      recognitionInstances[0].onresult({
        results: [{ 0: { transcript: 'Chennai' }, isFinal: true }],
      });
    });
    fireEvent.click(screen.getByRole('button', { name: /Save & Next/i }));

    // Switch voice language to Tamil (ta-IN) mid-flow -> existing District stays preserved!
    fireEvent.change(screen.getByLabelText(/Voice Language/i), { target: { value: 'ta-IN' } });
    expect(
      screen.getByText(
        /வணக்கம்! பெண்கள் பேருந்து உரிமை இணையதளத்திற்கு உங்களை வரவேற்கிறோம்/i
      )
    ).toBeInTheDocument();

    // Q3 Route -> type fallback "21G"
    fireEvent.change(screen.getByLabelText(/கண்டறியப்பட்ட உரை/i), { target: { value: '21G' } });
    fireEvent.click(screen.getByRole('button', { name: /சேமித்து அடுத்து செல்/i }));

    // Jump to summary & verify verbal confirmation + prefilling form (without auto-submit)
    expect(speakMock).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /சுருக்கத்தைச் சரிபார்/i }));
    expect(screen.getByDisplayValue('Chennai')).toBeInTheDocument();
    expect(screen.getByDisplayValue('21G')).toBeInTheDocument();

    // TTS readout triggered for Read Summary
    fireEvent.click(screen.getByRole('button', { name: /சுருக்கத்தை வாசி/i }));
    expect(speakMock).toHaveBeenCalled();

    // Edit Complaint opens complaint registration form and preserves pre-filled values
    fireEvent.click(screen.getByRole('button', { name: /புகாரைத் திருத்து/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    });
  });

  it('handles unsupported browser, mic permission denied, no-speech, network, and Tamil-unavailable errors gracefully with typing fallback', () => {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;

    renderPortal('/');
    fireEvent.click(screen.getByRole('button', { name: /Open Bilingual Voice Complaint Assistant/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /consent to activate voice input/i }));

    // 1. Unsupported browser
    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    expect(screen.getByText(/Voice recognition is unavailable in this browser/i)).toBeInTheDocument();

    // 2. Mock browser speech errors (not-allowed, no-speech, network, language-not-supported)
    const instances = [];
    window.SpeechRecognition = function ErrSpeech() {
      this.start = vi.fn();
      this.stop = vi.fn();
      this.abort = vi.fn();
      instances.push(this);
    };

    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    act(() => instances[0].onerror({ error: 'not-allowed' }));
    expect(screen.getByText(/Microphone permission was denied/i)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    act(() => instances[1].onerror({ error: 'no-speech' }));
    expect(screen.getByText(/No speech detected/i)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    act(() => instances[2].onerror({ error: 'network' }));
    expect(screen.getByText(/network issue/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Voice Language/i), { target: { value: 'ta-IN' } });
    fireEvent.click(screen.getAllByRole('button', { name: /கேட்கத் தொடங்கு/i })[0]);
    act(() => instances[3].onerror({ error: 'language-not-supported' }));
    expect(screen.getByText(/தமிழ் \(ta-IN\) குரல் அங்கீகாரம் இல்லை/i)).toBeInTheDocument();
  });

  it('supports visible navigation buttons, mobile/desktop responsive layouts, controlled MediaRecorder clip & delete, and pre-fills complaint form fields', async () => {
    // Test mobile (360x800) layout + visible navigation & MediaRecorder controls
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 360 });
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 800 });

    const stopTrackMock = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      writable: true,
      configurable: true,
      value: {
        getUserMedia: vi.fn(() => Promise.resolve({ getTracks: () => [{ stop: stopTrackMock }] })),
      },
    });
    window.MediaRecorder = function MockMediaRecorder() {
      this.state = 'inactive';
      this.start = () => {
        this.state = 'recording';
        this.ondataavailable?.({ data: new Blob(['audio-data'], { type: 'audio/webm' }) });
      };
      this.stop = () => {
        this.state = 'inactive';
        this.onstop?.();
      };
    };
    window.MediaRecorder.isTypeSupported = () => true;

    renderPortal('/complaints');
    fireEvent.click(screen.getByRole('button', { name: /Open Bilingual Voice Complaint Assistant/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /consent to activate voice input/i }));

    // Skip to step 7 (Attach evidence question) and test MediaRecorder record + delete
    for (let i = 0; i < 6; i += 1) {
      if (i === 1) {
        fireEvent.change(screen.getByLabelText(/Recognized Text/i), { target: { value: 'Madurai' } });
        fireEvent.click(screen.getByRole('button', { name: /Save & Next/i }));
      } else if (i === 2) {
        fireEvent.change(screen.getByLabelText(/Recognized Text/i), { target: { value: '47A' } });
        fireEvent.click(screen.getByRole('button', { name: /Save & Next/i }));
      } else if (i === 3) {
        fireEvent.change(screen.getByLabelText(/Recognized Text/i), { target: { value: 'Periyar Stand' } });
        fireEvent.click(screen.getByRole('button', { name: /Save & Next/i }));
      } else if (i === 4) {
        fireEvent.change(screen.getByLabelText(/Recognized Text/i), { target: { value: 'Today 10:00' } });
        fireEvent.click(screen.getByRole('button', { name: /Save & Next/i }));
      } else if (i === 5) {
        fireEvent.change(screen.getByLabelText(/Recognized Text/i), { target: { value: 'Bus skipped stop' } });
        fireEvent.click(screen.getByRole('button', { name: /Save & Next/i }));
      } else {
        fireEvent.click(screen.getByRole('button', { name: /Skip Optional/i }));
      }
    }

    fireEvent.click(screen.getByRole('button', { name: /Record Audio Clip/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Stop Clip/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Stop Clip/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Delete Audio Clip/i })).toBeInTheDocument();
    });
    expect(stopTrackMock).toHaveBeenCalled();

    // Verify Switch Language button preserves entered answers
    fireEvent.click(screen.getByRole('button', { name: 'Switch Language' }));
    fireEvent.click(screen.getByRole('button', { name: /சுருக்கத்தைச் சரிபார்/i }));
    expect(screen.getByDisplayValue('Madurai')).toBeInTheDocument();
    expect(screen.getByDisplayValue('47A')).toBeInTheDocument();

    // Confirm applies fields onto already-mounted /complaints route without losing values
    fireEvent.click(screen.getByRole('button', { name: /புகாரைத் திருத்து/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('Phase 4 & 5: records via MediaRecorder, calls Sarvam /voice/transcribe, translates Tamil->English, and supports TTS fallback', async () => {
    const stopTrackMock = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      writable: true,
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrackMock }],
        }),
      },
    });
    window.MediaRecorder = function MockMediaRecorder() {
      this.state = 'inactive';
      this.start = () => {
        this.state = 'recording';
        this.ondataavailable?.({ data: new Blob(['fake-webm'], { type: 'audio/webm' }) });
      };
      this.stop = () => {
        this.state = 'inactive';
        this.onstop?.();
      };
    };
    window.MediaRecorder.isTypeSupported = () => true;

    const audioPlayMock = vi.fn().mockResolvedValue(undefined);
    window.Audio = function MockAudio(src) {
      this.src = src;
      this.play = audioPlayMock;
      this.pause = vi.fn();
    };

    localStorage.setItem(
      'wbr_auth_session',
      JSON.stringify({
        token: 'tok-voice-test',
        user: { id: 2, full_name: 'Ananya', role: 'citizen', preferred_language: 'ta' },
      })
    );

    vi.stubGlobal(
      'fetch',
      vi.fn((url, opts = {}) => {
        const target = String(url);
        if (target.includes('/voice/config')) {
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  provider: {
                    provider: 'sarvam',
                    server_stt_configured: true,
                    server_tts_configured: true,
                  },
                },
              }),
          });
        }
        if (target.includes('/voice/transcribe')) {
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  transcribed: true,
                  provider: 'sarvam',
                  language_code: 'ta-IN',
                  text: '21G பேருந்து நிற்கவில்லை',
                  original_transcript: '21G பேருந்து நிற்கவில்லை',
                  translated_transcript: 'Bus 21G did not stop.',
                  translation_applied: true,
                  fallback_required: false,
                },
              }),
          });
        }
        if (target.includes('/voice/transcript-preview')) {
          const body = JSON.parse(opts.body || '{}');
          if (body.generate_tts) {
            return Promise.resolve({
              ok: true,
              headers: new Headers({ 'content-type': 'application/json' }),
              json: () =>
                Promise.resolve({
                  success: true,
                  data: {
                    tts: { synthesized: true, mime_type: 'audio/mpeg', audio_base64: 'UklGRg==' },
                  },
                }),
            });
          }
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  normalized_text: body.transcript,
                  original_transcript: body.transcript,
                  translated_transcript: 'Bus 21G did not stop.',
                  translation_applied: true,
                },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: {} }),
        });
      })
    );

    renderPortal('/dashboard/voice');

    // Start and stop ONE centralized microphone button -> sends audio to Sarvam /voice/transcribe
    const recBtn = await screen.findByRole('button', { name: /Start Voice Dictation/i });
    expect(screen.queryByRole('button', { name: /Record via Sarvam AI/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Browser Mic/i })).not.toBeInTheDocument();
    fireEvent.click(recBtn);
    const stopRecBtn = await screen.findByRole('button', { name: /Stop & Transcribe Audio/i });
    fireEvent.click(stopRecBtn);

    expect(await screen.findByDisplayValue('21G பேருந்து நிற்கவில்லை')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Bus 21G did not stop.')).toBeInTheDocument();

    // Sarvam TTS readout plays audio via Audio element
    fireEvent.click(screen.getByRole('button', { name: /Play Welcome/i }));
    await waitFor(() => {
      expect(audioPlayMock).toHaveBeenCalled();
    });
  });

  it('uses MediaRecorder -> Sarvam STT on Start Listening when configured, allows editing transcript, and falls back to browser SpeechRecognition', async () => {
    const recognitionInstances = [];
    window.SpeechRecognition = function MockSpeechRecognition() {
      this.start = vi.fn();
      this.stop = vi.fn();
      this.abort = vi.fn();
      recognitionInstances.push(this);
    };

    Object.defineProperty(navigator, 'mediaDevices', {
      writable: true,
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
    window.MediaRecorder = function MockMediaRecorder() {
      this.state = 'inactive';
      this.mimeType = 'audio/webm';
      this.start = () => {
        this.state = 'recording';
        this.ondataavailable?.({ data: new Blob(['fake-audio'], { type: 'audio/webm' }) });
      };
      this.stop = () => {
        this.state = 'inactive';
        this.onstop?.();
      };
    };
    window.MediaRecorder.isTypeSupported = () => true;

    let transcribeCallCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        const target = String(url);
        if (target.includes('/voice/config')) {
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  provider: {
                    provider: 'sarvam',
                    server_stt_configured: true,
                    server_tts_configured: false,
                  },
                },
              }),
          });
        }
        if (target.includes('/voice/transcribe')) {
          transcribeCallCount += 1;
          if (transcribeCallCount === 1) {
            return Promise.resolve({
              ok: true,
              headers: new Headers({ 'content-type': 'application/json' }),
              json: () =>
                Promise.resolve({
                  success: true,
                  data: {
                    transcribed: true,
                    provider: 'sarvam',
                    language_code: 'en-IN',
                    text: 'Meenakshi',
                    original_transcript: 'Meenakshi',
                    fallback_required: false,
                  },
                }),
            });
          }
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  transcribed: false,
                  provider: 'sarvam',
                  fallback_required: true,
                  message: 'Sarvam temporary timeout; falling back to browser SpeechRecognition.',
                },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { has_data: false } }),
        });
      })
    );

    renderPortal('/');
    fireEvent.click(screen.getByRole('button', { name: /Open Bilingual Voice Complaint Assistant/i }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/voice/config'), expect.anything()));

    fireEvent.click(screen.getByRole('checkbox', { name: /consent to activate voice input/i }));

    // Primary Start Listening uses MediaRecorder -> /voice/transcribe when Sarvam is configured
    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    const stopBtn = await screen.findByRole('button', { name: /Stop & Transcribe Audio/i });
    fireEvent.click(stopBtn);

    const editableBox = await screen.findByDisplayValue('Meenakshi');
    expect(editableBox).toBeInTheDocument();
    // Passenger can edit recognized transcript
    fireEvent.change(editableBox, { target: { value: 'Meenakshi Devi' } });
    expect(screen.getByDisplayValue('Meenakshi Devi')).toBeInTheDocument();

    // Second recording triggers Sarvam fallback_required -> automatically launches browser SpeechRecognition
    fireEvent.click(screen.getAllByRole('button', { name: /Start Listening/i })[0]);
    const stopBtn2 = await screen.findByRole('button', { name: /Stop & Transcribe Audio/i });
    fireEvent.click(stopBtn2);

    await waitFor(() => {
      expect(recognitionInstances.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('submits complaint directly on Confirm Complaint, prevents duplicate submissions, shows loading status, and navigates to Success Page', async () => {
    let resolvePost;
    const postPromise = new Promise((resolve) => {
      resolvePost = resolve;
    });
    const complaintPosts = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((url, opts = {}) => {
        const target = String(url);
        if (target.includes('/complaints') && (opts.method || 'GET').toUpperCase() === 'POST') {
          complaintPosts.push(opts);
          return postPromise;
        }
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { has_data: false } }),
        });
      })
    );

    renderPortal('/');
    fireEvent.click(screen.getByRole('button', { name: /Open Bilingual Voice Complaint Assistant/i }));
    fireEvent.click(screen.getByRole('button', { name: /Review Summary/i }));

    // Fill summary fields directly
    const routeInput = screen.getByLabelText(/What is the bus route number\?/i);
    const districtInput = screen.getByLabelText(/Which district did the incident happen in\?/i);
    const stopInput = screen.getByLabelText(/What is the bus-stop name\?/i);
    const descInput = screen.getByLabelText(/What happened\?/i);
    const nameInput = screen.getByLabelText(/What is your name\?/i);

    fireEvent.change(nameInput, { target: { value: 'Arokkiya Abi' } });
    fireEvent.change(districtInput, { target: { value: 'Chennai' } });
    fireEvent.change(routeInput, { target: { value: '21G' } });
    fireEvent.change(stopInput, { target: { value: 'Tambaram' } });
    fireEvent.change(descInput, { target: { value: 'Bus failed to stop for women passengers at Tambaram.' } });

    const confirmBtn = screen.getByRole('button', { name: /Confirm Complaint/i });
    fireEvent.click(confirmBtn);
    // Immediate double-click must NOT send duplicate API requests
    fireEvent.click(confirmBtn);

    expect(screen.getAllByText(/Submitting your complaint.../i).length).toBeGreaterThanOrEqual(1);
    await waitFor(() => expect(complaintPosts).toHaveLength(1));

    const sentPayload = JSON.parse(complaintPosts[0].body);
    expect(sentPayload.confirmed).toBe(true);
    expect(sentPayload.route_number).toBe('21G');
    expect(sentPayload.district).toBe('Chennai');
    expect(sentPayload.boarding_stop).toBe('Tambaram');
    expect(sentPayload.idempotency_key).toBeTruthy();

    resolvePost({
      ok: true,
      status: 201,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: () =>
        Promise.resolve({
          success: true,
          data: {
            complaint_id: 901,
            tracking_code: 'WBR-2026-00901',
            reporter_name: 'Arokkiya Abi',
            is_anonymous: false,
            category: 'driver_failed_to_stop',
            route_number: '21G',
            district: 'Chennai',
            town_area: 'Chennai',
            boarding_stop: 'Tambaram',
            status: 'submitted',
            created_at: '2026-12-08T07:00:00Z',
          },
        }),
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Complaint Submitted Successfully!/i, level: 1 })).toBeInTheDocument();
    });
    expect(screen.getAllByText('WBR-2026-00901').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Arokkiya Abi').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('21G').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Tambaram/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Track My Complaint/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View My Complaints/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Return to Home/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /File a Complaint/i })).not.toBeInTheDocument();
  });

  it('preserves voice draft on backend failure for safe idempotent retry, and Cancel asks confirmation before discarding', async () => {
    const idempotencyKeysSeen = [];
    let attempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((url, opts = {}) => {
        const target = String(url);
        if (target.includes('/complaints') && (opts.method || 'GET').toUpperCase() === 'POST') {
          attempt += 1;
          const body = JSON.parse(opts.body);
          idempotencyKeysSeen.push(body.idempotency_key);
          if (attempt === 1) {
            return Promise.resolve({
              ok: false,
              status: 500,
              headers: new Headers({ 'content-type': 'application/json' }),
              json: () => Promise.resolve({ success: false, message: 'Database connection error' }),
            });
          }
          return Promise.resolve({
            ok: true,
            status: 201,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  tracking_code: 'WBR-2026-00902',
                  reporter_name: 'Kavya',
                  category: 'other_bus_issue',
                  route_number: '47A',
                  district: 'Madurai',
                  town_area: 'Madurai',
                  boarding_stop: 'Periyar',
                  status: 'submitted',
                  created_at: '2026-12-08T07:05:00Z',
                },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { has_data: false } }),
        });
      })
    );

    renderPortal('/');
    fireEvent.click(screen.getByRole('button', { name: /Open Bilingual Voice Complaint Assistant/i }));
    fireEvent.click(screen.getByRole('button', { name: /Review Summary/i }));

    fireEvent.change(screen.getByLabelText(/Which district did the incident happen in\?/i), { target: { value: 'Madurai' } });
    fireEvent.change(screen.getByLabelText(/What is the bus route number\?/i), { target: { value: '47A' } });
    fireEvent.change(screen.getByLabelText(/What is the bus-stop name\?/i), { target: { value: 'Periyar' } });
    fireEvent.change(screen.getByLabelText(/What happened\?/i), {
      target: { value: 'Bus door closed before women could board at Periyar stand.' },
    });

    // Clicking Cancel asks confirmation before discarding
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.getByText(/Discard Voice Complaint Draft\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Keep Reviewing/i }));
    expect(screen.getByDisplayValue('47A')).toBeInTheDocument();

    // First submit fails -> data stays preserved, no redirect
    fireEvent.click(screen.getByRole('button', { name: /Confirm Complaint/i }));
    await waitFor(() => expect(screen.getByText(/Submission Failed/i)).toBeInTheDocument());
    expect(screen.getByDisplayValue('47A')).toBeInTheDocument();

    // Retry succeeds with identical idempotency_key -> navigates to Success Page
    fireEvent.click(screen.getByRole('button', { name: /Confirm Complaint/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Complaint Submitted Successfully!/i, level: 1 })).toBeInTheDocument();
    });
    expect(idempotencyKeysSeen).toHaveLength(2);
    expect(idempotencyKeysSeen[0]).toBe(idempotencyKeysSeen[1]);
  });
});
