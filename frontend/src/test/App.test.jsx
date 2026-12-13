import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import App from '../App';

describe('Women Bus Rights Portal - Module 2 Homepage & Landing Page', () => {
  beforeEach(() => {
    localStorage.clear();
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () =>
          Promise.resolve({
            success: true,
            data: {
              has_data: true,
              total_complaints: 3,
              resolved_count: 1,
              active_count: 2,
              urgent_count: 1,
              routes_covered: 3,
            },
          }),
      })
    );
  });

  it('renders header navigation, hero copy, visuals, CTAs, and trust disclaimer', async () => {
    render(<App />);

    expect(await screen.findByText(/Documented Complaints/i)).toBeInTheDocument();
    expect(screen.getAllByText(/பெண்கள் பேருந்து உரிமை/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'About Us' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /Register Complaint/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /Track Complaint/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Awareness' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Contact' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Login' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Register' }).length).toBeGreaterThan(0);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /Every Stop Matters\. Every Woman Matters\./i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/A public-interest platform to report and document bus-service issues affecting women passengers\./i)
    ).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /Register a Complaint/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Track a Complaint/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Learn More/i })).toBeInTheDocument();

    expect(screen.getAllByText(/NOT an official government website/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Connecting Directly With Women Bus Passengers/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Privacy Policy/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Evidence Handling Policy/i })).toBeInTheDocument();
  });

  it('hides public statistics numbers when no live database data exists', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true, data: { has_data: false, total_complaints: 0 } }),
      })
    );

    render(<App />);
    expect(await screen.findByText(/No Live Statistics Displayed Yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/Documented Complaints/i)).not.toBeInTheDocument();
  });

  it('switches hero and sections to Tamil and toggles high contrast mode', async () => {
    render(<App />);
    await screen.findByText(/Documented Complaints/i);

    const langBtn = screen.getAllByRole('button', { name: /Switch language to Tamil/i })[0];
    fireEvent.click(langBtn);

    expect(document.documentElement.lang).toBe('ta');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /ஒவ்வொரு நிறுத்தமும் முக்கியம்\. ஒவ்வொரு பெண்ணும் முக்கியம்\./i,
      })
    ).toBeInTheDocument();

    const contrastBtn = screen.getByRole('button', { name: /அதிக மாறுபாடு/i });
    fireEvent.click(contrastBtn);
    expect(document.documentElement.getAttribute('data-contrast')).toBe('high');
  });
});
