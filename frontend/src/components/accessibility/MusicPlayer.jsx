import { useCallback, useEffect, useRef, useState } from 'react';
import { Square } from 'lucide-react';
import { useAccessibility } from '../../context/AccessibilityContext';
import { useTranslation } from '../../i18n/useTranslation';
import './MusicPlayer.css';

export const BACKGROUND_YOUTUBE_ID = 'UVgMRd76Bbo';
export const BACKGROUND_YOUTUBE_EMBED_SRC =
  `https://www.youtube.com/embed/${BACKGROUND_YOUTUBE_ID}` +
  `?enablejsapi=1&autoplay=1&loop=1&playlist=${BACKGROUND_YOUTUBE_ID}&controls=0&playsinline=1&rel=0&modestbranding=1`;

const STOPPED_STORAGE_KEY = 'wbr_bg_music_stopped';

function readStoppedFlag() {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(STOPPED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeStoppedFlag(val) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (val) {
        sessionStorage.setItem(STOPPED_STORAGE_KEY, 'true');
      } else {
        sessionStorage.removeItem(STOPPED_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function MusicPlayer({ videoId = BACKGROUND_YOUTUBE_ID }) {
  const { announce } = useAccessibility();
  const { t } = useTranslation();

  const iframeRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const explicitlyStoppedRef = useRef(readStoppedFlag());

  // status: 'starting' | 'playing' | 'blocked' | 'stopping' | 'stopped' | 'error'
  const [status, setStatus] = useState(explicitlyStoppedRef.current ? 'stopped' : 'starting');
  // Defer iframe mount briefly so React StrictMode double-mount never tears down an active audio subframe
  const [iframeReadyToMount, setIframeReadyToMount] = useState(false);

  const embedSrc =
    `https://www.youtube.com/embed/${videoId}` +
    `?enablejsapi=1&autoplay=1&loop=1&playlist=${videoId}&controls=0&playsinline=1&rel=0&modestbranding=1`;

  const sendYouTubeCommand = useCallback((func, args = []) => {
    const player = ytPlayerRef.current;
    if (player && typeof player[func] === 'function') {
      try {
        player[func](...args);
      } catch {
        // Fallback to postMessage below
      }
    }
    const win = iframeRef.current?.contentWindow;
    if (win && typeof win.postMessage === 'function') {
      win.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube.com');
    }
  }, []);

  const triggerPlayFromInteraction = useCallback(() => {
    if (explicitlyStoppedRef.current) return;
    sendYouTubeCommand('unMute');
    sendYouTubeCommand('playVideo');
    setStatus('playing');
  }, [sendYouTubeCommand]);

  useEffect(() => {
    if (explicitlyStoppedRef.current) return undefined;
    const mountTimer = setTimeout(() => {
      if (!explicitlyStoppedRef.current) {
        setIframeReadyToMount(true);
      }
    }, 80);
    return () => clearTimeout(mountTimer);
  }, []);

  useEffect(() => {
    if (!iframeReadyToMount || explicitlyStoppedRef.current) return undefined;

    let mounted = true;
    const initPlayer = () => {
      if (!mounted || explicitlyStoppedRef.current || !iframeRef.current) return;
      if (window.YT?.Player && !ytPlayerRef.current) {
        try {
          ytPlayerRef.current = new window.YT.Player(iframeRef.current, {
            events: {
              onReady: (evt) => {
                if (!mounted || explicitlyStoppedRef.current) return;
                try {
                  evt.target.unMute();
                  evt.target.playVideo();
                } catch {
                  // Ignore if browser blocks autoplay
                }
              },
              onStateChange: (evt) => {
                if (!mounted || explicitlyStoppedRef.current) return;
                if (evt.data === 1) {
                  setStatus('playing');
                }
              },
              onError: () => {
                if (!mounted || explicitlyStoppedRef.current) return;
                setStatus('error');
              },
            },
          });
        } catch {
          // postMessage control remains active
        }
      }
    };

    if (typeof window !== 'undefined') {
      if (window.YT?.Player) {
        initPlayer();
      } else {
        const prevReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (typeof prevReady === 'function') prevReady();
          initPlayer();
        };
        if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
          const tag = document.createElement('script');
          tag.src = 'https://www.youtube.com/iframe_api';
          tag.async = true;
          document.head.appendChild(tag);
        }
      }
    }

    const blockTimer = setTimeout(() => {
      if (!mounted || explicitlyStoppedRef.current) return;
      setStatus((prev) => (prev === 'starting' ? 'blocked' : prev));
    }, 1500);

    return () => {
      mounted = false;
      clearTimeout(blockTimer);
      sendYouTubeCommand('mute');
      sendYouTubeCommand('stopVideo');
      ytPlayerRef.current = null;
    };
  }, [iframeReadyToMount, embedSrc, sendYouTubeCommand]);

  useEffect(() => {
    if (explicitlyStoppedRef.current || typeof window === 'undefined') return undefined;

    const handleMessage = (event) => {
      if (event.origin !== 'https://www.youtube.com' && event.origin !== 'https://www.youtube-nocookie.com') {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'infoDelivery' && data?.info?.playerState === 1 && !explicitlyStoppedRef.current) {
          setStatus('playing');
        }
      } catch {
        // Ignore unrelated postMessage frames
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  useEffect(() => {
    if (status !== 'blocked' || explicitlyStoppedRef.current) return undefined;

    const handleFirstInteraction = () => {
      if (!explicitlyStoppedRef.current) {
        triggerPlayFromInteraction();
      }
    };

    window.addEventListener('pointerdown', handleFirstInteraction, { once: true });
    window.addEventListener('keydown', handleFirstInteraction, { once: true });

    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
  }, [status, triggerPlayFromInteraction]);

  const handleStopMusic = () => {
    explicitlyStoppedRef.current = true;
    writeStoppedFlag(true);
    // Mute and stop cleanly first so host browser clears audio state before iframe unmounts
    sendYouTubeCommand('mute');
    sendYouTubeCommand('stopVideo');
    setStatus('stopping');
    announce(t('musicPlayer.statusStopped'));
    setTimeout(() => {
      ytPlayerRef.current = null;
      setIframeReadyToMount(false);
      setStatus('stopped');
    }, 250);
  };

  if (status === 'stopped') {
    return null;
  }

  return (
    <aside className="mplayer-dock" aria-label={t('musicPlayer.regionLabel')}>
      {iframeReadyToMount && (
        <div className="mplayer-hidden-audio-engine" aria-hidden="true">
          <iframe
            ref={iframeRef}
            id="wbr-bg-youtube-audio"
            src={embedSrc}
            title={t('musicPlayer.regionLabel')}
            allow="autoplay; encrypted-media"
            tabIndex={-1}
          />
        </div>
      )}

      {status === 'playing' && (
        <button
          type="button"
          className="mplayer-stop-btn"
          onClick={handleStopMusic}
          aria-label={t('musicPlayer.stopMusicAria')}
        >
          <Square size={14} fill="currentColor" aria-hidden="true" />
          <span>{t('musicPlayer.stopMusicBtn')}</span>
        </button>
      )}

      {status === 'blocked' && (
        <button
          type="button"
          className="mplayer-interaction-prompt"
          onClick={triggerPlayFromInteraction}
          aria-label={t('musicPlayer.autoplayBlockedAria')}
        >
          <span>{t('musicPlayer.autoplayBlockedMsg')}</span>
        </button>
      )}

      {status === 'error' && (
        <p className="mplayer-error-note" role="status">
          {t('musicPlayer.statusError')}
        </p>
      )}
    </aside>
  );
}
