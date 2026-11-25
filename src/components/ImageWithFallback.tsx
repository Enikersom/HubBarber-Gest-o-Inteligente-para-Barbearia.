import { useState } from 'react';
import { Scissors } from 'lucide-react';

interface ImageWithFallbackProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackLabel,
}: ImageWithFallbackProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900 border border-zinc-800 text-zinc-500 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Scissors className="w-5 h-5 text-amber-500/70 mb-1" />
        {fallbackLabel && (
          <span className="text-xs font-medium text-zinc-400 px-2 text-center truncate max-w-full">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
