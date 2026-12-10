'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

/* ------------------------------------------------------------------ *
 * Shared class tokens for the customer app
 * ------------------------------------------------------------------ */

/** Primary action: dark ink, full width, 56px tall (comfortable thumb target). */
export const BTN_PRIMARY =
  'flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-stone-900 px-6 text-[16px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(28,25,23,0.7)] transition-all duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-400 disabled:shadow-none';
/** Secondary action: outlined on white. */
export const BTN_SECONDARY =
  'flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-stone-900/10 bg-white px-5 text-[15px] font-semibold text-stone-800 transition-all duration-200 active:scale-[0.98] active:bg-stone-50';
/** Elevated white surface. */
export const CARD =
  'rounded-[1.375rem] border border-stone-900/[0.06] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04),0_12px_32px_-18px_rgba(28,25,23,0.18)]';
/** 16px text so iOS Safari does not zoom into focused inputs. */
export const FIELD =
  'h-14 w-full rounded-2xl border border-stone-900/10 bg-white px-4 text-[16px] text-stone-900 outline-none transition-all placeholder:text-stone-400 focus:border-champagne focus:ring-4 focus:ring-champagne/15';
export const FIELD_LABEL = 'mb-1.5 block text-[14px] font-medium text-stone-600';
export const EYEBROW = 'text-[12px] font-semibold text-champagne-ink';

/* ------------------------------------------------------------------ *
 * Formatting helpers
 * ------------------------------------------------------------------ */

const HE_LONG = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
const HE_MONTH_SHORT = new Intl.DateTimeFormat('he-IL', { month: 'short' });
const HE_WEEKDAY_SHORT = new Intl.DateTimeFormat('he-IL', { weekday: 'short' });

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** "יום שלישי, 15 בדצמבר" */
export const formatLongDate = (d: Date | string) => HE_LONG.format(typeof d === 'string' ? parseLocalDate(d) : d);
export const formatMonthShort = (d: Date | string) => HE_MONTH_SHORT.format(typeof d === 'string' ? parseLocalDate(d) : d);
export const formatWeekdayShort = (d: Date | string) => HE_WEEKDAY_SHORT.format(typeof d === 'string' ? parseLocalDate(d) : d);

export function formatPrice(price: string | number | undefined | null): string {
  const raw = String(price ?? '').trim();
  if (!raw) return '';
  return /^\d+(\.\d+)?$/.test(raw) ? `${raw} ₪` : raw;
}

export function formatDuration(minutes: number | undefined, fallback?: string | number): string {
  const m = Number(minutes);
  if (!m) {
    const raw = String(fallback ?? '').trim();
    return /^\d+$/.test(raw) ? `${raw} דק׳` : raw;
  }
  if (m < 60) return `${m} דק׳`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const hours = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
  return rest ? `${hours} ו-${rest} דק׳` : hours;
}

export const BUSINESS = {
  name: 'Adar Cosmetics',
  owner: "אדר אברג'ל מנצור",
  phone: '0508917748',
  phoneDisplay: '050-891-7748',
  whatsapp: 'https://wa.me/972508917748',
  address: 'מור 5, אור עקיבא',
  waze: 'https://waze.com/ul?q=' + encodeURIComponent('מור 5, אור עקיבא') + '&navigate=yes',
  instagram: 'https://www.instagram.com/adar_abergel_cosmetics/',
};

/** Downloads an .ics file; on iPhone this opens the "Add to Calendar" screen. */
export function addToCalendar(opts: { title: string; date: string; start: string; end: string; note?: string }) {
  const stamp = (date: string, time: string) => `${date.replace(/-/g, '')}T${time.slice(0, 5).replace(':', '')}00`;
  const esc = (s: string) => s.replace(/[\\,;]/g, m => `\\${m}`).replace(/\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Adar Cosmetics//Booking//HE',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${opts.date}-${opts.start.replace(':', '')}-adar@adar-cosmetics`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;TZID=Asia/Jerusalem:${stamp(opts.date, opts.start)}`,
    `DTEND;TZID=Asia/Jerusalem:${stamp(opts.date, opts.end)}`,
    `SUMMARY:${esc(opts.title)}`,
    `LOCATION:${esc(BUSINESS.address)}`,
    `DESCRIPTION:${esc(opts.note || `${BUSINESS.name} · ${BUSINESS.phoneDisplay}`)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(opts.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'adar-appointment.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ------------------------------------------------------------------ *
 * Bottom sheet (dialog on larger screens)
 * ------------------------------------------------------------------ */

let openSheets = 0;

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  dismissible = true,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  dismissible?: boolean;
  size?: 'md' | 'lg';
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const dismissRef = useRef(dismissible);

  useEffect(() => {
    closeRef.current = onClose;
    dismissRef.current = dismissible;
  });

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    openSheets += 1;
    document.body.style.overflow = 'hidden';
    const focusTimer = setTimeout(() => panelRef.current?.focus(), 30);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissRef.current) {
        e.stopPropagation();
        closeRef.current();
      }
      // Keep keyboard focus inside the sheet.
      if (e.key === 'Tab' && panelRef.current) {
        const nodes = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])'
        );
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      openSheets -= 1;
      if (openSheets <= 0) document.body.style.overflow = '';
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="anim-fade-in fixed inset-0 z-[300] flex items-end justify-center bg-stone-950/40 backdrop-blur-[2px] sm:items-center sm:p-6"
      onClick={() => dismissible && onClose()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`anim-sheet-up relative flex max-h-[92dvh] w-full flex-col rounded-t-[1.75rem] bg-ivory shadow-[0_-16px_48px_-12px_rgba(0,0,0,0.3)] outline-none sm:rounded-[1.75rem] ${size === 'lg' ? 'sm:max-w-lg' : 'sm:max-w-md'}`}
      >
        <div className="shrink-0 px-5 pt-2.5">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-stone-300/80 sm:hidden" aria-hidden="true" />
          {(title || dismissible) && (
            <div className="flex items-start justify-between gap-3 pb-3">
              <div className="min-w-0 pt-1">
                {title && <h2 id={titleId} className="text-[20px] font-bold leading-tight text-stone-900">{title}</h2>}
                {subtitle && <p className="mt-1 text-[14px] leading-relaxed text-stone-500">{subtitle}</p>}
              </div>
              {dismissible && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="סגירה"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-stone-900/[0.06] text-stone-600 transition-colors active:bg-stone-900/10"
                >
                  <X size={19} />
                </button>
              )}
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
        {footer ? (
          <div className="shrink-0 border-t border-stone-900/[0.06] bg-ivory px-5 pt-3" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
            {footer}
          </div>
        ) : (
          <div className="shrink-0" style={{ height: 'env(safe-area-inset-bottom)' }} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Toasts + confirm dialog
 * ------------------------------------------------------------------ */

type ToastKind = 'success' | 'error' | 'info';
type Toast = { id: number; kind: ToastKind; message: string };
type ConfirmOptions = { title: string; message?: string; confirmLabel?: string; cancelLabel?: string; destructive?: boolean };

const UIContext = createContext<{
  toast: (message: string, kind?: ToastKind) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
} | null>(null);

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside <UIProvider>');
  return ctx;
}

const TOAST_STYLE: Record<ToastKind, { icon: typeof Info; cls: string }> = {
  success: { icon: CheckCircle2, cls: 'text-emerald-600' },
  error: { icon: AlertCircle, cls: 'text-red-600' },
  info: { icon: Info, cls: 'text-champagne-deep' },
};

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);

  const toast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev.slice(-2), { id, kind, message }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), kind === 'error' ? 5200 : 3600);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>(resolve => setConfirmState({ ...opts, resolve })),
    []
  );

  const settle = (value: boolean) => {
    confirmState?.resolve(value);
    setConfirmState(null);
  };

  return (
    <UIContext.Provider value={{ toast, confirm }}>
      {children}

      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-0 z-[400] flex flex-col items-center gap-2 px-4"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
      >
        {toasts.map(t => {
          const { icon: Icon, cls } = TOAST_STYLE[t.kind];
          return (
            <div
              key={t.id}
              role={t.kind === 'error' ? 'alert' : 'status'}
              className="anim-toast-in pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-stone-900/[0.06] bg-white/95 px-4 py-3.5 text-[15px] leading-snug text-stone-800 shadow-[0_16px_40px_-16px_rgba(28,25,23,0.45)] backdrop-blur-xl"
            >
              <Icon size={20} className={`mt-px shrink-0 ${cls}`} />
              <span className="min-w-0 flex-1">{t.message}</span>
              <button
                type="button"
                aria-label="סגירת הודעה"
                onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}
                className="-m-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-400"
              >
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>

      <Sheet open={!!confirmState} onClose={() => settle(false)} title={confirmState?.title} subtitle={confirmState?.message}>
        <div className="flex flex-col gap-2 pt-2">
          <button
            type="button"
            onClick={() => settle(true)}
            className={`${BTN_PRIMARY} ${confirmState?.destructive ? '!bg-red-600 !shadow-[0_10px_24px_-12px_rgba(220,38,38,0.7)]' : ''}`}
          >
            {confirmState?.confirmLabel || 'אישור'}
          </button>
          <button type="button" onClick={() => settle(false)} className={BTN_SECONDARY}>
            {confirmState?.cancelLabel || 'חזרה'}
          </button>
        </div>
      </Sheet>
    </UIContext.Provider>
  );
}

/* ------------------------------------------------------------------ *
 * Small building blocks
 * ------------------------------------------------------------------ */

export function Spinner({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`animate-spin ${className}`} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

const STEP_LABELS = ['טיפול', 'מועד', 'פרטים', 'אימות'];

/** Progress indicator for the booking flow (1-based `current`). */
export function StepIndicator({ current }: { current: number }) {
  return (
    <nav aria-label="שלבי קביעת התור">
      <ol className="flex items-center gap-1.5">
        {STEP_LABELS.map((label, i) => {
          const n = i + 1;
          const state = n < current ? 'done' : n === current ? 'current' : 'todo';
          return (
            <li key={label} className="flex-1" aria-current={state === 'current' ? 'step' : undefined}>
              <div className={`h-1 rounded-full transition-colors duration-500 ${state === 'todo' ? 'bg-stone-900/[0.08]' : 'bg-champagne'}`} />
              <span
                className={`mt-1.5 block text-[12px] transition-colors ${
                  state === 'current' ? 'font-bold text-stone-900' : state === 'done' ? 'font-medium text-champagne-ink' : 'text-stone-400'
                }`}
              >
                {label}
                <span className="sr-only">{state === 'done' ? ' (הושלם)' : state === 'current' ? ' (שלב נוכחי)' : ''}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
