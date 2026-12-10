'use client';

import { useEffect, useRef, useState } from 'react';

const LENGTH = 4;

/**
 * Four-digit code field. A single real input sits over the boxes so iOS/Android can offer
 * the SMS code above the keyboard (autocomplete="one-time-code") and pasting works.
 */
export default function OTPInput({
  value,
  onChange,
  onComplete,
  error,
  autoFocus = true,
  disabled = false,
}: {
  value: string;
  onChange: (val: string) => void;
  onComplete?: (code: string) => void;
  error?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => inputRef.current?.focus(), 250);
    return () => clearTimeout(t);
  }, [autoFocus]);

  const handle = (raw: string) => {
    const next = raw.replace(/\D/g, '').slice(0, LENGTH);
    onChange(next);
    if (next.length === LENGTH && next !== value) onComplete?.(next);
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative" dir="ltr" onClick={() => inputRef.current?.focus()}>
        <div className="flex gap-3" aria-hidden="true">
          {Array.from({ length: LENGTH }).map((_, i) => {
            const char = value[i] ?? '';
            const active = focused && (i === value.length || (i === LENGTH - 1 && value.length === LENGTH));
            return (
              <div
                key={i}
                className={`flex h-16 w-14 items-center justify-center rounded-2xl border bg-white text-[28px] font-semibold tabular-nums text-stone-900 transition-all duration-150 ${
                  error
                    ? 'border-red-300 ring-4 ring-red-500/10'
                    : active
                      ? 'border-champagne ring-4 ring-champagne/20'
                      : char
                        ? 'border-stone-900/20'
                        : 'border-stone-900/10'
                }`}
              >
                {char}
                {active && !char && <span className="h-7 w-[2px] animate-pulse rounded-full bg-champagne" />}
              </div>
            );
          })}
        </div>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => handle(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          maxLength={LENGTH}
          disabled={disabled}
          aria-label="קוד אימות בן 4 ספרות"
          aria-invalid={!!error}
          className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-0 outline-none"
        />
      </div>
      <p role="alert" className={`min-h-5 text-[14px] font-medium text-red-600 transition-opacity ${error ? 'opacity-100' : 'opacity-0'}`}>
        {error || '\u00a0'}
      </p>
    </div>
  );
}
