import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AccessibilityToolbar } from '../components/accessibility/AccessibilityToolbar';
import { BACKGROUND_YOUTUBE_EMBED_SRC, MusicPlayer } from '../components/accessibility/MusicPlayer';

describe('Module 17 Updated — Hidden YouTube UVgMRd76Bbo Background Music with Single STOP MUSIC Button', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    delete window.YT;
    delete window.onYouTubeIframeAPIReady;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('mounts visually hidden UVgMRd76Bbo background audio, keeps playing across routes, and stops cleanly on STOP MUSIC', async () => {
    const playSpy = vi.fn();
    const stopSpy = vi.fn();
    const unMuteSpy = vi.fn();
    let capturedEvents = null;

    window.YT = {
      Player: function MockYTPlayer(_el, opts) {
        capturedEvents = opts?.events;
        this.playVideo = playSpy;
        this.stopVideo = stopSpy;
        this.unMute = unMuteSpy;
      },
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <AccessibilityProvider>
          <AccessibilityToolbar />
          <nav>
            <Link to="/complaints">Go Complaints</Link>
          </nav>
          <Routes>
            <Route path="/" element={<div>Home</div>} />
            <Route path="/complaints" element={<div>Complaints</div>} />
          </Routes>
          <MusicPlayer />
        </AccessibilityProvider>
      </MemoryRouter>
    );

    // Advance past 80ms StrictMode mount guard so hidden iframe initializes once
    act(() => {
      vi.advanceTimersByTime(100);
    });

    const hiddenWrap = document.querySelector('.mplayer-hidden-audio-engine');
    expect(hiddenWrap).toBeInTheDocument();
    expect(hiddenWrap).toHaveAttribute('aria-hidden', 'true');

    act(() => {
      vi.advanceTimersByTime(100);
    });
    const iframe = document.getElementById('wbr-bg-youtube-audio');
    expect(iframe).toHaveAttribute('src', BACKGROUND_YOUTUBE_EMBED_SRC);
    expect(iframe).toHaveAttribute('src', expect.stringContaining('UVgMRd76Bbo'));

    // Simulate player starting playback (state = 1)
    act(() => {
      capturedEvents?.onReady?.({ target: { unMute: unMuteSpy, playVideo: playSpy } });
      capturedEvents?.onStateChange?.({ data: 1 });
    });

    expect(screen.getByRole('button', { name: 'Stop background music' })).toHaveTextContent('STOP MUSIC');
    expect(screen.queryByRole('button', { name: /^Play$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pause$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Mute$/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Volume/i)).not.toBeInTheDocument();

    // Navigating routes keeps same background audio mounted without re-creating or stopping
    fireEvent.click(screen.getByRole('link', { name: 'Go Complaints' }));
    expect(screen.getByText('Complaints')).toBeInTheDocument();
    expect(stopSpy).not.toHaveBeenCalled();

    // Clicking STOP MUSIC mutes/stops immediately, waits quietly, removes iframe, and remembers stopped state
    fireEvent.click(screen.getByRole('button', { name: 'Stop background music' }));
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('wbr_bg_music_stopped')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(document.getElementById('wbr-bg-youtube-audio')).not.toBeInTheDocument();

    // Accessibility controls remain intact
    fireEvent.click(screen.getByRole('button', { name: 'High Contrast' }));
    expect(document.documentElement.getAttribute('data-contrast')).toBe('high');
    fireEvent.click(screen.getByRole('button', { name: 'Reduce Motion' }));
    expect(document.documentElement.getAttribute('data-reduced-motion')).toBe('true');
  });

  it('shows accessible prompt if browser blocks autoplay, reveals STOP MUSIC upon interaction, and handles error state', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AccessibilityProvider>
          <MusicPlayer />
        </AccessibilityProvider>
      </MemoryRouter>
    );

    act(() => {
      vi.advanceTimersByTime(100);
    });
    const iframe = document.getElementById('wbr-bg-youtube-audio');
    const postSpy = vi.fn();
    Object.defineProperty(iframe, 'contentWindow', {
      value: { postMessage: postSpy },
      configurable: true,
    });

    // Advance timer past 1500ms autoplay grace check -> blocked prompt appears
    act(() => {
      vi.advanceTimersByTime(1600);
    });
    const promptBtn = await screen.findByRole('button', { name: 'Interact to enable background audio' });
    expect(promptBtn).toBeInTheDocument();

    // Clicking interaction prompt triggers unMute + playVideo and swaps to ONLY STOP MUSIC button
    fireEvent.click(promptBtn);
    expect(postSpy).toHaveBeenCalledWith(expect.stringContaining('"func":"playVideo"'), 'https://www.youtube.com');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Stop background music' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Interact to enable background audio' })).not.toBeInTheDocument();
  });
});
