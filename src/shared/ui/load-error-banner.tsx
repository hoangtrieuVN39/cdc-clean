'use client';

import {COLOR} from '@/shared/ui/design-tokens';

interface LoadErrorBannerProps {
  message: string;
  retryLabel: string;
  onRetry: () => void;
  disabled?: boolean;
  className: string;
}

/** Shared retry banner for both initial-load and load-more failures. */
export function LoadErrorBanner({
  message,
  retryLabel,
  onRetry,
  disabled,
  className,
}: LoadErrorBannerProps) {
  return (
    <div
      role="alert"
      className={`flex items-center justify-between gap-2 bg-card px-3 py-2 ${className}`}
      style={{borderColor: COLOR.orange, color: COLOR.orange}}
    >
      <p className="text-sm">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        disabled={disabled}
        className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-60"
        style={{borderColor: COLOR.orange}}
      >
        {retryLabel}
      </button>
    </div>
  );
}
