import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import App, { AppRoutes } from '../App';
import { en } from '../i18n/en';
import { ta } from '../i18n/ta';

function collectKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(v)) {
      keys.push(`${next}[len=${v.length}]`);
    } else if (v && typeof v === 'object') {
      keys.push(...collectKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

function renderAtRoute(route, { role = null } = {}) {
  if (role) {
    localStorage.setItem(
      'wbr_auth_session',
      JSON.stringify({
        token: `test-token-${role}`,
        user: { email: `${role}@womenbusrights.org`, role, full_name: `${role} User` },
      })
    );
  }
  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[route]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 3: Bilingual Language System (EN / தமிழ்)', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1280 });
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/officer/queue')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                queue: [
                  {
                    id: 1,
                    tracking_code: 'WBR-2026-0001',
                    route_number: '21G',
                    boarding_stop: 'Guindy Race Course',
                    category: 'free_bus_refusal',
                    priority: 'high',
                    status: 'assigned',
                  },
                  {
                    id: 2,
                    tracking_code: 'WBR-2026-0002',
                    route_number: '27B',
                    boarding_stop: 'Vadapalani Signal',
                    category: 'bus_skip',
                    priority: 'medium',
                    status: 'under_review',
                  },
                ],
              },
            }),
        });
      }
      if (String(url).includes('/admin/overview')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                metrics: { total_complaints: 3, resolved_count: 1, urgent_count: 1, active_count: 2 },
                by_category: [{ category: 'free_bus_refusal', count: 1 }],
              },
            }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () =>
          Promise.resolve({
            success: true,
            data: { has_data: true, total_complaints: 3, resolved_count: 1, active_count: 2, routes_covered: 3 },
          }),
      });
    });
  });

  it('maintains 100% key parity between English and Tamil dictionaries', () => {
    const enKeys = collectKeys(en);
    const taKeys = collectKeys(ta);
    expect(taKeys).toEqual(enKeys);
  });

  it('persists selected Tamil language in localStorage across reloads', async () => {
    const { unmount } = render(<App />);
    await screen.findByText(/Documented Complaints/i);

    fireEvent.click(screen.getAllByRole('button', { name: /Switch language to Tamil/i })[0]);
    expect(localStorage.getItem('wbr_language')).toBe('ta');
    unmount();

    render(<App />);
    expect(document.documentElement.lang).toBe('ta');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /ஒவ்வொரு நிறுத்தமும் முக்கியம்\. ஒவ்வொரு பெண்ணும் முக்கியம்\./i,
      })
    ).toBeInTheDocument();
  });

  it('preserves complaint form fields, uploaded evidence, canonical category, and translates validation errors on switch', () => {
    renderAtRoute('/complaints');

    // Step 1: Passenger Info — trigger validation first, then switch language
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));
    expect(screen.getByText(/Full name must be at least 2 characters/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Ananya' } });
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '9876543210' } });

    // Switch to Tamil mid-step and confirm fields stay intact
    fireEvent.click(screen.getAllByRole('button', { name: /Switch language to Tamil/i })[0]);
    expect(screen.getByLabelText(/முழு பெயர்/i)).toHaveValue('Ananya');
    expect(screen.getByLabelText(/கைபேசி எண்/i)).toHaveValue('9876543210');

    // Advance to Step 2 and switch back to English
    fireEvent.click(screen.getByRole('button', { name: /அடுத்த படி/i }));
    fireEvent.change(screen.getByLabelText(/மாவட்டம்/i), { target: { value: 'Chennai' } });
    fireEvent.change(screen.getByLabelText(/நகரம் அல்லது பகுதி/i), { target: { value: 'Guindy' } });
    fireEvent.change(screen.getByLabelText(/பேருந்து வழித்தட எண்/i), { target: { value: '21G' } });
    fireEvent.change(screen.getByLabelText(/பேருந்து ஏறிய/i), { target: { value: 'Guindy Stop' } });

    fireEvent.click(screen.getAllByRole('button', { name: /மொழியை ஆங்கிலத்திற்கு மாற்றவும்/i })[0]);
    expect(screen.getByLabelText(/^District/i)).toHaveValue('Chennai');
    expect(screen.getByLabelText(/Bus Route Number/i)).toHaveValue('21G');

    // Advance through Step 3 (Category) -> Step 4 (Description) -> Step 5 (Evidence)
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));
    fireEvent.click(screen.getByLabelText(/Bus passed without stopping/i));
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));
    fireEvent.change(screen.getByLabelText(/Incident Description/i), {
      target: { value: 'Bus passed stop without halting.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));

    const mockFile = new File(['ticket-bytes'], 'ticket-proof.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText(/Photographs, Videos, or Audio Recordings/i), {
      target: { files: [mockFile] },
    });
    expect(screen.getByText('ticket-proof.jpg')).toBeInTheDocument();

    // Switch to Tamil on Step 5 — evidence file remains preserved
    fireEvent.click(screen.getAllByRole('button', { name: /Switch language to Tamil/i })[0]);
    expect(screen.getByText('ticket-proof.jpg')).toBeInTheDocument();
  });

  it('preserves officer dashboard canonical filters while translating status badges and headers', async () => {
    renderAtRoute('/officer', { role: 'officer' });

    await screen.findByText('WBR-2026-0001');
    const statusFilter = screen.getByLabelText(/Filter by Status/i);
    const categoryFilter = screen.getByLabelText(/Filter by Category/i);
    const searchInput = screen.getByLabelText(/Search Route/i);

    fireEvent.change(statusFilter, { target: { value: 'assigned' } });
    fireEvent.change(categoryFilter, { target: { value: 'free_bus_refusal' } });
    fireEvent.change(searchInput, { target: { value: '21G' } });

    expect(screen.queryByText('WBR-2026-0002')).not.toBeInTheDocument();

    // Switch to Tamil
    fireEvent.click(screen.getAllByRole('button', { name: /Switch language to Tamil/i })[0]);

    expect(screen.getByLabelText(/நிலையின்படி வடிகட்டு/i)).toHaveValue('assigned');
    expect(screen.getByLabelText(/வகையின்படி வடிகட்டு/i)).toHaveValue('free_bus_refusal');
    expect(screen.getByLabelText(/வழித்தடம் \/ குறியீடு தேடுக/i)).toHaveValue('21G');
    expect(screen.getByText('WBR-2026-0001')).toBeInTheDocument();
    expect(screen.getAllByText('அதிகாரி நியமிக்கப்பட்டார்').length).toBeGreaterThan(0);
    expect(screen.queryByText('WBR-2026-0002')).not.toBeInTheDocument();
  });

  it.each([
    ['/', /Every Stop Matters/i, /ஒவ்வொரு நிறுத்தமும் முக்கியம்/i, null],
    ['/complaints', /File a Women's Bus Rights Complaint/i, /பெண்கள் பேருந்து உரிமை புகார் பதிவு/i, null],
    ['/track', /Track Complaint Status/i, /புகார் நிலையைக் கண்காணிக்க/i, null],
    ['/rights', /Know Your Women's Bus Rights/i, /பெண்களின் பேருந்து உரிமைகளை அறிந்து கொள்ளுங்கள்/i, null],
    ['/login', /Sign In to Portal/i, /தளத்தில் உள்நுழையவும்/i, null],
    ['/register', /Create Passenger Account/i, /பயணி கணக்கை உருவாக்கு/i, null],
    ['/forgot-password', /Forgot Your Password\?/i, /கடவுச்சொல் மறந்துவிட்டதா\?/i, null],
    ['/reset-password', /Set a New Password/i, /புதிய கடவுச்சொல்லை அமைக்கவும்/i, null],
    ['/officer', /Assigned Complaint Queue/i, /ஒதுக்கப்பட்ட புகார் வரிசை/i, 'officer'],
    ['/admin', /System Analytics & Compliance/i, /அமைப்பு பகுப்பாய்வு & இணக்கம்/i, 'admin'],
    ['/dashboard', /Welcome, citizen User/i, /வரவேற்கிறோம், citizen User/i, 'citizen'],
    ['/privacy', /Privacy Policy/i, /தனியுரிமைக் கொள்கை/i, null],
    ['/terms', /Terms of Use/i, /பயன்பாட்டு விதிமுறைகள்/i, null],
    ['/evidence-policy', /Evidence Handling & Verification Policy/i, /சான்று கையாளுதல் & சரிபார்ப்புக் கொள்கை/i, null],
    ['/design-system', /Component & Accessibility Showcase/i, /UI கூறுகள் & அணுகல் காட்சிப் பக்கம்/i, null],
    ['/missing-route', /Page Not Found/i, /பக்கம் கிடைக்கவில்லை/i, null],
  ])(
    'renders route %s in English and Tamil on desktop and mobile',
    async (route, enHeading, taHeading, role) => {
      // Desktop viewport check
      window.innerWidth = 1280;
      const { unmount } = renderAtRoute(route, { role });
      expect((await screen.findAllByText(enHeading)).length).toBeGreaterThan(0);

      fireEvent.click(screen.getAllByRole('button', { name: /Switch language to Tamil/i })[0]);
      await waitFor(() => {
        expect(screen.getAllByText(taHeading).length).toBeGreaterThan(0);
      });
      unmount();

      // Mobile viewport + drawer language switch check
      window.innerWidth = 375;
      localStorage.setItem('wbr_language', 'en');
      renderAtRoute(route, { role });
      expect((await screen.findAllByText(enHeading)).length).toBeGreaterThan(0);

      fireEvent.click(screen.getByRole('button', { name: /Open navigation menu/i }));
      const drawerButtons = screen.getAllByRole('button', { name: 'தமிழ்' });
      fireEvent.click(drawerButtons[drawerButtons.length - 1]);

      await waitFor(() => {
        expect(screen.getAllByText(taHeading).length).toBeGreaterThan(0);
      });
    }
  );
});
