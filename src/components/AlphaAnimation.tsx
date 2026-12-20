import React, { useEffect, useRef, useState } from 'react';
import { IS_SAFARI_ALPHA } from '../utils/format';

// Exact 1:1 port of HugoGambling's 03_alpha_animation_loader.js
// Plays transparent /assets/animations/{name}.webm on Chromium/Firefox/Edge and blob-restarted animated .webp on Safari/iOS
const DURATIONS_MS: Record<string, number> = {
  Hold: 1500,
  Flying: 1500,
  Start: 1500,
  Explode: 1500,
  fire1: 4517,
  fire2: 4517,
  fire3: 4517,
  ice1: 4517,
  ice2: 4517,
  ice3: 4517,
};

const webpBlobCache = new Map<string, Promise<Blob | null>>();

function fetchWebpBlob(name: string): Promise<Blob | null> {
  let cached = webpBlobCache.get(name);
  if (!cached) {
    cached = fetch(`/assets/animations/${name}.webp`)
      .then((r) => (r.ok ? r.blob() : null))
      .catch(() => null);
    webpBlobCache.set(name, cached);
  }
  return cached;
}

export function preloadAlpha(names: string[]): void {
  if (!IS_SAFARI_ALPHA) return;
  for (const name of names) {
    fetchWebpBlob(name);
  }
}

interface AlphaAnimationProps {
  name: string;
  loop?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onEnded?: () => void;
}

export const AlphaAnimation: React.FC<AlphaAnimationProps> = ({
  name,
  loop = false,
  className,
  style,
  onEnded,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [safariUrl, setSafariUrl] = useState<string>('');
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  useEffect(() => {
    if (!IS_SAFARI_ALPHA) return;
    let cancelled = false;
    let objectUrl = '';
    let timer: ReturnType<typeof setTimeout> | null = null;

    fetchWebpBlob(name).then((blob) => {
      if (cancelled) return;
      if (blob) {
        objectUrl = URL.createObjectURL(blob);
        setSafariUrl(objectUrl);
      } else {
        setSafariUrl(`/assets/animations/${name}.webp`);
      }
      if (!loop) {
        timer = setTimeout(() => {
          if (!cancelled) onEndedRef.current?.();
        }, DURATIONS_MS[name] || 2000);
      }
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [name, loop]);

  useEffect(() => {
    if (!IS_SAFARI_ALPHA && videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  }, [name]);

  if (IS_SAFARI_ALPHA) {
    if (!safariUrl) return null;
    return (
      <img
        src={safariUrl}
        alt=""
        className={className}
        style={style}
        draggable={false}
      />
    );
  }

  return (
    <video
      ref={videoRef}
      key={name}
      src={`/assets/animations/${name}.webm`}
      autoPlay
      muted
      playsInline
      loop={loop}
      onEnded={() => onEndedRef.current?.()}
      className={className}
      style={style}
    />
  );
};
