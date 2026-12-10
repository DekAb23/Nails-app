'use client';

import { useState, useEffect, useMemo, useCallback, useRef, Fragment } from 'react';
import { DayPicker } from 'react-day-picker';
import { he } from 'date-fns/locale';
import 'react-day-picker/dist/style.css';
import {
  Calendar as CalendarIcon, Users, Clock, Phone,
  MessageCircle, Trash2, LogOut, History, Sliders, AlertTriangle, X, Lock,
  Star, Heart, Search, Sparkles, Edit3, Plus, Bell, CheckCircle2,
  Loader2, CalendarDays, Inbox, CheckCheck, BarChart3, LayoutGrid, RefreshCw,
  ChevronDown, Coffee, ChevronRight, ChevronLeft, CalendarRange, Pencil, Moon, Sun, Mail, Eye, EyeOff, BellOff, Share, SquarePlus, Smartphone, type LucideIcon
} from 'lucide-react';
import { supabase, Booking, BlockedDate, DailySchedule, Service, logActivity } from '@/lib/supabase';
import { isSlotFree, keepBookingIfFirst } from '@/lib/bookingGuard';
import { fetchWeeklyHours, saveWeeklyHours, weekdayOf, FALLBACK_WEEKLY_HOURS, WEEKDAY_NAMES, WEEKDAY_LETTERS, WeeklyHours } from '@/lib/businessHours';
import { Session } from '@supabase/supabase-js';
import { v4 as uuidv4 } from 'uuid';

/* ------------------------------------------------------------------ *
 * Design tokens
 * ------------------------------------------------------------------ */

const GOLD = '#C29B76';
const GOLD_DEEP = '#A57E5C';
const ADMIN_PHONE = '0508917748';

/** Primary surface for every panel. */
const CARD =
  'rounded-[1.5rem] border border-stone-900/[0.06] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04),0_8px_24px_-12px_rgba(28,25,23,0.08)]';
/** Warm gold gradient for VIP treatments and accents. */
const GOLD_GRADIENT = 'bg-gradient-to-br from-[#E9CBA9] via-[#C29B76] to-[#96714F]';
/** Hairline used for inner dividers. */
const HAIRLINE = 'border-stone-900/[0.06]';
// 16px text prevents iOS Safari from zooming into focused inputs.
const INPUT =
  'h-12 w-full rounded-2xl border border-stone-900/[0.08] bg-stone-50 px-3 text-center text-[16px] font-semibold tabular-nums tracking-tight outline-none transition-all focus:border-[#C29B76]/60 focus:bg-white focus:ring-4 focus:ring-[#C29B76]/15';
const BTN_DARK =
  'flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-stone-900 text-[15px] font-semibold tracking-tight text-white shadow-[0_4px_14px_-4px_rgba(28,25,23,0.45)] transition-all active:scale-[0.98] disabled:opacity-50';
const BTN_GOLD =
  'flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C29B76] text-[15px] font-semibold tracking-tight text-white shadow-[0_4px_14px_-4px_rgba(194,155,118,0.6)] transition-all active:scale-[0.98]';
/** Circular quick action, sized for comfortable thumb taps. */
const ACTION_CIRCLE =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all active:scale-90';
/** Right-aligned text field inside sheets. */
const FIELD =
  'h-12 w-full rounded-2xl border border-stone-900/[0.08] bg-stone-50 px-4 text-right text-[16px] font-normal tracking-tight outline-none transition-all placeholder:text-stone-400 focus:border-[#C29B76]/60 focus:bg-white focus:ring-4 focus:ring-[#C29B76]/15';
const FIELD_LABEL = 'mb-1.5 block text-[13px] font-medium tracking-tight text-stone-500';
/** Dimmed scrim behind sheets: bottom sheet on phones, centered dialog on larger screens. */
const SCRIM =
  'fixed inset-0 z-[150] flex items-end justify-center bg-stone-950/35 backdrop-blur-sm sm:items-center sm:p-4';
/** Sheet surface. */
const SHEET =
  'anim-sheet w-full rounded-t-[1.75rem] border border-white/60 bg-white pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_-8px_rgba(0,0,0,0.25)] sm:rounded-[1.75rem] sm:pb-5';

function SheetHandle() {
  return <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-stone-200 sm:hidden" aria-hidden="true" />;
}

/** Time ranges are isolated as LTR so they don't render reversed inside RTL text. */
function TimeRange({ start, end, className = '' }: { start: string; end: string; className?: string }) {
  return (
    <span dir="ltr" className={`inline-block tabular-nums ${className}`}>
      {start.slice(0, 5)}–{end.slice(0, 5)}
    </span>
  );
}

type BlockedTimeSlot = {
  id?: string;
  date: string;
  start_time: string;
  end_time: string;
};

type CustomerFlag = {
  phone: string;
  name?: string | null;
  hidden_at?: string | null;
  blocked_at?: string | null;
};

/** Normalizes stored phone formats to 05XXXXXXXX so flags match bookings. */
const normalizeIlPhone = (phone: string) => {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('972')) digits = '0' + digits.slice(3);
  return digits;
};

type ReviewRow = {
  id: number;
  customer_name: string;
  customer_phone: string;
  rating: number;
  comment: string;
  status: 'published' | 'hidden';
  created_at: string;
};

/** Manager view of customer reviews: hide/show or delete. Customers publish through /api/reviews. */
function ReviewsAdminSheet({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState<'all' | 'published' | 'hidden'>('all');
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('reviews')
        .select('id, customer_name, customer_phone, rating, comment, status, created_at')
        .order('created_at', { ascending: false });
      if (cancelled) return;
      if (error) {
        setLoadError(error.code === 'PGRST205' ? 'טבלת הביקורות עדיין לא נוצרה. יש להריץ את reviews_setup.sql ב-Supabase.' : 'שגיאה בטעינת הביקורות');
      } else {
        setRows((data || []) as ReviewRow[]);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const published = rows.filter(r => r.status === 'published');
  const average = published.length ? published.reduce((s, r) => s + r.rating, 0) / published.length : 0;
  const visible = filter === 'all' ? rows : rows.filter(r => r.status === filter);

  const toggle = async (row: ReviewRow) => {
    const status = row.status === 'published' ? 'hidden' : 'published';
    setBusyId(row.id);
    const { error } = await supabase.from('reviews').update({ status }).eq('id', row.id);
    setBusyId(null);
    if (error) {
      alert('שגיאה בעדכון הביקורת');
      return;
    }
    setRows(prev => prev.map(r => (r.id === row.id ? { ...r, status } : r)));
    await logActivity('review', `ביקורת של ${row.customer_name} ${status === 'hidden' ? 'הוסתרה' : 'הוצגה מחדש'}`);
  };

  const remove = async (row: ReviewRow) => {
    if (!confirm(`למחוק לצמיתות את הביקורת של ${row.customer_name}?`)) return;
    setBusyId(row.id);
    const { error } = await supabase.from('reviews').delete().eq('id', row.id);
    setBusyId(null);
    if (error) {
      alert('שגיאה במחיקת הביקורת');
      return;
    }
    setRows(prev => prev.filter(r => r.id !== row.id));
    await logActivity('review', `ביקורת של ${row.customer_name} נמחקה`);
  };

  return (
    <div className={SCRIM} onClick={onClose} role="dialog" aria-modal="true" aria-label="ביקורות לקוחות">
      <div className={`${SHEET} max-h-[94dvh] overflow-y-auto px-4 pt-3 text-right sm:max-w-md`} onClick={(e) => e.stopPropagation()}>
        <SheetHandle />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-bold text-stone-900">ביקורות לקוחות</h2>
            <p className="mt-0.5 text-[13.5px] text-stone-500">ביקורות מתפרסמות מיד. אפשר להסתיר או למחוק כל ביקורת.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="סגירה" className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}>
            <X size={19} />
          </button>
        </div>

        {loading ? (
          <div className="flex h-40 items-center justify-center text-stone-400"><Loader2 className="animate-spin" /></div>
        ) : loadError ? (
          <p className="mt-6 rounded-2xl bg-amber-50 p-4 text-[14px] leading-relaxed text-amber-800 ring-1 ring-inset ring-amber-500/20">{loadError}</p>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-[#C29B76]/10 p-3 ring-1 ring-inset ring-[#C29B76]/20">
                <div className="flex items-center justify-center gap-1 text-[22px] font-bold tabular-nums text-stone-900">
                  {average ? average.toFixed(1) : '—'} <Star size={16} className="text-[#C29B76]" fill="currentColor" />
                </div>
                <div className="text-[12px] text-stone-500">ממוצע מוצג</div>
              </div>
              <div className="rounded-2xl bg-stone-50 p-3 ring-1 ring-inset ring-stone-900/[0.06]">
                <div className="text-[22px] font-bold tabular-nums text-stone-900">{published.length}</div>
                <div className="text-[12px] text-stone-500">מוצגות</div>
              </div>
              <div className="rounded-2xl bg-stone-50 p-3 ring-1 ring-inset ring-stone-900/[0.06]">
                <div className="text-[22px] font-bold tabular-nums text-stone-900">{rows.length - published.length}</div>
                <div className="text-[12px] text-stone-500">מוסתרות</div>
              </div>
            </div>

            <div className="mt-3 flex gap-1.5 rounded-2xl bg-stone-100 p-1">
              {([['all', 'הכל'], ['published', 'מוצגות'], ['hidden', 'מוסתרות']] as const).map(([id, label]) => (
                <button key={id} type="button" onClick={() => setFilter(id)}
                  className={`h-10 flex-1 rounded-xl text-[14px] font-semibold transition-all ${filter === id ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'}`}>
                  {label}
                </button>
              ))}
            </div>

            {visible.length === 0 ? (
              <p className="py-10 text-center text-[14px] text-stone-400">אין ביקורות להצגה</p>
            ) : (
              <ul className="mt-3 space-y-2 pb-2">
                {visible.map(r => (
                  <li key={r.id} className={`rounded-2xl p-3.5 ring-1 ring-inset ${r.status === 'hidden' ? 'bg-stone-50 opacity-70 ring-stone-900/[0.06]' : 'bg-white ring-stone-900/[0.08]'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-bold text-stone-900">{r.customer_name}</span>
                          {r.status === 'hidden' && <span className="rounded-md bg-stone-200 px-1.5 py-0.5 text-[11px] font-semibold text-stone-600">מוסתרת</span>}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[12.5px] text-stone-500">
                          <span className="flex gap-0.5">
                            {[1, 2, 3, 4, 5].map(i => <Star key={i} size={12} className={i <= r.rating ? 'text-[#C29B76]' : 'text-stone-200'} fill="currentColor" strokeWidth={0} />)}
                          </span>
                          <a href={`tel:${r.customer_phone}`} dir="ltr" className="tabular-nums">{r.customer_phone}</a>
                          <span>· {new Date(r.created_at).toLocaleDateString('he-IL')}</span>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <button type="button" disabled={busyId === r.id} onClick={() => toggle(r)}
                          aria-label={r.status === 'published' ? 'הסתרה' : 'הצגה'}
                          className={`${ACTION_CIRCLE} h-10 w-10 bg-stone-100 text-stone-600`}>
                          {r.status === 'published' ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                        <button type="button" disabled={busyId === r.id} onClick={() => remove(r)} aria-label="מחיקה"
                          className={`${ACTION_CIRCLE} h-10 w-10 bg-red-50 text-red-600`}>
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                    {r.comment && <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-stone-700">{r.comment}</p>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

type ActivityEntry = {
  id: string;
  created_at: string;
  description?: string | null;
  action?: string | null;
};

type ManualBookingPayload = Omit<Booking, 'service_title'> & {
  service_title?: string;
  service_name?: string;
  service_price?: string | number;
};

type AdminTab = 'daily' | 'approvals' | 'calendar' | 'customers' | 'services' | 'activity';

const timeToMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

const toLocalDateString = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const minutesToTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Extract numeric ILS amount from a display price string (e.g. "150 ₪"). */
const parsePrice = (price: unknown): number => {
  if (typeof price === 'number' && Number.isFinite(price)) return price;
  if (typeof price !== 'string') return 0;
  const digits = price.replace(/[^\d.]/g, '');
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
};

const formatILS = (amount: number) =>
  `₪${Math.round(amount).toLocaleString('he-IL')}`;

const formatWorkDuration = (totalMinutes: number) => {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h <= 0) return `${m} דק'`;
  if (m === 0) return `${h} שע'`;
  return `${h}:${String(m).padStart(2, '0')} שע'`;
};

const formatCountdown = (minutes: number) => {
  if (minutes < 60) return `${minutes} דקות`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
  return m === 0 ? hours : `${hours} ו-${m} דק'`;
};

const whatsappLink = (phone: string, encodedText?: string) =>
  `https://wa.me/972${phone.replace(/^0/, '')}${encodedText ? `?text=${encodedText}` : ''}`;

const formatDaysAgo = (days: number) => {
  if (days <= 0) return 'היום';
  if (days === 1) return 'אתמול';
  if (days < 14) return `לפני ${days} ימים`;
  if (days < 60) return `לפני ${Math.round(days / 7)} שבועות`;
  if (days < 365) return `לפני ${Math.round(days / 30)} חודשים`;
  return 'לפני יותר משנה';
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : (parts[0]?.[0] ?? '?');
};

/* ------------------------------------------------------------------ *
 * Presentational building blocks
 * ------------------------------------------------------------------ */

/** Compact metric used inside the "today" hero card. */
function MetricTile({
  label,
  value,
  onClick,
  highlight = false,
}: {
  label: string;
  value: string | number;
  onClick?: () => void;
  highlight?: boolean;
}) {
  const className = `flex min-w-0 flex-1 flex-col items-start gap-1 rounded-2xl px-3 py-2.5 text-right transition-all ${
    highlight ? 'bg-amber-400/20 ring-1 ring-inset ring-amber-300/40' : 'bg-white/[0.07] ring-1 ring-inset ring-white/10'
  } ${onClick ? 'active:scale-95' : ''}`;
  const content = (
    <>
      <span className={`text-[22px] font-bold leading-none tracking-tight tabular-nums ${highlight ? 'text-amber-200' : 'text-white'}`}>
        {value}
      </span>
      <span className="truncate text-[12px] font-medium leading-none text-white/60">{label}</span>
    </>
  );

  return onClick ? (
    <button type="button" onClick={onClick} className={className}>{content}</button>
  ) : (
    <div className={className}>{content}</div>
  );
}

/** Gold-gradient VIP marker for loyal customers. */
function VipBadge({ count }: { count: number }) {
  return (
    <span
      className={`flex shrink-0 items-center gap-1 rounded-full ${GOLD_GRADIENT} px-2 py-1 shadow-[0_2px_8px_-2px_rgba(194,155,118,0.6)]`}
    >
      <Star size={10} className="fill-white text-white" />
      <span className="text-[11px] font-bold leading-none tabular-nums text-white">{count}</span>
    </span>
  );
}

function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
        <Icon size={24} />
      </div>
      <div>
        <p className="text-[17px] font-semibold leading-tight text-stone-700">{title}</p>
        {description && (
          <p className="mt-1.5 text-[14px] font-normal text-stone-500">{description}</p>
        )}
      </div>
    </div>
  );
}

/** Status badge. Emerald = confirmed, amber = pending, slate = closed/break. */
function Badge({ tone, children }: { tone: 'emerald' | 'amber' | 'slate' | 'gold' | 'red'; children: React.ReactNode }) {
  const tones = {
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
    amber: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    slate: 'bg-stone-100 text-stone-500 ring-stone-600/10',
    gold: 'bg-[#C29B76]/12 text-[#8B6747] ring-[#C29B76]/25',
    red: 'bg-red-50 text-red-700 ring-red-600/15',
  } as const;

  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold leading-none tracking-tight ring-1 ring-inset ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

function StatusChip({ status }: { status?: string }) {
  if (status === 'pending') return <Badge tone="amber">ממתין</Badge>;
  return <Badge tone="emerald">מאושר</Badge>;
}

// Sends an SMS through the server on behalf of the signed-in manager.
async function sendAdminSms(phone: string, message: string): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch('/api/sms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
    body: JSON.stringify({ phone, message }),
  });
  return res.ok;
}

/* ------------------------------------------------------------------ *
 * Push notifications (manager devices)
 * ------------------------------------------------------------------ */

type PushStatus = 'loading' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

function vapidKeyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function authedFetch(url: string, init: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  return fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, ...(init.headers || {}) },
  });
}

/** Keeps the server copy of this device's subscription in sync (e.g. after the DB table was created). */
async function syncPushSubscription(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.register('/sw.js');
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return false;
  const res = await authedFetch('/api/push', { method: 'POST', body: JSON.stringify({ ...sub.toJSON(), label: deviceLabel() }) });
  return res.ok;
}

function deviceLabel() {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'מחשב';
}

function PushSettingsSheet({ onClose, onStatus }: { onClose: () => void; onStatus: (on: boolean) => void }) {
  const [status, setStatus] = useState<PushStatus>('loading');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      if (!pushSupported()) {
        setStatus(isIOS() && !isStandalone() ? 'ios-install' : 'unsupported');
        return;
      }
      if (Notification.permission === 'denied') return setStatus('denied');
      const reg = await navigator.serviceWorker.register('/sw.js');
      const sub = await reg.pushManager.getSubscription();
      setStatus(sub && Notification.permission === 'granted' ? 'on' : 'off');
    })().catch(() => setStatus('unsupported'));
  }, []);

  const enable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
      const sub = (await reg.pushManager.getSubscription())
        ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(key) }));
      const res = await authedFetch('/api/push', { method: 'POST', body: JSON.stringify({ ...sub.toJSON(), label: deviceLabel() }) });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setMessage({ tone: 'error', text: json.error === 'NOT_SET_UP' ? 'צריך קודם להריץ את push_setup.sql ב-Supabase.' : 'ההרשמה נכשלה, נסי שוב.' });
        return;
      }
      setStatus('on');
      onStatus(true);
      setMessage({ tone: 'ok', text: 'ההתראות הופעלו! אפשר לשלוח התראת בדיקה.' });
      await logActivity('push', `התראות הופעלו במכשיר (${deviceLabel()})`);
    } catch (err) {
      console.error('Push enable error:', err);
      setMessage({ tone: 'error', text: 'לא הצלחנו להפעיל התראות במכשיר הזה.' });
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await authedFetch('/api/push', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setStatus('off');
      onStatus(false);
      setMessage({ tone: 'ok', text: 'ההתראות כובו. הודעות יגיעו שוב ב-SMS.' });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authedFetch('/api/push/test', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      setMessage(json.delivered > 0
        ? { tone: 'ok', text: 'נשלחה התראת בדיקה — היא אמורה להופיע בעוד רגע.' }
        : { tone: 'error', text: 'ההתראה לא נשלחה. נסי לכבות ולהפעיל מחדש.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={SCRIM} onClick={() => !busy && onClose()} role="dialog" aria-modal="true" aria-label="התראות לטלפון">
      <div className={`${SHEET} max-h-[94dvh] overflow-y-auto px-4 pt-3 text-right sm:max-w-md`} onClick={(e) => e.stopPropagation()}>
        <SheetHandle />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-bold text-stone-900">התראות לטלפון</h2>
            <p className="mt-0.5 text-[13.5px] leading-relaxed text-stone-500">
              בקשות תור, ביטולים וביקורות יגיעו כהתראה מהאפליקציה — בחינם, במקום SMS.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="סגירה" className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}>
            <X size={19} />
          </button>
        </div>

        <div className="mt-4">
          {status === 'loading' && <div className="flex h-32 items-center justify-center text-stone-400"><Loader2 className="animate-spin" /></div>}

          {status === 'ios-install' && (
            <div className="rounded-2xl bg-[#C29B76]/10 p-4 ring-1 ring-inset ring-[#C29B76]/25">
              <p className="text-[15px] font-bold text-stone-900">קודם מתקינים את האפליקציה</p>
              <p className="mt-1 text-[14px] leading-relaxed text-stone-600">באייפון התראות עובדות רק מהאפליקציה שעל מסך הבית:</p>
              <ol className="mt-3 space-y-2.5 text-[14.5px] text-stone-800">
                <li className="flex items-center gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white font-bold text-[#8B6747]">1</span>בספארי, לוחצים על <Share size={17} className="inline text-[#0A84FF]" aria-label="שיתוף" /> למטה</li>
                <li className="flex items-center gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white font-bold text-[#8B6747]">2</span>בוחרים ״הוסף למסך הבית״ <SquarePlus size={17} className="inline" aria-hidden="true" /></li>
                <li className="flex items-center gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white font-bold text-[#8B6747]">3</span>פותחים את ״Adar ניהול״ ממסך הבית וחוזרים לכאן</li>
              </ol>
            </div>
          )}

          {status === 'unsupported' && (
            <p className="rounded-2xl bg-stone-50 p-4 text-[14px] leading-relaxed text-stone-600 ring-1 ring-inset ring-stone-900/[0.06]">
              הדפדפן הזה לא תומך בהתראות. באייפון צריך iOS 16.4 ומעלה ולפתוח מהאפליקציה שבמסך הבית. באנדרואיד — Chrome.
            </p>
          )}

          {status === 'denied' && (
            <div className="rounded-2xl bg-amber-50 p-4 text-[14px] leading-relaxed text-amber-900 ring-1 ring-inset ring-amber-500/20">
              <p className="font-bold">ההתראות חסומות במכשיר</p>
              <p className="mt-1">באייפון: הגדרות ← התראות ← Adar ניהול ← לאפשר התראות. אחר כך לחזור לכאן.</p>
            </div>
          )}

          {(status === 'off' || status === 'on') && (
            <div className={`flex items-center gap-3 rounded-2xl p-4 ring-1 ring-inset ${status === 'on' ? 'bg-emerald-50 ring-emerald-600/15' : 'bg-stone-50 ring-stone-900/[0.06]'}`}>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${status === 'on' ? 'bg-emerald-500 text-white' : 'bg-white text-stone-500'}`}>
                {status === 'on' ? <Bell size={20} /> : <BellOff size={20} />}
              </span>
              <div>
                <p className="text-[15.5px] font-bold text-stone-900">{status === 'on' ? 'ההתראות פעילות במכשיר הזה' : 'ההתראות כבויות'}</p>
                <p className="text-[13px] text-stone-500">{status === 'on' ? 'אם ההתראה לא תגיע מסיבה כלשהי, יישלח SMS כגיבוי.' : 'כרגע ההודעות מגיעות ב-SMS.'}</p>
              </div>
            </div>
          )}

          {message && (
            <p role="status" className={`mt-3 rounded-2xl p-3 text-[14px] ${message.tone === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
              {message.text}
            </p>
          )}

          <div className="mt-4 space-y-2 pb-1">
            {status === 'off' && (
              <button type="button" onClick={enable} disabled={busy} className={`${BTN_DARK} h-14 text-[16px]`}>
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Bell size={18} />} הפעלת התראות
              </button>
            )}
            {status === 'on' && (
              <>
                <button type="button" onClick={test} disabled={busy} className={`${BTN_DARK} h-14 text-[16px]`}>
                  {busy ? <Loader2 size={18} className="animate-spin" /> : <Smartphone size={18} />} שליחת התראת בדיקה
                </button>
                <button type="button" onClick={disable} disabled={busy} className="h-12 w-full rounded-2xl text-[15px] font-semibold text-stone-600 ring-1 ring-inset ring-stone-900/10 active:bg-stone-50">
                  כיבוי התראות במכשיר הזה
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function LoginForm({ onLoginSuccess }: { onLoginSuccess: (session: Session) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });
      if (authError) { setError('האימייל או הסיסמה שגויים'); return; }
      if (data.session) {
        setEmail('');
        setPassword('');
        onLoginSuccess(data.session);
      }
    } catch { setError('שגיאה בהתחברות. נסי שוב.'); } finally { setLoading(false); }
  };

  // Dark, borderless fields that sit directly on the login background.
  const loginField =
    'h-14 w-full rounded-2xl border border-white/10 bg-white/[0.06] text-[16px] text-white caret-[#E9CBA9] outline-none transition-all placeholder:text-white/30 focus:border-[#E9CBA9]/50 focus:bg-white/[0.09] focus:ring-4 focus:ring-[#C29B76]/15 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#2a221d] [&:-webkit-autofill]:[-webkit-text-fill-color:#fff]';

  return (
    <div
      dir="rtl"
      className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#33281F] via-[#1F1916] to-[#141110] px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))] text-right"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-[#C29B76]/25 blur-3xl" />
        <div className="absolute -bottom-32 -right-24 h-80 w-80 rounded-full bg-[#E9CBA9]/10 blur-3xl" />
      </div>

      <div className="relative w-full max-w-[22rem]">
        {/* Wordmark */}
        <div className="text-center">
          <h1
            dir="ltr"
            className="text-[44px] font-medium leading-none tracking-tight text-white sm:text-[50px]"
            style={{ fontFamily: 'var(--font-playfair), Georgia, serif' }}
          >
            Adar <span className="italic text-[#E9CBA9]">Cosmetics</span>
          </h1>
          <div className="mx-auto mt-4 flex items-center justify-center gap-3">
            <span className="h-px w-8 bg-[#E9CBA9]/35" />
            <p className="text-[12px] font-semibold uppercase tracking-[0.3em] text-[#E9CBA9]/75">Studio Manager</p>
            <span className="h-px w-8 bg-[#E9CBA9]/35" />
          </div>
        </div>

        {/* Greeting */}
        <div className="mt-14">
          <h2 className="text-[24px] font-bold leading-tight text-white">ברוכה השבה, אדר</h2>
          <p className="mt-1 text-[14.5px] text-white/55">התחברי כדי לנהל את היומן והלקוחות</p>
        </div>

        <form onSubmit={handleLogin} className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-white/60">אימייל</span>
            <span className="relative block">
              <Mail size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-white/40" />
              <input
                type="email"
                dir="ltr"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`${loginField} pl-4 pr-11 text-right`}
                placeholder="name@example.com"
                required
              />
            </span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-white/60">סיסמה</span>
            <span className="relative block">
              <Lock size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-white/40" />
              <input
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${loginField} pl-12 pr-11 text-right`}
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'הסתרת סיסמה' : 'הצגת סיסמה'}
                className="absolute left-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-white/45 active:bg-white/10"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>

          {error && (
            <p role="alert" className="flex items-center gap-2 rounded-2xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-[14px] font-semibold text-red-200">
              <AlertTriangle size={16} className="shrink-0" /> {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className={`!mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-2xl ${GOLD_GRADIENT} text-[16px] font-bold text-white shadow-[0_12px_30px_-10px_rgba(194,155,118,0.7)] transition-all active:scale-[0.98] disabled:opacity-60`}
          >
            {loading && <Loader2 size={18} className="animate-spin" />}
            {loading ? 'מתחברת...' : 'כניסה'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<AdminTab>('daily');
  const [isQuickCalendarOpen, setIsQuickCalendarOpen] = useState(false);
  const [expandedCustomer, setExpandedCustomer] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [customerFilter, setCustomerFilter] = useState<'all' | 'loyal' | 'new' | 'upcoming' | 'dormant' | 'blocked'>('all');
  const [customerFlags, setCustomerFlags] = useState<Record<string, CustomerFlag>>({});
  const [customerAction, setCustomerAction] = useState<'hide' | 'block' | null>(null);
  const [savingFlag, setSavingFlag] = useState(false);
  const [isBlockNumberOpen, setIsBlockNumberOpen] = useState(false);
  const [blockNumberDraft, setBlockNumberDraft] = useState({ phone: '', name: '' });

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [blockedDates, setBlockedDates] = useState<BlockedDate[]>([]);
  const [dailySchedules, setDailySchedules] = useState<DailySchedule[]>([]);
  const [blockedTimeSlots, setBlockedTimeSlots] = useState<BlockedTimeSlot[]>([]);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);

  const [dbServices, setDbServices] = useState<Service[]>([]);
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [serviceForm, setServiceForm] = useState({ title: '', price: '', duration: '', duration_minutes: 30 });

  // Smart Manual Booking modal (additive feature)
  const [isManualBookingOpen, setIsManualBookingOpen] = useState(false);
  const [savingManualBooking, setSavingManualBooking] = useState(false);
  const [manualBookingForm, setManualBookingForm] = useState({
    serviceId: '',
    date: '',
    startTime: '',
    customerName: '',
    customerPhone: '',
    sendSms: true,
  });

  // Zero-footprint analytics sheet (additive UI only)
  const [isAnalyticsOpen, setIsAnalyticsOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isReviewsOpen, setIsReviewsOpen] = useState(false);
  const [isPushOpen, setIsPushOpen] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [isDayEditorOpen, setIsDayEditorOpen] = useState(false);
  const [isEditingRange, setIsEditingRange] = useState(false);
  const [showAllChanges, setShowAllChanges] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [cancelSendSms, setCancelSendSms] = useState(true);
  const [isCancelling, setIsCancelling] = useState(false);
  const dateStripRef = useRef<HTMLDivElement>(null);

  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [weeklyHours, setWeeklyHours] = useState<WeeklyHours>(FALLBACK_WEEKLY_HOURS);
  const [isWeeklyEditorOpen, setIsWeeklyEditorOpen] = useState(false);
  const [weeklyDraft, setWeeklyDraft] = useState<WeeklyHours>(FALLBACK_WEEKLY_HOURS);
  const [savingWeekly, setSavingWeekly] = useState(false);
  const [quickWeekStart, setQuickWeekStart] = useState('09:00');
  const [quickWeekEnd, setQuickWeekEnd] = useState('16:00');
  // The recurring weekly hours for a date (before any per-day custom hours).
  const defaultHoursFor = useCallback((dateStr: string) => weeklyHours[weekdayOf(dateStr)], [weeklyHours]);
  const [customHoursStartTime, setCustomHoursStartTime] = useState<string>('09:00');
  const [customHoursEndTime, setCustomHoursEndTime] = useState<string>('16:00');
  const [breakStartTime, setBreakStartTime] = useState<string>('14:00');
  const [breakEndTime, setBreakEndTime] = useState<string>('16:00');

  const [maxCalendarOpenDate, setMaxCalendarOpenDate] = useState<string>('');
  const [savingMaxDate, setSavingMaxDate] = useState(false);

  // Presentational only: replaces the native alert() popups with an in-app toast.
  const [toast, setToast] = useState<{ id: number; message: string; tone: 'success' | 'error' } | null>(null);
  const showToast = (message: string, tone: 'success' | 'error' = 'success') =>
    setToast({ id: Date.now(), message, tone });

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Presentational only: drives the live "now" indicator on the timeline.
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    };
    const interval = setInterval(tick, 60_000);
    return () => clearInterval(interval);
  }, []);

  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  useEffect(() => {
    const dStr = toLocalDateString(selectedDate);
    const existingSchedule = dailySchedules.find(ds => ds.date === dStr);
    if (existingSchedule) {
      setCustomHoursStartTime(existingSchedule.start_time.slice(0, 5));
      setCustomHoursEndTime(existingSchedule.end_time.slice(0, 5));
    } else {
      const def = defaultHoursFor(dStr);
      setCustomHoursStartTime(def.start);
      setCustomHoursEndTime(def.end);
    }
  }, [selectedDate, dailySchedules, defaultHoursFor]);

  const formatHeDate = (dateStr: string) => {
    if (dateStr === '2035-12-31') return 'הגדרת יומן';
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
  };

  const formatHeWeekday = (dateStr: string) => {
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('he-IL', { weekday: 'long' });
  };

  const fetchData = useCallback(async () => {
    const { data: b } = await supabase.from('bookings').select('*').neq('status', 'cancelled').order('date');
    const { data: bd } = await supabase.from('blocked_dates').select('*').order('date');
    const { data: ds } = await supabase.from('daily_schedules').select('*').order('date');
    const { data: bts } = await supabase.from('blocked_time_slots').select('*').order('date');
    const { data: al } = await supabase.from('activity_log').select('*').order('created_at', { ascending: false }).limit(20);
    const { data: s } = await supabase.from('services').select('*').order('created_at', { ascending: true });

    setBookings(b || []); 
    setBlockedDates(bd || []); 
    setDailySchedules(ds || []); 
    setBlockedTimeSlots(bts || []); 
    setActivities(al || []);
    setDbServices(s || []);
    setWeeklyHours(await fetchWeeklyHours());

    const maxDateSetting = ds?.find(item => item.date === '2035-12-31');
    if (maxDateSetting) {
      setMaxCalendarOpenDate(maxDateSetting.start_time);
    } else {
      const defaultMax = new Date();
      defaultMax.setMonth(defaultMax.getMonth() + 2);
      setMaxCalendarOpenDate(toLocalDateString(defaultMax));
    }
  }, []);

  const handleUpdateMaxCalendarDate = async () => {
    if (!maxCalendarOpenDate) return;
    setSavingMaxDate(true);
    try {
      // 1. קודם כל מוחקים את הרשומה הישנה כדי למנוע כפילויות או בעיות UPDATE
      await supabase.from('daily_schedules').delete().eq('date', '2035-12-31');
      
      // 2. עכשיו עושים INSERT נקי שתמיד מאושר ומצליח במערכת
      const { error } = await supabase.from('daily_schedules').insert([{
        date: '2035-12-31',
        start_time: maxCalendarOpenDate,
        end_time: '00:00'
      }]);
      
      if (error) throw error;
      showToast('טווח פתיחת היומן ללקוחות עודכן בהצלחה! 🎉');
      fetchData();
    } catch {
      showToast('שגיאה בעדכון טווח היומן.', 'error');
    } finally {
      setSavingMaxDate(false);
    }
  };

  // Full customer directory for the customers screen (excludes the manager's own and verification bookings).
  type CustomerProfile = {
    phone: string;
    name: string;
    totalBookings: number;
    firstVisit: string;
    lastVisit: string | null;
    daysSinceLastVisit: number | null;
    favoriteService: string;
    upcoming: Booking[];
    history: Booking[];
    isLoyal: boolean;
    isDormant: boolean;
    isBlocked: boolean;
    isHidden: boolean;
  };

  const customerDirectory = useMemo(() => {
    const groups = new Map<string, Booking[]>();
    bookings.forEach(b => {
      if (b.customer_phone === ADMIN_PHONE || b.service_id === 'verification' || b.customer_name === 'לקוחה חדשה') return;
      if (!groups.has(b.customer_phone)) groups.set(b.customer_phone, []);
      groups.get(b.customer_phone)!.push(b);
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const profiles: CustomerProfile[] = [];
    groups.forEach((list, phone) => {
      const flag = customerFlags[normalizeIlPhone(phone)];
      const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
      const upcoming = sorted.filter(b => b.date >= todayStr);
      const history = sorted.filter(b => b.date < todayStr).reverse();
      const serviceCounts: Record<string, number> = {};
      sorted.forEach(b => { serviceCounts[b.service_title] = (serviceCounts[b.service_title] || 0) + 1; });
      const favoriteService = Object.entries(serviceCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'לא מוגדר';
      const lastVisit = history[0]?.date ?? null;
      let daysSinceLastVisit: number | null = null;
      if (lastVisit) {
        const [y, m, d] = lastVisit.split('-').map(Number);
        daysSinceLastVisit = Math.round((today.getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000);
      }
      profiles.push({
        phone,
        name: sorted[sorted.length - 1].customer_name,
        totalBookings: sorted.length,
        firstVisit: sorted[0].date,
        lastVisit,
        daysSinceLastVisit,
        favoriteService,
        upcoming,
        history,
        isLoyal: sorted.length > 1,
        isDormant: upcoming.length === 0 && daysSinceLastVisit !== null && daysSinceLastVisit >= 45,
        isBlocked: !!flag?.blocked_at,
        // A removed customer comes back to the list if she books again after removal.
        isHidden: !!flag?.hidden_at && !sorted.some(b => (b.created_at || '') > flag.hidden_at!),
      });
    });
    return profiles;
  }, [bookings, todayStr, customerFlags]);

  // Everything except the blocked list ignores removed and blocked customers.
  const visibleCustomers = useMemo(() => customerDirectory.filter(c => !c.isHidden && !c.isBlocked), [customerDirectory]);

  const blockedCustomers = useMemo(() => {
    const byPhone = new Map(customerDirectory.map(c => [normalizeIlPhone(c.phone), c]));
    return Object.values(customerFlags)
      .filter(f => f.blocked_at)
      .map(f => ({ phone: f.phone, name: byPhone.get(f.phone)?.name || f.name || 'ללא שם', blockedAt: f.blocked_at!, profile: byPhone.get(f.phone) ?? null }))
      .sort((a, b) => b.blockedAt.localeCompare(a.blockedAt));
  }, [customerFlags, customerDirectory]);

  const customerCounts = useMemo(() => ({
    all: visibleCustomers.length,
    loyal: visibleCustomers.filter(c => c.isLoyal).length,
    new: visibleCustomers.filter(c => !c.isLoyal).length,
    upcoming: visibleCustomers.filter(c => c.upcoming.length > 0).length,
    dormant: visibleCustomers.filter(c => c.isDormant).length,
    blocked: blockedCustomers.length,
  }), [visibleCustomers, blockedCustomers]);

  const filteredCustomers = useMemo(() => {
    const clean = searchTerm.toLowerCase().trim();
    const digits = clean.replace(/\D/g, '');
    return visibleCustomers
      .filter(c => {
        if (customerFilter === 'loyal' && !c.isLoyal) return false;
        if (customerFilter === 'new' && c.isLoyal) return false;
        if (customerFilter === 'upcoming' && c.upcoming.length === 0) return false;
        if (customerFilter === 'dormant' && !c.isDormant) return false;
        if (!clean) return true;
        return c.name.toLowerCase().includes(clean) || (digits.length > 0 && c.phone.includes(digits));
      })
      .sort((a, b) => {
        if (customerFilter === 'upcoming') {
          return (a.upcoming[0].date + a.upcoming[0].start_time).localeCompare(b.upcoming[0].date + b.upcoming[0].start_time);
        }
        if (customerFilter === 'dormant') return (b.daysSinceLastVisit ?? 0) - (a.daysSinceLastVisit ?? 0);
        return b.totalBookings - a.totalBookings || a.name.localeCompare(b.name, 'he');
      });
  }, [visibleCustomers, customerFilter, searchTerm]);

  const selectedCustomer = useMemo(
    () => customerDirectory.find(c => c.phone === expandedCustomer) ?? null,
    [customerDirectory, expandedCustomer]
  );

  const loadCustomerFlags = useCallback(async () => {
    const { data, error } = await supabase.from('customer_flags').select('phone, name, hidden_at, blocked_at');
    if (error) return;
    setCustomerFlags(Object.fromEntries((data || []).map((f: CustomerFlag) => [f.phone, f])));
  }, []);

  /** Saves a customer flag; returns false (with a toast) when it failed. */
  const saveCustomerFlag = async (rawPhone: string, name: string, patch: Partial<CustomerFlag>) => {
    const phone = normalizeIlPhone(rawPhone);
    if (!/^05\d{8}$/.test(phone)) {
      showToast('מספר הטלפון לא תקין (10 ספרות, מתחיל ב-05).', 'error');
      return false;
    }
    setSavingFlag(true);
    const { error } = await supabase
      .from('customer_flags')
      .upsert({ phone, name: name || null, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'phone' });
    setSavingFlag(false);
    if (error) {
      showToast(error.code === 'PGRST205' ? 'צריך קודם להריץ את customer_flags_setup.sql ב-Supabase.' : 'השמירה לא הצליחה, נסי שוב.', 'error');
      return false;
    }
    setCustomerFlags(prev => ({ ...prev, [phone]: { ...prev[phone], phone, name, ...patch } }));
    return true;
  };

  const removeCustomer = async (c: CustomerProfile) => {
    if (await saveCustomerFlag(c.phone, c.name, { hidden_at: new Date().toISOString() })) {
      await logActivity('customer_removed', `${c.name} הוסרה מרשימת הלקוחות`);
      setExpandedCustomer(null);
      setCustomerAction(null);
      showToast(`${c.name} הוסרה מהרשימה`);
    }
  };

  const setCustomerBlocked = async (phone: string, name: string, blocked: boolean) => {
    if (await saveCustomerFlag(phone, name, { blocked_at: blocked ? new Date().toISOString() : null })) {
      await logActivity(blocked ? 'customer_blocked' : 'customer_unblocked', `${name || phone} ${blocked ? 'נחסמה' : 'שוחררה מחסימה'}`);
      setCustomerAction(null);
      showToast(blocked ? `${name || 'הלקוחה'} נחסמה` : `החסימה של ${name || 'הלקוחה'} בוטלה`);
      return true;
    }
    return false;
  };

  const pendingApprovals = useMemo(() => {
    return bookings.filter(b => b.status === 'pending').sort((a,b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  }, [bookings]);

  const handleApproveBooking = async (booking: Booking) => {
    try {
      const { error } = await supabase.from('bookings').update({ status: 'confirmed' }).eq('id', booking.id);
      if (error) throw error;

      const [, month, day] = booking.date.split('-').map(Number);
      const formattedDate = `${day}/${month}`;
      const formattedTime = booking.start_time.slice(0, 5);
      
      const customerMessage = `היי ${booking.customer_name},\nהתור שלך אושר בהצלחה! 🎉\n\n${booking.service_title}\nבתאריך ${formattedDate} בשעה ${formattedTime}\nבכתובת מור 5 א', קומה 6 דירה 25.\n\nשימי לב -\nהשלמה/תיקון בתוספת 10 ש"ח לציפורן.\nאי געה לתור או ביטול בפחות מ24 שעות מותנה בתשלום של 50% מסך הטיפול.\n\nנתראה! ❤️`;
      
      try {
        await sendAdminSms(booking.customer_phone, customerMessage);
      } catch (smsErr) {
        console.error('SMS Send bypassed or failed:', smsErr);
      }

      await logActivity('booking_approved', `התור של ${booking.customer_name} לתאריך ${formattedDate} בשעה ${formattedTime} אושר`);

      await fetchData();
      showToast(`התור של ${booking.customer_name} אושר ✓`);
    } catch {
      showToast('שגיאה באישור התור במערכת', 'error');
    }
  };

  const handleRejectBooking = async (booking: Booking) => {
    if (!confirm(`האם את בטוחה שברצונך לדחות ולמחוק את בקשת התור של ${booking.customer_name}?`)) return;
    try {
      const [, month, day] = booking.date.split('-').map(Number);
      const formattedDate = `${day}/${month}`;
      const formattedTime = booking.start_time.slice(0, 5);
      const rejectionMessage = `היי ${booking.customer_name},\nלצערנו אין באפשרותנו לאשר את בקשת התור בתאריך ${formattedDate} בשעה ${formattedTime}.\nנשמח לתאם מועד חלופי באתר! ❤️`;

      try {
        await sendAdminSms(booking.customer_phone, rejectionMessage);
      } catch (smsErr) {
        console.error('Rejection SMS bypassed or failed:', smsErr);
      }

      const { error } = await supabase.from('bookings').delete().eq('id', booking.id);
      if (error) throw error;
      await logActivity('booking_rejected', `בקשת התור של ${booking.customer_name} לתאריך ${formattedDate} בשעה ${formattedTime} נדחתה`);
      await fetchData();
      showToast('הבקשה נדחתה והלקוחה עודכנה');
    } catch {
      showToast('שגיאה בדחיית התור', 'error');
    }
  };

  const openManualBookingModal = (startTime = '', prefill?: { customerName: string; customerPhone: string }) => {
    setManualBookingForm({
      serviceId: dbServices[0]?.id ?? '',
      date: toLocalDateString(selectedDate),
      startTime,
      customerName: prefill?.customerName ?? '',
      customerPhone: prefill?.customerPhone ?? '',
      sendSms: true,
    });
    setIsManualBookingOpen(true);
  };

  const handleCreateManualBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingManualBooking) return;

    const customerName = manualBookingForm.customerName.trim();
    const phoneDigits = String(manualBookingForm.customerPhone || '').replace(/\D/g, '');
    const selectedService = dbServices.find((s) => s.id === manualBookingForm.serviceId);
    const selectedTime = (manualBookingForm.startTime || '').slice(0, 5);

    if (!customerName) {
      showToast('אנא מלאי את כל השדות ובחרי שעה פנויה.', 'error');
      return;
    }

    if (!/^05\d{8}$/.test(phoneDigits)) {
      showToast('נא להזין מספר טלפון נייד תקין בן 10 ספרות (המתחיל ב-05)', 'error');
      return;
    }

    if (!selectedService || !/^\d{2}:\d{2}$/.test(selectedTime)) {
      showToast('אנא מלאי את כל השדות ובחרי שעה פנויה.', 'error');
      return;
    }

    const targetDate = selectedDate;
    const year = targetDate.getFullYear();
    const month = String(targetDate.getMonth() + 1).padStart(2, '0');
    const day = String(targetDate.getDate()).padStart(2, '0');
    const dateStr =
      manualBookingForm.date && /^\d{4}-\d{2}-\d{2}$/.test(manualBookingForm.date)
        ? manualBookingForm.date
        : `${year}-${month}-${day}`;

    const duration =
      parseInt(
        String(
          selectedService?.durationMinutes ||
            selectedService?.duration_minutes ||
            selectedService?.duration ||
            60
        ),
        10
      ) || 60;
    const [h, m] = selectedTime.split(':').map(Number);
    const totalMinutes = (h || 0) * 60 + (m || 0) + duration;
    const endH = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
    const endM = String(totalMinutes % 60).padStart(2, '0');
    const endTimeStr = `${endH}:${endM}`;

    const startMins = (h || 0) * 60 + (m || 0);
    const endMins = totalMinutes;

    if (blockedDates.some((bd) => bd.date === dateStr)) {
      showToast('היום חסום במלואו — לא ניתן לקבוע תור.', 'error');
      return;
    }

    const schedule = dailySchedules.find((ds) => ds.date === dateStr && ds.date !== '2035-12-31');
    const def = defaultHoursFor(dateStr);
    const workStart = schedule ? timeToMinutes(schedule.start_time) : def.active ? timeToMinutes(def.start) : 0;
    const workEnd = schedule ? timeToMinutes(schedule.end_time) : def.active ? timeToMinutes(def.end) : 0;
    if (startMins < workStart || endMins > workEnd) {
      showToast('השעה שנבחרה מחוץ לשעות העבודה.', 'error');
      return;
    }

    const hitsBreak = blockedTimeSlots.some(
      (bts) =>
        bts.date === dateStr &&
        startMins < timeToMinutes(bts.end_time) &&
        endMins > timeToMinutes(bts.start_time)
    );
    if (hitsBreak) {
      showToast('השעה חופפת להפסקה מוגדרת.', 'error');
      return;
    }

    const hitsBooking = bookings.some(
      (b) =>
        b.date === dateStr &&
        (b.status === 'confirmed' || b.status === 'pending') &&
        b.customer_phone !== '0508917748' &&
        startMins < timeToMinutes(b.end_time) &&
        endMins > timeToMinutes(b.start_time)
    );
    if (hitsBooking) {
      showToast('השעה כבר תפוסה. בחרי שעה אחרת.', 'error');
      return;
    }

    setSavingManualBooking(true);
    try {
      const serviceTitle = selectedService?.title || selectedService?.name || 'טיפול';
      const newBooking: ManualBookingPayload = {
        service_id: String(selectedService?.id || 'manual'),
        service_title: serviceTitle,
        service_duration: duration,
        date: dateStr,
        start_time: selectedTime.slice(0, 5),
        end_time: endTimeStr,
        customer_name: customerName.trim(),
        customer_phone: phoneDigits,
        cancellation_token:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : uuidv4(),
        status: 'confirmed',
        is_verified: true,
      };

      // Live check against the database: the client-side list may be minutes old.
      if (!(await isSlotFree(supabase, dateStr, newBooking.start_time, newBooking.end_time, { ignorePhones: [ADMIN_PHONE] }))) {
        showToast('השעה נתפסה הרגע על ידי לקוחה. בחרי שעה אחרת.', 'error');
        await fetchData();
        return;
      }

      let { data: insertedBooking, error } = await supabase.from('bookings').insert([newBooking]).select().single();

      // Fallback in case table uses service_name instead of service_title
      if (error && (error.message?.includes('service_title') || error.details?.includes('service_title'))) {
        delete newBooking.service_title;
        newBooking.service_name = serviceTitle;
        const retry = await supabase.from('bookings').insert([newBooking]).select().single();
        insertedBooking = retry.data;
        error = retry.error;
      }

      if (error) {
        console.error('Manual booking DB error:', JSON.stringify(error, Object.getOwnPropertyNames(error)));
        showToast(error.code === '23P01' ? 'השעה כבר תפוסה. בחרי שעה אחרת.' : 'שגיאה בשמירת התור הידני', 'error');
        if (error.code === '23P01') await fetchData();
        return;
      }

      if (insertedBooking && !(await keepBookingIfFirst(supabase, insertedBooking, { ignorePhones: [ADMIN_PHONE] }))) {
        showToast('השעה נתפסה הרגע על ידי לקוחה. בחרי שעה אחרת.', 'error');
        await fetchData();
        return;
      }

      const [, mm, dd] = dateStr.split('-');
      const formattedDate = `${Number(dd)}/${Number(mm)}`;
      const formattedTime = selectedTime.slice(0, 5);

      if (manualBookingForm.sendSms) {
        try {
          const customerMessage = `היי ${customerName},\nהתור שלך אושר בהצלחה! 🎉\n\n${serviceTitle}\nבתאריך ${formattedDate} בשעה ${formattedTime}\nבכתובת מור 5 א', קומה 6 דירה 25.\n\nשימי לב -\nהשלמה/תיקון בתוספת 10 ש"ח לציפורן.\nאי געה לתור או ביטול בפחות מ24 שעות מותנה בתשלום של 50% מסך הטיפול.\n\nנתראה! ❤️`;
          await sendAdminSms(phoneDigits, customerMessage);
        } catch (smsErr) {
          console.error('SMS Send bypassed or failed:', smsErr);
        }
      }

      await logActivity('booking_manual', `תור נקבע ידנית עבור ${customerName} לתאריך ${formattedDate} בשעה ${formattedTime}`);

      setManualBookingForm({
        serviceId: dbServices[0]?.id ?? '',
        date: toLocalDateString(selectedDate),
        startTime: '',
        customerName: '',
        customerPhone: '',
        sendSms: true,
      });
      setIsManualBookingOpen(false);
      await fetchData();
      showToast('התור נקבע בהצלחה! 🎉');
    } catch (err) {
      console.error(err);
      showToast('שגיאה בקביעת התור הידני.', 'error');
    } finally {
      setSavingManualBooking(false);
    }
  };

  const handleOpenServiceModal = (service: Service | null = null) => {
    if (service) {
      setEditingService(service);
      setServiceForm({
        title: service.title,
        price: String(service.price),
        duration: String(service.duration),
        duration_minutes: service.duration_minutes
      });
    } else {
      setEditingService(null);
      setServiceForm({ title: '', price: '', duration: '', duration_minutes: 30 });
    }
    setIsServiceModalOpen(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceForm.title || !serviceForm.price || !serviceForm.duration) {
      showToast('אנא מלאי את כל השדות בשירות.', 'error');
      return;
    }

    let error = null;
    if (editingService) {
      const payload = {
        title: serviceForm.title.trim(),
        price: serviceForm.price.trim(),
        duration: serviceForm.duration.trim(),
        duration_minutes: Number(serviceForm.duration_minutes)
      };
      const { error: err } = await supabase.from('services').update(payload).eq('id', editingService.id);
      error = err;
    } else {
      const payload = {
        id: uuidv4(),
        title: serviceForm.title.trim(),
        price: serviceForm.price.trim(),
        duration: serviceForm.duration.trim(),
        duration_minutes: Number(serviceForm.duration_minutes)
      };
      const { error: err } = await supabase.from('services').insert([payload]);
      error = err;
    }

    if (error) {
      showToast('שגיאה בשמירת השירות.', 'error');
    } else {
      setIsServiceModalOpen(false);
      fetchData();
    }
  };

  const handleDeleteService = async (id: string) => {
    if (!confirm('האם את בטוחה שברצונך למחוק שירות זה? לקוחות לא יוכלו להזמין אותו יותר.')) return;
    const { error } = await supabase.from('services').delete().eq('id', id);
    if (error) showToast('לא ניתן למחוק את השירות.', 'error');
    else fetchData();
  };

  useEffect(() => {
    const checkAuth = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      setSession(session);
      setCheckingAuth(false);
    };
    checkAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        fetchData();
      }
    });

    return () => subscription.unsubscribe();
  }, [fetchData]);

  useEffect(() => { if (session) fetchData(); }, [session, fetchData]);

  // Refresh when the manager returns to the app (e.g. switching back from WhatsApp).
  useEffect(() => {
    if (!session) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchData();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [session, fetchData]);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await fetchData();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCancelBooking = (booking: Booking) => {
    setCancelSendSms(true);
    setCancelTarget(booking);
  };

  const confirmCancelBooking = async () => {
    const booking = cancelTarget;
    if (!booking || isCancelling) return;
    setIsCancelling(true);
    try {
      const { error } = await supabase.from('bookings').update({ status: 'cancelled' }).eq('id', booking.id);
      if (error) {
        showToast('שגיאה בביטול התור', 'error');
        return;
      }

      let smsFailed = false;
      if (cancelSendSms) {
        const [, month, day] = booking.date.split('-').map(Number);
        const message = `היי ${booking.customer_name},\nהתור שלך ל${booking.service_title} בתאריך ${day}/${month} בשעה ${booking.start_time.slice(0, 5)} בוטל.\nנשמח לתאם מועד חלופי באתר! ❤️`;
        try {
          smsFailed = !(await sendAdminSms(booking.customer_phone, message));
        } catch {
          smsFailed = true;
        }
      }

      const [, cMonth, cDay] = booking.date.split('-').map(Number);
      await logActivity(
        'booking_cancelled',
        `התור של ${booking.customer_name} לתאריך ${cDay}/${cMonth} בשעה ${booking.start_time.slice(0, 5)} בוטל על ידי המנהלת${cancelSendSms ? (smsFailed ? ' (שליחת SMS נכשלה)' : ' ונשלח SMS') : ''}`
      );
      setCancelTarget(null);
      await fetchData();
      if (smsFailed) showToast('התור בוטל, אבל שליחת ה-SMS ללקוחה נכשלה', 'error');
      else showToast(cancelSendSms ? 'התור בוטל ונשלחה הודעה ללקוחה' : 'התור בוטל');
    } finally {
      setIsCancelling(false);
    }
  };

  /* ---- Availability actions (same data operations as before, shared by screen and day sheet) ---- */

  const describeBookings = (list: Booking[]) =>
    list.map(b => `• ${b.start_time.slice(0, 5)} ${b.customer_name}`).join('\n');

  const toggleDayBlocked = async () => {
    const dStr = toLocalDateString(selectedDate);
    const existing = blockedDates.find(d => d.date === dStr);
    if (
      !existing &&
      dailyBookings.length > 0 &&
      !confirm(
        `ביום הזה יש ${dailyBookings.length} תורים:\n${describeBookings(dailyBookings)}\n\nהיום ייסגר לתורים חדשים בלבד. התורים הקיימים יישארו בתוקף והלקוחות לא יקבלו הודעה.\n\nלסגור את היום?`
      )
    ) return;
    const { error } = existing
      ? await supabase.from('blocked_dates').delete().eq('date', dStr)
      : await supabase.from('blocked_dates').insert([{ date: dStr }]);
    if (error) {
      showToast('שגיאה בעדכון היום', 'error');
      return;
    }
    const [, dMonth, dDay] = dStr.split('-').map(Number);
    await logActivity(existing ? 'day_opened' : 'day_closed', existing ? `היום ${dDay}/${dMonth} נפתח לקביעת תורים` : `היום ${dDay}/${dMonth} נסגר לתורים חדשים`);
    await fetchData();
    showToast(existing ? 'היום נפתח לקביעת תורים' : 'היום נסגר ללקוחות');
  };

  const saveDayHours = async () => {
    if (timeToMinutes(customHoursEndTime) <= timeToMinutes(customHoursStartTime)) {
      showToast('שעת הסגירה חייבת להיות אחרי שעת הפתיחה', 'error');
      return;
    }
    const newStart = timeToMinutes(customHoursStartTime);
    const newEnd = timeToMinutes(customHoursEndTime);
    const outside = dailyBookings.filter(b => timeToMinutes(b.start_time) < newStart || timeToMinutes(b.end_time) > newEnd);
    if (
      outside.length > 0 &&
      !confirm(
        `${outside.length === 1 ? 'תור אחד נמצא' : `${outside.length} תורים נמצאים`} מחוץ לשעות החדשות:\n${describeBookings(outside)}\n\nהתורים יישארו בתוקף. לשמור את השעות?`
      )
    ) return;
    const { error } = await supabase.from('daily_schedules').upsert({ date: toLocalDateString(selectedDate), start_time: customHoursStartTime, end_time: customHoursEndTime });
    if (error) {
      showToast('שגיאה בעדכון שעות העבודה', 'error');
      return;
    }
    await fetchData();
    showToast('שעות העבודה עודכנו');
  };

  const resetDayHours = async () => {
    await supabase.from('daily_schedules').delete().eq('date', toLocalDateString(selectedDate));
    await fetchData();
    const def = defaultHoursFor(toLocalDateString(selectedDate));
    showToast(def.active ? `היום חזר לשעות הקבועות (\u2066${def.start}–${def.end}\u2069)` : 'היום חזר להיות יום חופש קבוע');
  };

  const addDayBreak = async () => {
    if (timeToMinutes(breakEndTime) <= timeToMinutes(breakStartTime)) {
      showToast('שעת הסיום חייבת להיות אחרי שעת ההתחלה', 'error');
      return;
    }
    const bStart = timeToMinutes(breakStartTime);
    const bEnd = timeToMinutes(breakEndTime);
    const overlapping = dailyBookings.filter(b => timeToMinutes(b.start_time) < bEnd && timeToMinutes(b.end_time) > bStart);
    if (
      overlapping.length > 0 &&
      !confirm(
        `ההפסקה חופפת ל${overlapping.length === 1 ? 'תור' : `-${overlapping.length} תורים`}:\n${describeBookings(overlapping)}\n\nהתורים יישארו בתוקף. להוסיף את ההפסקה?`
      )
    ) return;
    const { error } = await supabase.from('blocked_time_slots').insert({ date: toLocalDateString(selectedDate), start_time: breakStartTime, end_time: breakEndTime });
    if (error) {
      showToast('שגיאה בהוספת ההפסקה', 'error');
      return;
    }
    await fetchData();
    showToast('ההפסקה נוספה');
  };

  const removeBreak = async (id?: string) => {
    await supabase.from('blocked_time_slots').delete().eq('id', id);
    await fetchData();
    showToast('ההפסקה הוסרה');
  };

  const reopenDate = async (date: string) => {
    await supabase.from('blocked_dates').delete().eq('date', date);
    await fetchData();
    showToast('היום נפתח מחדש');
  };

  const removeCustomHours = async (date: string) => {
    await supabase.from('daily_schedules').delete().eq('date', date);
    await fetchData();
    showToast('השעות חזרו לברירת המחדל');
  };

  const saveBookingWindow = async () => {
    await handleUpdateMaxCalendarDate();
    setIsEditingRange(false);
  };

  const openWeeklyEditor = () => {
    setWeeklyDraft(JSON.parse(JSON.stringify(weeklyHours)));
    setQuickWeekStart(weeklyHours[0].start);
    setQuickWeekEnd(weeklyHours[0].end);
    setIsWeeklyEditorOpen(true);
  };

  const updateDraftDay = (day: number, patch: Partial<WeeklyHours[number]>) =>
    setWeeklyDraft(prev => ({ ...prev, [day]: { ...prev[day], ...patch } }));

  const saveWeeklyEditor = async () => {
    const invalid = Object.entries(weeklyDraft).find(([, h]) => h.active && timeToMinutes(h.end) <= timeToMinutes(h.start));
    if (invalid) {
      showToast(`ביום ${WEEKDAY_NAMES[Number(invalid[0])]} שעת הסגירה חייבת להיות אחרי שעת הפתיחה`, 'error');
      return;
    }

    // Warn about upcoming bookings that would fall outside the new regular hours (days without custom hours).
    const affected = bookings.filter(b => {
      if (b.date < todayStr || b.customer_phone === ADMIN_PHONE) return false;
      if (dailySchedules.some(ds => ds.date === b.date)) return false;
      const h = weeklyDraft[weekdayOf(b.date)];
      return !h.active || timeToMinutes(b.start_time) < timeToMinutes(h.start) || timeToMinutes(b.end_time) > timeToMinutes(h.end);
    });
    if (
      affected.length > 0 &&
      !confirm(
        `${affected.length === 1 ? 'תור אחד עתידי נמצא' : `${affected.length} תורים עתידיים נמצאים`} מחוץ לשעות החדשות:\n${affected
          .slice(0, 8)
          .map(b => `• ${formatHeDate(b.date)} ${b.start_time.slice(0, 5)} ${b.customer_name}`)
          .join('\n')}${affected.length > 8 ? '\n…' : ''}\n\nהתורים יישארו בתוקף. לשמור את השעות החדשות?`
      )
    ) return;

    setSavingWeekly(true);
    try {
      const { error } = await saveWeeklyHours(weeklyDraft);
      if (error) {
        showToast('שגיאה בשמירת שעות הפעילות', 'error');
        return;
      }
      await logActivity(
        'business_hours_updated',
        `שעות הפעילות הקבועות עודכנו: ${Object.entries(weeklyDraft)
          .map(([d, h]) => `${WEEKDAY_NAMES[Number(d)]} ${h.active ? `${h.start}-${h.end}` : 'סגור'}`)
          .join(', ')}`
      );
      await fetchData();
      setIsWeeklyEditorOpen(false);
      showToast('שעות הפעילות עודכנו. הלקוחות יראו אותן מיד');
    } finally {
      setSavingWeekly(false);
    }
  };

  const openDayEditor = (date?: Date) => {
    if (date) setSelectedDate(date);
    setIsDayEditorOpen(true);
  };

  const shiftSelectedDay = (offset: number) => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + offset);
    setSelectedDate(next);
  };

  const dateFromKey = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  };

  const goToTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setIsMoreOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // After login: keep this device's push registration fresh, and honor ?tab= links from notifications.
  useEffect(() => {
    if (!session) return;
    syncPushSubscription().then(setPushOn).catch(() => setPushOn(false));
    void loadCustomerFlags();
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab === 'approvals' || tab === 'daily' || tab === 'calendar') {
      setActiveTab(tab);
      window.history.replaceState(null, '', '/admin');
    }
  }, [session, loadCustomerFlags]);

  // Guard against double taps that would send duplicate SMS messages.
  const runApprove = async (booking: Booking) => {
    if (processingId || !booking.id) return;
    setProcessingId(booking.id);
    try {
      await handleApproveBooking(booking);
    } finally {
      setProcessingId(null);
    }
  };

  const runReject = async (booking: Booking) => {
    if (processingId || !booking.id) return;
    setProcessingId(booking.id);
    try {
      await handleRejectBooking(booking);
    } finally {
      setProcessingId(null);
    }
  };

  useEffect(() => {
    if (activeTab !== 'daily') return;
    const el = dateStripRef.current?.querySelector<HTMLElement>(`[data-strip-key="${toLocalDateString(selectedDate)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selectedDate, activeTab, session]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
  };

  const bookingDateObjects = useMemo(() => bookings.filter(b => b.status === 'confirmed').map(b => {
    const [y, m, d] = b.date.split('-').map(Number);
    return new Date(y, m - 1, d);
  }), [bookings]);

  const blockedDateObjects = useMemo(() => blockedDates.map(bd => {
    const [y, m, d] = bd.date.split('-').map(Number);
    return new Date(y, m - 1, d);
  }), [blockedDates]);

  const partialDateObjects = useMemo(() => {
    const daysWithSchedules = dailySchedules.filter(ds => {
      if (ds.date === '2035-12-31') return false;
      const def = defaultHoursFor(ds.date);
      return !def.active || ds.start_time.slice(0, 5) !== def.start || ds.end_time.slice(0, 5) !== def.end;
    }).map(ds => ds.date);
    const daysWithBreaks = blockedTimeSlots.map(bts => bts.date);
    const uniqueDays = Array.from(new Set([...daysWithSchedules, ...daysWithBreaks]));
    return uniqueDays.map(dateStr => {
      const [y, m, d] = dateStr.split('-').map(Number);
      return new Date(y, m - 1, d);
    });
  }, [dailySchedules, blockedTimeSlots, defaultHoursFor]);

  const pastDates = useMemo(() => ({ before: new Date(new Date().setHours(0, 0, 0, 0)) }), []);

  const dailyBookings = useMemo(() => bookings.filter(b => b.date === toLocalDateString(selectedDate) && b.customer_phone !== '0508917748').sort((a,b) => a.start_time.localeCompare(b.start_time)), [bookings, selectedDate]);
  const currentDaySchedule = useMemo(() => dailySchedules.find(ds => ds.date === toLocalDateString(selectedDate)), [dailySchedules, selectedDate]);
  const currentDayBreaks = useMemo(() => blockedTimeSlots.filter(bts => bts.date === toLocalDateString(selectedDate)), [blockedTimeSlots, selectedDate]);
  const isFullBlocked = useMemo(() => blockedDates.some(bd => bd.date === toLocalDateString(selectedDate)), [blockedDates, selectedDate]);
  
  const futureBlockedList = useMemo(() => blockedDates.filter(bd => bd.date >= todayStr).sort((a,b) => a.date.localeCompare(b.date)), [blockedDates, todayStr]);
  const futureSchedulesList = useMemo(() => dailySchedules.filter(ds => {
    if (ds.date === '2035-12-31' || ds.date < todayStr) return false;
    const def = defaultHoursFor(ds.date);
    return !def.active || ds.start_time.slice(0, 5) !== def.start || ds.end_time.slice(0, 5) !== def.end;
  }).sort((a,b) => a.date.localeCompare(b.date)), [dailySchedules, todayStr, defaultHoursFor]);
  const futureBreaksList = useMemo(() => blockedTimeSlots.filter(bts => bts.date >= todayStr).sort((a,b) => a.date.localeCompare(b.date)), [blockedTimeSlots, todayStr]);

  const selectedWorkHours = useMemo(() => {
    const def = defaultHoursFor(toLocalDateString(selectedDate));
    const isDayOff = !currentDaySchedule && !def.active;
    const start = currentDaySchedule ? currentDaySchedule.start_time.slice(0, 5) : def.start;
    const end = currentDaySchedule ? currentDaySchedule.end_time.slice(0, 5) : def.end;
    return {
      start,
      end,
      isDayOff,
      startMin: isDayOff ? 0 : timeToMinutes(start),
      endMin: isDayOff ? 0 : timeToMinutes(end),
    };
  }, [currentDaySchedule, defaultHoursFor, selectedDate]);

  // Upcoming availability changes grouped per date, for the availability overview.
  const groupedChanges = useMemo(() => {
    const map = new Map<string, { date: string; blocked: boolean; schedule?: DailySchedule; breaks: BlockedTimeSlot[] }>();
    const entry = (date: string) => {
      if (!map.has(date)) map.set(date, { date, blocked: false, breaks: [] });
      return map.get(date)!;
    };
    futureBlockedList.forEach(bd => { entry(bd.date).blocked = true; });
    futureSchedulesList.forEach(ds => { entry(ds.date).schedule = ds; });
    futureBreaksList.forEach(bts => { entry(bts.date).breaks.push(bts); });
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [futureBlockedList, futureSchedulesList, futureBreaksList]);

  // The booking-window end date as currently saved (not the unsaved input value).
  const savedMaxDate = useMemo(() => {
    const saved = dailySchedules.find(ds => ds.date === '2035-12-31')?.start_time;
    if (saved) return saved.slice(0, 10);
    const d = new Date();
    d.setMonth(d.getMonth() + 2);
    return toLocalDateString(d);
  }, [dailySchedules]);

  const daysUntilMaxDate = useMemo(() => {
    const [y, m, d] = savedMaxDate.split('-').map(Number);
    const target = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86_400_000);
  }, [savedMaxDate]);

  // The manager's most-used custom hours, offered as one-tap presets.
  const hourPresets = useMemo(() => {
    const def = defaultHoursFor(toLocalDateString(selectedDate));
    const defaultKey = `${def.start}-${def.end}`;
    const counts = new Map<string, number>();
    dailySchedules.forEach(ds => {
      if (ds.date === '2035-12-31') return;
      const key = `${ds.start_time.slice(0, 5)}-${ds.end_time.slice(0, 5)}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const frequent = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key]) => key)
      .filter(key => key !== defaultKey)
      .slice(0, 3);
    return [defaultKey, ...frequent].map(key => {
      const [start, end] = key.split('-');
      return { start, end, isDefault: key === defaultKey };
    });
  }, [dailySchedules, defaultHoursFor, selectedDate]);

  // Agenda for the selected day: bookings plus merged free/break blocks within working hours.
  type AgendaItem =
    | { kind: 'booking'; start: number; end: number; booking: Booking }
    | { kind: 'free' | 'break'; start: number; end: number };

  const agendaItems = useMemo(() => {
    const items: AgendaItem[] = [];
    const sortedBookings = [...dailyBookings].sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time));
    const rangeStart = Math.min(selectedWorkHours.startMin, ...sortedBookings.map(b => timeToMinutes(b.start_time)));
    const rangeEnd = Math.max(selectedWorkHours.endMin, ...sortedBookings.map(b => timeToMinutes(b.end_time)));

    let bookingIdx = 0;
    let cursor = rangeStart;
    while (cursor < rangeEnd) {
      const next = sortedBookings[bookingIdx];
      if (next && timeToMinutes(next.start_time) <= cursor) {
        const bStart = timeToMinutes(next.start_time);
        const bEnd = timeToMinutes(next.end_time);
        items.push({ kind: 'booking', start: bStart, end: bEnd, booking: next });
        bookingIdx += 1;
        cursor = Math.max(cursor, bEnd);
        continue;
      }

      const stepEnd = Math.min(cursor + 30 - (cursor % 30 || 0), rangeEnd, next ? timeToMinutes(next.start_time) : rangeEnd);
      const segEnd = stepEnd > cursor ? stepEnd : cursor + 30;
      const outside = cursor < selectedWorkHours.startMin || cursor >= selectedWorkHours.endMin;
      if (!outside) {
        const isBreak = currentDayBreaks.some(bts => cursor >= timeToMinutes(bts.start_time) && cursor < timeToMinutes(bts.end_time));
        const kind = isBreak ? 'break' : 'free';
        const last = items[items.length - 1];
        if (last && last.kind === kind && last.end === cursor) last.end = segEnd;
        else items.push({ kind, start: cursor, end: segEnd });
      }
      cursor = segEnd;
    }
    return items;
  }, [dailyBookings, selectedWorkHours, currentDayBreaks]);

  // Rolling date strip for one-thumb day switching.
  const dateStrip = useMemo(() => {
    const counts = new Map<string, number>();
    bookings.forEach(b => {
      if (b.customer_phone === ADMIN_PHONE) return;
      counts.set(b.date, (counts.get(b.date) || 0) + 1);
    });
    const blocked = new Set(blockedDates.map(bd => bd.date));
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 35 }, (_, i) => {
      const d = new Date(base);
      d.setDate(base.getDate() + i - 3);
      const key = toLocalDateString(d);
      return {
        date: d,
        key,
        dayNum: d.getDate(),
        weekday: d.toLocaleDateString('he-IL', { weekday: 'short' }).replace('יום ', ''),
        count: counts.get(key) || 0,
        blocked: blocked.has(key),
      };
    });
  }, [bookings, blockedDates]);

  const greeting = useMemo(() => {
    const h = Math.floor(nowMinutes / 60);
    if (h < 12) return 'בוקר טוב';
    if (h < 17) return 'צהריים טובים';
    if (h < 21) return 'ערב טוב';
    return 'לילה טוב';
  }, [nowMinutes]);

  // Read-only derivation for the live status banner. Reuses existing state only.
  const todayStatus = useMemo(() => {
    const closedByDate = blockedDates.some(bd => bd.date === todayStr);
    const schedule = dailySchedules.find(ds => ds.date === todayStr);
    const def = defaultHoursFor(todayStr);
    const closed = closedByDate || (!schedule && !def.active);
    const opensAt = schedule ? schedule.start_time.slice(0, 5) : def.start;
    const closesAt = schedule ? schedule.end_time.slice(0, 5) : def.end;
    const openNow =
      !closed && nowMinutes >= timeToMinutes(opensAt) && nowMinutes < timeToMinutes(closesAt);
    const onBreak =
      openNow &&
      blockedTimeSlots.some(
        bts =>
          bts.date === todayStr &&
          nowMinutes >= timeToMinutes(bts.start_time) &&
          nowMinutes < timeToMinutes(bts.end_time)
      );
    const upcoming = bookings
      .filter(
        b =>
          b.date === todayStr &&
          b.status === 'confirmed' &&
          b.customer_phone !== '0508917748' &&
          timeToMinutes(b.start_time) >= nowMinutes
      )
      .sort((a, b) => a.start_time.localeCompare(b.start_time));

    return { closed, opensAt, closesAt, openNow, onBreak, nextBooking: upcoming[0] ?? null };
  }, [blockedDates, dailySchedules, blockedTimeSlots, bookings, todayStr, nowMinutes, defaultHoursFor]);

  // Next Up Spotlight — today's next confirmed booking relative to now (additive UI only).
  const nextUpSpotlight = useMemo(() => {
    const todayConfirmed = bookings
      .filter(
        (b) =>
          b.date === todayStr &&
          b.status === 'confirmed' &&
          b.customer_phone !== '0508917748'
      )
      .sort((a, b) => a.start_time.localeCompare(b.start_time));

    if (todayConfirmed.length === 0) {
      return { state: 'empty' as const, booking: null as Booking | null, minutesUntil: 0 };
    }

    const live = todayConfirmed.find((b) => {
      const start = timeToMinutes(b.start_time);
      const end = timeToMinutes(b.end_time);
      return nowMinutes >= start && nowMinutes < end;
    });
    if (live) {
      return { state: 'live' as const, booking: live, minutesUntil: 0 };
    }

    const upcoming = todayConfirmed.find((b) => timeToMinutes(b.start_time) >= nowMinutes);
    if (upcoming) {
      return {
        state: 'upcoming' as const,
        booking: upcoming,
        minutesUntil: timeToMinutes(upcoming.start_time) - nowMinutes,
      };
    }

    return { state: 'done' as const, booking: null as Booking | null, minutesUntil: 0 };
  }, [bookings, todayStr, nowMinutes]);

  // Pure client analytics — maps confirmed bookings to service prices (no schema changes).
  const analytics = useMemo(() => {
    const priceById = new Map<string, number>();
    const priceByTitle = new Map<string, number>();
    dbServices.forEach((s) => {
      const p = parsePrice(s.price);
      if (s.id) priceById.set(String(s.id), p);
      if (s.title) priceByTitle.set(String(s.title).trim(), p);
    });

    const priceFor = (b: Booking) => {
      if (b.service_id && priceById.has(String(b.service_id))) return priceById.get(String(b.service_id))!;
      if (b.service_title && priceByTitle.has(b.service_title.trim())) return priceByTitle.get(b.service_title.trim())!;
      return 0;
    };

    const durationFor = (b: Booking) => {
      if (typeof b.service_duration === 'number' && b.service_duration > 0) return b.service_duration;
      const start = timeToMinutes(b.start_time);
      const end = timeToMinutes(b.end_time);
      return Math.max(0, end - start);
    };

    const monthPrefix = todayStr.slice(0, 7); // YYYY-MM
    const confirmed = bookings.filter(
      (b) => b.status === 'confirmed' && b.customer_phone !== '0508917748'
    );

    let todayRevenue = 0;
    let monthRevenue = 0;
    let todayWorkMinutes = 0;
    let completedToday = 0;
    const serviceCounts: Record<string, number> = {};

    confirmed.forEach((b) => {
      const price = priceFor(b);
      if (b.date === todayStr) {
        todayRevenue += price;
        todayWorkMinutes += durationFor(b);
        if (timeToMinutes(b.end_time) <= nowMinutes) completedToday += 1;
      }
      if (b.date.startsWith(monthPrefix)) {
        monthRevenue += price;
      }
      const title = (b.service_title || '').trim() || 'לא מוגדר';
      serviceCounts[title] = (serviceCounts[title] || 0) + 1;
    });

    let topService = '—';
    let topCount = 0;
    Object.entries(serviceCounts).forEach(([title, count]) => {
      if (count > topCount) {
        topCount = count;
        topService = title;
      }
    });

    return { todayRevenue, monthRevenue, todayWorkMinutes, topService, completedToday };
  }, [bookings, dbServices, todayStr, nowMinutes]);

  useEffect(() => {
    if (!isAnalyticsOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsAnalyticsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [isAnalyticsOpen]);

  // Dynamic free slots for Smart Manual Booking modal
  const manualAvailableSlots = useMemo(() => {
    const dateStr = manualBookingForm.date;
    const service = dbServices.find((s) => s.id === manualBookingForm.serviceId);
    if (!dateStr || !service) return [] as string[];

    if (blockedDates.some((bd) => bd.date === dateStr)) return [] as string[];

    const duration = Number(service.duration_minutes) || 30;
    const schedule = dailySchedules.find((ds) => ds.date === dateStr && ds.date !== '2035-12-31');
    const def = defaultHoursFor(dateStr);
    const workStart = schedule ? timeToMinutes(schedule.start_time) : def.active ? timeToMinutes(def.start) : 0;
    const workEnd = schedule ? timeToMinutes(schedule.end_time) : def.active ? timeToMinutes(def.end) : 0;

    const dayBreaks = blockedTimeSlots
      .filter((bts) => bts.date === dateStr)
      .map((bts) => ({ start: timeToMinutes(bts.start_time), end: timeToMinutes(bts.end_time) }));

    const dayBookings = bookings
      .filter(
        (b) =>
          b.date === dateStr &&
          (b.status === 'confirmed' || b.status === 'pending') &&
          b.customer_phone !== '0508917748'
      )
      .map((b) => ({ start: timeToMinutes(b.start_time), end: timeToMinutes(b.end_time) }));

    const slots: string[] = [];
    const isToday = dateStr === todayStr;
    for (let pos = workStart; pos + duration <= workEnd; pos += 30) {
      if (isToday && pos <= nowMinutes) continue;
      const slotEnd = pos + duration;
      const overlapsBreak = dayBreaks.some((br) => pos < br.end && slotEnd > br.start);
      const overlapsBooking = dayBookings.some((bk) => pos < bk.end && slotEnd > bk.start);
      if (!overlapsBreak && !overlapsBooking) slots.push(minutesToTime(pos));
    }
    return slots;
  }, [
    defaultHoursFor,
    manualBookingForm.date,
    manualBookingForm.serviceId,
    dbServices,
    blockedDates,
    dailySchedules,
    blockedTimeSlots,
    bookings,
    todayStr,
    nowMinutes,
  ]);

  // Clear selected start time if it becomes unavailable after date/service change
  useEffect(() => {
    if (
      manualBookingForm.startTime &&
      !manualAvailableSlots.includes(manualBookingForm.startTime)
    ) {
      setManualBookingForm((prev) => ({ ...prev, startTime: '' }));
    }
  }, [manualAvailableSlots, manualBookingForm.startTime]);

  if (checkingAuth) return null;
  if (!session) {
    return (
      <LoginForm
        onLoginSuccess={(nextSession) => {
          setSession(nextSession);
          fetchData();
        }}
      />
    );
  }

  const selectedDateStr = toLocalDateString(selectedDate);
  // On a closed day only the bookings that were kept are shown.
  const visibleAgenda = isFullBlocked ? agendaItems.filter(item => item.kind === 'booking') : agendaItems;
  const isSelectedToday = selectedDateStr === todayStr;

  const dayPickerModifiers = { hasBooking: bookingDateObjects, blocked: blockedDateObjects, partial: partialDateObjects, past: pastDates };
  const dayPickerModifiersClassNames = { hasBooking: 'rdp-day_hasBooking', blocked: 'rdp-day_blocked', partial: 'rdp-day_partial', past: 'rdp-day_past' };

  const NAV_TABS: { id: AdminTab | 'more' | 'add'; label: string; icon: LucideIcon; badge?: number }[] = [
    { id: 'daily', label: 'היומן שלי', icon: CalendarDays },
    { id: 'approvals', label: 'בקשות', icon: Bell, badge: pendingApprovals.length },
    { id: 'add', label: 'תור חדש', icon: Plus },
    { id: 'calendar', label: 'זמינות', icon: Sliders },
    { id: 'more', label: 'עוד', icon: LayoutGrid },
  ];
  const isMoreTabActive = activeTab === 'customers' || activeTab === 'services' || activeTab === 'activity';

  const calendarLegend = (
    <div className={`mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t ${HAIRLINE} pt-3`}>
      {[
        { color: GOLD, label: 'יש תורים' },
        { color: '#fca5a5', label: 'יום סגור' },
        { color: 'transparent', label: 'שעות מותאמות', ring: true },
      ].map(item => (
        <div key={item.label} className="flex items-center gap-1.5">
          <span
            className={`h-2.5 w-2.5 rounded-full ${item.ring ? 'ring-[1.5px] ring-inset ring-amber-600/50' : ''}`}
            style={{ background: item.color }}
          />
          <span className="text-[12.5px] font-medium text-stone-500">{item.label}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div dir="rtl" className="min-h-[100dvh] bg-[#F6F1EA] pb-[calc(7rem+env(safe-area-inset-bottom))] text-right text-stone-800 antialiased selection:bg-[#C29B76]/15">

      <style jsx global>{`
        @keyframes adarFadeUp {
          from { opacity: 0; transform: translateY(7px); }
          to   { opacity: 1; transform: none; }
        }
        @keyframes adarPop {
          from { opacity: 0; transform: scale(0.965); }
          to   { opacity: 1; transform: none; }
        }
        @keyframes adarToastIn {
          from { opacity: 0; transform: translateY(-12px) scale(0.96); }
          to   { opacity: 1; transform: none; }
        }
        @keyframes adarSheetUp {
          from { transform: translateY(100%); }
          to   { transform: translateY(0); }
        }
        .anim-fade-up { animation: adarFadeUp .38s cubic-bezier(.22,1,.36,1) both; }
        .anim-pop     { animation: adarPop .24s cubic-bezier(.22,1,.36,1) both; }
        .anim-toast   { animation: adarToastIn .3s cubic-bezier(.22,1,.36,1) both; }
        .anim-sheet   { animation: adarSheetUp .34s cubic-bezier(.22,1,.36,1) both; }
        @media (min-width: 640px) {
          .anim-sheet { animation: adarPop .24s cubic-bezier(.22,1,.36,1) both; }
        }
        @media (prefers-reduced-motion: reduce) {
          .anim-fade-up, .anim-pop, .anim-toast, .anim-sheet { animation: none; }
        }
        html { -webkit-tap-highlight-color: transparent; }
        .date-strip { scroll-snap-type: x proximity; scroll-padding-inline: 1rem; }
        .date-strip > * { scroll-snap-align: start; }

        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }

        /* ---- react-day-picker v9 ---- */
        .rdp-root {
          --rdp-accent-color: ${GOLD};
          --rdp-accent-background-color: #F8EFE6;
          --rdp-today-color: ${GOLD_DEEP};
          --rdp-day-height: 42px;
          --rdp-day-width: 42px;
          --rdp-day_button-height: 40px;
          --rdp-day_button-width: 40px;
          --rdp-day_button-border-radius: 9999px;
          --rdp-day_button-border: 1px solid transparent;
          --rdp-selected-border: none;
          --rdp-nav_button-height: 1.75rem;
          --rdp-nav_button-width: 1.75rem;
          --rdp-outside-opacity: 0.3;
          margin: 0 auto;
          font-feature-settings: 'tnum';
        }
        .rdp-months { justify-content: center; }
        .rdp-month_caption {
          font-weight: 700;
          font-size: 1rem;
          color: #0f172a;
        }
        .rdp-weekday {
          font-size: 0.75rem;
          font-weight: 600;
          color: #94a3b8;
          padding: 0.4rem 0;
        }
        .rdp-day_button {
          position: relative;
          font-weight: 600;
          font-size: 0.9375rem;
          letter-spacing: -0.01em;
          transition: background .2s ease, color .2s ease, box-shadow .2s ease;
        }
        .rdp-selected .rdp-day_button {
          background: ${GOLD};
          color: #fff;
          font-weight: 600;
          box-shadow: 0 4px 14px -2px rgba(194,155,118,.5);
        }
        .rdp-today:not(.rdp-selected) .rdp-day_button {
          color: ${GOLD_DEEP};
          font-weight: 700;
        }
        /* Radiant gold booking dot, kept clear of the circular day fill. */
        .rdp-day_hasBooking:not(.rdp-selected) .rdp-day_button::after {
          content: '';
          position: absolute;
          bottom: 1px;
          left: 50%;
          transform: translateX(-50%);
          width: 4.5px;
          height: 4.5px;
          background: radial-gradient(circle, #E9CBA9 0%, ${GOLD} 60%, ${GOLD_DEEP} 100%);
          border-radius: 9999px;
          box-shadow: 0 0 0 1.5px rgba(194,155,118,.18), 0 0 6px 1px rgba(194,155,118,.55);
        }
        /* Pastel block indicators. */
        .rdp-day_blocked:not(.rdp-selected) .rdp-day_button {
          background: #fee2e2;
          color: #ef4444;
          box-shadow: inset 0 0 0 1px rgba(239,68,68,.12);
        }
        .rdp-day_partial:not(.rdp-selected):not(.rdp-day_blocked) .rdp-day_button {
          box-shadow: inset 0 0 0 1.5px rgba(217,119,6,.35);
        }
        .rdp-day_beyond:not(.rdp-selected):not(.rdp-day_past) .rdp-day_button {
          background-image: repeating-linear-gradient(135deg, #e2e8f0 0 2px, transparent 2px 6px);
          color: #94a3b8;
        }
        .rdp-day_past:not(.rdp-selected) .rdp-day_button {
          color: #cbd5e1;
        }
        .rdp-chevron { fill: ${GOLD}; }

        /* ---- Mobile polish: calendar (ניהול) tab only ---- */
        .admin-mgmt-calendar {
          width: 100%;
          max-width: 100%;
        }
        .admin-mgmt-calendar .rdp-root {
          width: 100%;
          max-width: 100%;
          margin: 0;
          --rdp-day-height: 2.75rem;
          --rdp-day-width: 14.28%;
          --rdp-day_button-height: 2.75rem;
          --rdp-day_button-width: 100%;
          --rdp-day_button-border-radius: 9999px;
        }
        @media (min-width: 640px) {
          .admin-mgmt-calendar .rdp-root {
            --rdp-day-height: 3rem;
            --rdp-day_button-height: 3rem;
          }
        }
        .admin-mgmt-calendar .rdp-months,
        .admin-mgmt-calendar .rdp-month,
        .admin-mgmt-calendar .rdp-month_grid {
          width: 100%;
          max-width: 100%;
        }
        .admin-mgmt-calendar .rdp-month_grid {
          table-layout: fixed;
          width: 100%;
          border-collapse: separate;
          border-spacing: 0 0.35rem;
        }
        .admin-mgmt-calendar .rdp-weekdays {
          width: 100%;
        }
        .admin-mgmt-calendar .rdp-weekday {
          font-size: 0.6875rem;
          font-weight: 600;
          letter-spacing: 0.04em;
          color: #94a3b8;
          text-align: center;
          padding: 0.55rem 0 0.65rem;
          vertical-align: middle;
        }
        .admin-mgmt-calendar .rdp-day {
          width: 14.28%;
          padding: 0.15rem 0.1rem;
          vertical-align: middle;
        }
        .admin-mgmt-calendar .rdp-day_button {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          min-height: 2.75rem;
          height: 2.75rem;
          font-size: 1rem;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          letter-spacing: -0.02em;
        }
        @media (min-width: 640px) {
          .admin-mgmt-calendar .rdp-day_button {
            min-height: 3rem;
            height: 3rem;
            font-size: 1.125rem;
          }
        }
        .admin-mgmt-calendar .rdp-day_hasBooking:not(.rdp-selected) .rdp-day_button::after {
          bottom: 0.2rem;
          width: 5px;
          height: 5px;
        }
        .admin-mgmt-calendar .rdp-month_caption {
          font-size: 0.9375rem;
          font-weight: 600;
          padding-bottom: 0.35rem;
        }
      `}</style>

      {/* ---------------- Toast ---------------- */}
      {toast && (
        <div key={toast.id} className="anim-toast pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-[300] flex justify-center px-4">
          <div
            role="status"
            className={`pointer-events-auto flex max-w-[24rem] items-center gap-3 rounded-2xl px-4 py-3.5 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.3)] ${
              toast.tone === 'error' ? 'bg-red-600 text-white' : 'bg-stone-900 text-white'
            }`}
          >
            {toast.tone === 'error' ? <AlertTriangle size={18} className="shrink-0" /> : <CheckCheck size={18} className="shrink-0 text-emerald-300" />}
            <p className="whitespace-pre-line text-[14.5px] font-medium leading-snug">{toast.message}</p>
          </div>
        </div>
      )}

      {/* ---------------- Header ---------------- */}
      <header className={`sticky top-0 z-[100] border-b ${HAIRLINE} bg-[#F6F1EA]/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl`}>
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-stone-500">
              <span dir="ltr" className="text-[14px] italic text-[#8B6747]" style={{ fontFamily: 'var(--font-playfair), Georgia, serif' }}>Adar Cosmetics</span>
              <span className="text-stone-300">·</span>
              {formatHeWeekday(todayStr)} {formatHeDate(todayStr)}
            </p>
            <h1 className="truncate text-[22px] font-bold leading-tight tracking-tight text-stone-900">{greeting}, אדר</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              aria-label="רענון נתונים"
              className={`${ACTION_CIRCLE} bg-white text-stone-600 ring-1 ring-inset ring-stone-900/[0.07]`}
            >
              <RefreshCw size={18} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={() => setIsAnalyticsOpen(true)}
              aria-label="תובנות והכנסות"
              className={`${ACTION_CIRCLE} bg-white text-[#8B6747] ring-1 ring-inset ring-stone-900/[0.07]`}
            >
              <BarChart3 size={18} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto mt-4 max-w-3xl space-y-4 px-4">

        {/* ======================= APPROVALS ======================= */}
        {activeTab === 'approvals' && (
          <div className="anim-fade-up space-y-3">
            <div className="px-1">
              <h2 className="text-[24px] font-bold leading-tight tracking-tight text-stone-900">
                בקשות לאישור
                {pendingApprovals.length > 0 && (
                  <span className="mr-2 inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-amber-500 px-2 align-middle text-[14px] font-bold text-white">
                    {pendingApprovals.length}
                  </span>
                )}
              </h2>
              <p className="mt-1 text-[14px] leading-relaxed text-stone-500">
                השעה שמורה ללקוחה עד שתאשרי או תדחי. באישור נשלח אליה SMS אוטומטי.
              </p>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className={CARD}>
                <EmptyState icon={Inbox} title="הכל מעודכן" description="אין בקשות שממתינות לאישור כרגע." />
              </div>
            ) : (
              pendingApprovals.map((app, index) => {
                const busy = processingId === app.id;
                return (
                  <article
                    key={app.id}
                    style={{ animationDelay: `${Math.min(index, 10) * 40}ms` }}
                    className={`anim-fade-up overflow-hidden ${CARD}`}
                  >
                    <div className="flex items-start gap-3 p-4">
                      <div className="flex w-[4.5rem] shrink-0 flex-col items-center rounded-2xl bg-amber-50 px-1 py-2.5 ring-1 ring-inset ring-amber-600/15">
                        <span className="text-[12px] font-semibold text-amber-700">{formatHeWeekday(app.date).replace('יום ', '')}</span>
                        <span className="mt-0.5 text-[21px] font-bold leading-none tabular-nums text-stone-900">{app.start_time.slice(0, 5)}</span>
                        <span className="mt-1 text-[12px] text-stone-500">{formatHeDate(app.date)}</span>
                      </div>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <h3 className="truncate text-[18px] font-bold leading-tight text-stone-900">{app.customer_name}</h3>
                        <p className="mt-1 truncate text-[14.5px] font-medium text-[#8B6747]">{app.service_title}</p>
                        <p className="mt-1 text-[13px] tabular-nums text-stone-500">
                          <TimeRange start={app.start_time.slice(0, 5)} end={app.end_time.slice(0, 5)} /> · <span dir="ltr">{app.customer_phone}</span>
                        </p>
                      </div>
                      <a
                        href={`tel:${app.customer_phone}`}
                        aria-label={`חיוג ל${app.customer_name}`}
                        className={`${ACTION_CIRCLE} bg-stone-100 text-stone-700`}
                      >
                        <Phone size={18} />
                      </a>
                    </div>
                    <div className={`flex gap-2 border-t ${HAIRLINE} bg-stone-50/60 p-3`}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runApprove(app)}
                        className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-[15px] font-semibold text-white shadow-[0_4px_14px_-4px_rgba(5,150,105,0.55)] transition-all active:scale-[0.98] disabled:opacity-60"
                      >
                        {busy ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                        אישור ושליחת SMS
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runReject(app)}
                        className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-white px-5 text-[15px] font-semibold text-red-600 ring-1 ring-inset ring-red-600/20 transition-all active:scale-[0.98] disabled:opacity-60"
                      >
                        <X size={17} /> דחייה
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}

        {/* ======================= DAILY ======================= */}
        {activeTab === 'daily' && (
          <div className="anim-fade-up space-y-5">
            {/* Today hero: live status, next client and key numbers */}
            <section className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-[#33281F] via-stone-900 to-[#171311] p-4 text-white shadow-[0_16px_40px_-16px_rgba(28,25,23,0.7)]">
              <div aria-hidden="true" className="pointer-events-none absolute -left-16 -top-20 h-56 w-56 rounded-full bg-[#C29B76]/25 blur-3xl" />
              <div className="relative">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[13px] font-semibold">
                    <span className="relative flex h-2 w-2">
                      {todayStatus.openNow && !todayStatus.onBreak && (
                        <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/70" />
                      )}
                      <span
                        className={`relative h-2 w-2 rounded-full ${
                          todayStatus.closed ? 'bg-red-400' : todayStatus.onBreak ? 'bg-amber-400' : todayStatus.openNow ? 'bg-emerald-400' : 'bg-stone-400'
                        }`}
                      />
                    </span>
                    {todayStatus.closed ? 'היום סגור' : todayStatus.onBreak ? 'בהפסקה' : todayStatus.openNow ? 'פתוח עכשיו' : 'סגור כרגע'}
                    {!todayStatus.closed && (
                      <span className="font-normal tabular-nums text-white/60"><TimeRange start={todayStatus.opensAt} end={todayStatus.closesAt} /></span>
                    )}
                  </span>
                </div>

                {nextUpSpotlight.booking ? (
                  <div className="mt-4">
                    <p className="text-[13.5px] font-medium text-white/60">
                      {nextUpSpotlight.state === 'live'
                        ? 'מתקיים עכשיו'
                        : nextUpSpotlight.minutesUntil > 0
                          ? `התור הבא בעוד ${formatCountdown(nextUpSpotlight.minutesUntil)}`
                          : 'התור הבא'}
                      {' · '}
                      <TimeRange start={nextUpSpotlight.booking.start_time} end={nextUpSpotlight.booking.end_time} className="text-white/80" />
                    </p>
                    <div className="mt-1 flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate text-[26px] font-bold leading-tight tracking-tight">{nextUpSpotlight.booking.customer_name}</h2>
                        <p className="mt-0.5 truncate text-[14.5px] text-[#E9CBA9]">{nextUpSpotlight.booking.service_title}</p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <a
                          href={`tel:${nextUpSpotlight.booking.customer_phone}`}
                          aria-label="חיוג ללקוחה"
                          className={`${ACTION_CIRCLE} bg-white/10 text-white`}
                        >
                          <Phone size={19} />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            const b = nextUpSpotlight.booking!;
                            const text = encodeURIComponent(`היי ${b.customer_name}, מחכה לך בקליניקה 💕`);
                            window.open(whatsappLink(b.customer_phone, text));
                          }}
                          aria-label="וואטסאפ ללקוחה"
                          className={`${ACTION_CIRCLE} bg-emerald-500 text-white`}
                        >
                          <MessageCircle size={19} />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-[19px] font-semibold leading-snug">
                    {nextUpSpotlight.state === 'done' ? 'סיימת את כל התורים להיום ✨' : 'אין תורים מאושרים להיום'}
                  </p>
                )}

                <div className="mt-4 flex gap-2">
                  <MetricTile
                    label="תורים היום"
                    value={bookings.filter(b => b.date === todayStr && b.status === 'confirmed' && b.customer_phone !== ADMIN_PHONE).length}
                  />
                  <MetricTile
                    label="ממתינות"
                    value={pendingApprovals.length}
                    highlight={pendingApprovals.length > 0}
                    onClick={() => goToTab('approvals')}
                  />
                  <MetricTile label="צפי היום" value={formatILS(analytics.todayRevenue)} onClick={() => setIsAnalyticsOpen(true)} />
                </div>
              </div>
            </section>

            {/* Day picker strip */}
            <section>
              <div className="mb-3 flex items-end justify-between gap-2 px-1">
                <div className="min-w-0">
                  <h2 className="truncate text-[22px] font-bold leading-tight tracking-tight text-stone-900">
                    {isSelectedToday ? 'היום' : formatHeWeekday(selectedDateStr)}
                  </h2>
                  <p className="mt-0.5 text-[14px] text-stone-500">
                    {formatHeDate(selectedDateStr)} · {dailyBookings.length === 0 ? 'אין תורים' : dailyBookings.length === 1 ? 'תור אחד' : `${dailyBookings.length} תורים`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!isSelectedToday && (
                    <button
                      type="button"
                      onClick={() => setSelectedDate(new Date())}
                      className="h-11 rounded-full bg-[#C29B76]/15 px-4 text-[14px] font-semibold text-[#8B6747] transition-all active:scale-95"
                    >
                      להיום
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsQuickCalendarOpen(true)}
                    aria-label="בחירת תאריך מלוח שנה"
                    className={`${ACTION_CIRCLE} bg-white text-stone-700 ring-1 ring-inset ring-stone-900/[0.08]`}
                  >
                    <CalendarIcon size={19} />
                  </button>
                </div>
              </div>

              <div ref={dateStripRef} className="date-strip no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
                {dateStrip.map((d) => {
                  const active = d.key === selectedDateStr;
                  const isToday = d.key === todayStr;
                  const isSaturday = d.date.getDay() === 6;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      data-strip-key={d.key}
                      onClick={() => setSelectedDate(new Date(d.date))}
                      aria-label={`${d.weekday} ${d.dayNum}${d.count ? `, ${d.count} תורים` : ''}`}
                      aria-pressed={active}
                      className={`flex h-[4.75rem] w-[3.5rem] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl transition-all active:scale-95 ${
                        active
                          ? 'bg-stone-900 text-white shadow-[0_8px_20px_-8px_rgba(28,25,23,0.7)]'
                          : d.blocked
                            ? 'bg-red-50 text-red-400 ring-1 ring-inset ring-red-600/10'
                            : isSaturday
                              ? 'bg-transparent text-stone-300'
                              : 'bg-white text-stone-800 ring-1 ring-inset ring-stone-900/[0.07]'
                      }`}
                    >
                      <span className={`text-[12.5px] font-semibold leading-none ${active ? 'text-white/70' : isToday ? 'text-[#A57E5C]' : 'opacity-70'}`}>
                        {isToday ? 'היום' : d.weekday}
                      </span>
                      <span className="text-[20px] font-bold leading-none tabular-nums">{d.dayNum}</span>
                      <span className="flex h-1.5 items-center gap-0.5">
                        {Array.from({ length: Math.min(d.count, 3) }).map((_, i) => (
                          <span key={i} className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-[#E9CBA9]' : 'bg-[#C29B76]'}`} />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Agenda */}
            <section className={`${CARD} p-3`}>
              {isFullBlocked && dailyBookings.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-400">
                    <Lock size={24} />
                  </div>
                  <div>
                    <p className="text-[18px] font-bold text-stone-800">היום סגור</p>
                    <p className="mt-1 text-[14px] text-stone-500">לקוחות לא יכולות לקבוע תורים בתאריך הזה.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDayEditor()}
                    className="mt-1 h-11 rounded-full bg-stone-100 px-5 text-[14px] font-semibold text-stone-700 active:scale-95"
                  >
                    עריכת היום
                  </button>
                </div>
              ) : (
                <>
                  {isFullBlocked && (
                    <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-red-50 py-2 pl-2 pr-3 ring-1 ring-inset ring-red-600/10">
                      <span className="flex min-w-0 items-center gap-2">
                        <Lock size={17} className="shrink-0 text-red-500" />
                        <span className="min-w-0">
                          <span className="block text-[14.5px] font-bold text-red-700">היום סגור לתורים חדשים</span>
                          <span className="block text-[12.5px] text-red-600/80">התורים הקיימים נשארים בתוקף</span>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => openDayEditor()}
                        className="h-9 shrink-0 rounded-full bg-white px-3 text-[13.5px] font-semibold text-red-700 active:scale-95"
                      >
                        עריכה
                      </button>
                    </div>
                  )}
                  <div className={`mb-3 flex items-center justify-between gap-2 border-b ${HAIRLINE} px-1 pb-3 ${isFullBlocked ? 'hidden' : ''}`}>
                    <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-stone-500">
                      <Clock size={15} />
                      {selectedWorkHours.isDayOff
                        ? 'יום חופש קבוע'
                        : <>שעות פעילות <span className="tabular-nums"><TimeRange start={selectedWorkHours.start} end={selectedWorkHours.end} /></span></>}
                    </span>
                    <button
                      type="button"
                      onClick={() => openDayEditor()}
                      className="h-9 rounded-full px-3 text-[13.5px] font-semibold text-[#8B6747] active:bg-[#C29B76]/10"
                    >
                      עריכה
                    </button>
                  </div>

                  {visibleAgenda.length === 0 ? (
                    <EmptyState icon={CalendarDays} title="אין שעות פעילות" description="לא הוגדרו שעות עבודה ליום הזה." />
                  ) : (
                    <ol className="space-y-2">
                      {visibleAgenda.map((item) => {
                        const showNow = isSelectedToday && nowMinutes >= item.start && nowMinutes < item.end;
                        const nowLine = showNow ? (
                          <li aria-hidden="true" className="flex items-center gap-2 px-1 py-0.5">
                            <span className="text-[12.5px] font-bold tabular-nums text-[#A57E5C]">{minutesToTime(nowMinutes)}</span>
                            <span className="h-2.5 w-2.5 rounded-full bg-[#C29B76] shadow-[0_0_0_4px_rgba(194,155,118,0.2)]" />
                            <span className="h-px flex-1 bg-gradient-to-l from-[#C29B76]/70 to-transparent" />
                          </li>
                        ) : null;
                        const key = `${item.kind}-${item.start}`;

                        if (item.kind === 'booking') {
                          const b = item.booking;
                          const pending = b.status === 'pending';
                          const busy = processingId === b.id;
                          return (
                            <Fragment key={key}>
                              {nowLine}
                              <li className={`relative overflow-hidden rounded-2xl border bg-white ${pending ? 'border-amber-300' : 'border-stone-900/[0.08]'}`}>
                                <span aria-hidden="true" className={`absolute inset-y-0 right-0 w-1.5 ${pending ? 'bg-amber-400' : GOLD_GRADIENT}`} />
                                <div className="flex gap-3 py-3.5 pl-3.5 pr-5">
                                  <div className="w-14 shrink-0 text-center">
                                    <p className="text-[19px] font-bold leading-none tabular-nums text-stone-900">{b.start_time.slice(0, 5)}</p>
                                    <p className="mt-1.5 text-[13px] leading-none tabular-nums text-stone-400">{b.end_time.slice(0, 5)}</p>
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <h3 className="min-w-0 truncate text-[17px] font-bold leading-tight text-stone-900">{b.customer_name}</h3>
                                      <StatusChip status={b.status} />
                                    </div>
                                    <p className="mt-1 truncate text-[14px] font-medium text-[#8B6747]">{b.service_title}</p>
                                    <p className="mt-0.5 text-[12.5px] tabular-nums text-stone-400">{item.end - item.start} דק&apos;</p>
                                  </div>
                                </div>
                                <div className={`flex gap-2 border-t ${HAIRLINE} px-3 py-2.5`}>
                                  {pending && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => runApprove(b)}
                                      className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-[14px] font-semibold text-white active:scale-95 disabled:opacity-60"
                                    >
                                      {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />} אישור
                                    </button>
                                  )}
                                  <a
                                    href={`tel:${b.customer_phone}`}
                                    className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-stone-100 text-[14px] font-semibold text-stone-700 active:scale-95"
                                  >
                                    <Phone size={16} /> חיוג
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => window.open(whatsappLink(b.customer_phone))}
                                    className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-50 text-[14px] font-semibold text-emerald-700 active:scale-95"
                                  >
                                    <MessageCircle size={16} /> וואטסאפ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCancelBooking(b)}
                                    aria-label={`ביטול התור של ${b.customer_name}`}
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-500 active:scale-95"
                                  >
                                    <Trash2 size={17} />
                                  </button>
                                </div>
                              </li>
                            </Fragment>
                          );
                        }

                        if (item.kind === 'break') {
                          return (
                            <Fragment key={key}>
                              {nowLine}
                              <li className="flex items-center justify-between rounded-2xl bg-amber-50 px-4 py-3 ring-1 ring-inset ring-amber-600/10">
                                <span className="flex items-center gap-2 text-[14.5px] font-semibold text-amber-800">
                                  <Coffee size={17} /> הפסקה
                                </span>
                                <span className="text-[14px] font-medium tabular-nums text-amber-700">
                                  <TimeRange start={minutesToTime(item.start)} end={minutesToTime(item.end)} />
                                </span>
                              </li>
                            </Fragment>
                          );
                        }

                        const isPast = selectedDateStr < todayStr || (isSelectedToday && item.end <= nowMinutes);
                        const freeStart = isSelectedToday && !isPast ? Math.max(item.start, Math.ceil((nowMinutes + 1) / 30) * 30) : item.start;
                        return (
                          <Fragment key={key}>
                            {nowLine}
                            <li>
                              {isPast ? (
                                <div className="flex items-center justify-between rounded-2xl bg-stone-50 px-4 py-3 text-[14px] text-stone-400">
                                  <span className="tabular-nums"><TimeRange start={minutesToTime(item.start)} end={minutesToTime(item.end)} /></span>
                                  <span>לא נוצל</span>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openManualBookingModal(freeStart < item.end ? minutesToTime(freeStart) : '')}
                                  className="flex w-full items-center justify-between gap-2 rounded-2xl border border-dashed border-stone-300 px-4 py-3 text-right transition-all active:scale-[0.99] active:bg-stone-50"
                                >
                                  <span className="flex items-center gap-2.5">
                                    <span className="text-[14.5px] font-semibold tabular-nums text-stone-600">
                                      <TimeRange start={minutesToTime(item.start)} end={minutesToTime(item.end)} />
                                    </span>
                                    <span className="text-[14px] text-stone-400">פנוי</span>
                                  </span>
                                  <span className="flex items-center gap-1 text-[14px] font-semibold text-[#8B6747]">
                                    <Plus size={16} /> קביעת תור
                                  </span>
                                </button>
                              )}
                            </li>
                          </Fragment>
                        );
                      })}
                    </ol>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {/* ======================= CALENDAR ======================= */}
        {activeTab === 'calendar' && (
          <div className="anim-fade-up space-y-4">
            <div className="px-1">
              <h2 className="text-[24px] font-bold leading-tight tracking-tight text-stone-900">זמינות</h2>
              <p className="mt-1 text-[14px] leading-relaxed text-stone-500">הקישי על יום בלוח כדי לפתוח, לסגור או לשנות לו שעות.</p>
            </div>

            {/* Booking window */}
            <section className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-[#33281F] via-stone-900 to-[#171311] p-4 text-white shadow-[0_16px_40px_-16px_rgba(28,25,23,0.7)]">
              <div aria-hidden="true" className="pointer-events-none absolute -left-16 -top-20 h-52 w-52 rounded-full bg-[#C29B76]/25 blur-3xl" />
              <div className="relative">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-medium text-white/60">
                      <CalendarRange size={15} /> היומן פתוח ללקוחות עד
                    </p>
                    <p className="mt-1 text-[24px] font-bold leading-tight tracking-tight">
                      {formatHeWeekday(savedMaxDate).replace('יום ', '')}, {formatHeDate(savedMaxDate)}
                    </p>
                    <p className="mt-0.5 text-[13.5px] text-[#E9CBA9]">
                      {daysUntilMaxDate > 0 ? `עוד ${daysUntilMaxDate} ימים קדימה` : daysUntilMaxDate === 0 ? 'היום הוא היום האחרון' : 'היומן סגור לקביעת תורים חדשים'}
                    </p>
                  </div>
                  {!isEditingRange && (
                    <button
                      type="button"
                      onClick={() => { setMaxCalendarOpenDate(savedMaxDate); setIsEditingRange(true); }}
                      className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-4 text-[14px] font-semibold text-white transition-all active:scale-95"
                    >
                      <Pencil size={15} /> שינוי
                    </button>
                  )}
                </div>

                {isEditingRange && (
                  <div className="anim-fade-up mt-4 space-y-2">
                    <input
                      type="date"
                      aria-label="תאריך סגירת היומן"
                      min={todayStr}
                      value={maxCalendarOpenDate}
                      onChange={e => setMaxCalendarOpenDate(e.target.value)}
                      className="h-12 w-full rounded-2xl border border-white/15 bg-white/10 px-3 text-center text-[16px] font-semibold tabular-nums text-white outline-none [color-scheme:dark] focus:border-[#E9CBA9]/60"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={saveBookingWindow}
                        disabled={savingMaxDate || !maxCalendarOpenDate}
                        className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#E9CBA9] text-[15px] font-bold text-stone-900 transition-all active:scale-[0.98] disabled:opacity-60"
                      >
                        {savingMaxDate && <Loader2 size={16} className="animate-spin" />}
                        {savingMaxDate ? 'שומרת...' : 'שמירה'}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setMaxCalendarOpenDate(savedMaxDate); setIsEditingRange(false); }}
                        className="h-12 rounded-2xl px-5 text-[15px] font-semibold text-white/70 active:bg-white/10"
                      >
                        ביטול
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Regular weekly hours */}
            <section className={`${CARD} p-4`}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-[18px] font-bold text-stone-900">שעות פעילות קבועות</h3>
                  <p className="mt-0.5 text-[13px] text-stone-500">חלות על כל שבוע, חוץ מימים עם שעות מותאמות</p>
                </div>
                <button
                  type="button"
                  onClick={openWeeklyEditor}
                  className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-stone-900 px-4 text-[14px] font-semibold text-white active:scale-95"
                >
                  <Pencil size={15} /> שינוי
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {[0, 1, 2, 3, 4, 5, 6].map(day => {
                  const h = weeklyHours[day];
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={openWeeklyEditor}
                      aria-label={`${WEEKDAY_NAMES[day]}: ${h.active ? `${h.start} עד ${h.end}` : 'סגור'}`}
                      className={`flex flex-col items-center gap-1 rounded-2xl py-2.5 transition-all active:scale-95 ${
                        h.active ? 'bg-stone-50 ring-1 ring-inset ring-stone-900/[0.06]' : 'bg-stone-100/60'
                      }`}
                    >
                      <span className={`text-[12.5px] font-bold ${h.active ? 'text-stone-900' : 'text-stone-400'}`}>
                        {WEEKDAY_LETTERS[day]}
                      </span>
                      {h.active ? (
                        <>
                          <span className="text-[11.5px] font-semibold leading-none tabular-nums text-stone-700">{h.start}</span>
                          <span className="h-2 w-px bg-stone-300" />
                          <span className="text-[11.5px] font-semibold leading-none tabular-nums text-[#8B6747]">{h.end}</span>
                        </>
                      ) : (
                        <span className="py-2 text-[11.5px] font-medium text-stone-400">סגור</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Month map */}
            <section className={`admin-mgmt-calendar w-full max-w-full p-3 sm:p-5 ${CARD}`}>
              <div className="w-full max-w-full [&_.rdp-root]:w-full [&_.rdp-month]:w-full [&_.rdp-months]:w-full [&_.rdp-month_grid]:w-full">
                <DayPicker
                  locale={he}
                  dir="rtl"
                  mode="single"
                  selected={selectedDate}
                  onDayClick={(d) => openDayEditor(d)}
                  modifiers={{ ...dayPickerModifiers, beyond: { after: dateFromKey(savedMaxDate) } }}
                  modifiersClassNames={{ ...dayPickerModifiersClassNames, beyond: 'rdp-day_beyond' }}
                />
              </div>
              <div className={`mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t ${HAIRLINE} px-1 pt-3`}>
                {[
                  { swatch: 'h-2.5 w-2.5 rounded-full bg-[#C29B76]', label: 'יש תורים' },
                  { swatch: 'h-3.5 w-3.5 rounded-full bg-red-100 ring-1 ring-inset ring-red-400/40', label: 'יום סגור' },
                  { swatch: 'h-3.5 w-3.5 rounded-full ring-[1.5px] ring-inset ring-amber-600/50', label: 'שעות מותאמות' },
                  { swatch: 'h-3.5 w-3.5 rounded-full bg-[repeating-linear-gradient(135deg,#e2e8f0_0_2px,transparent_2px_5px)] ring-1 ring-inset ring-stone-300', label: 'מחוץ לטווח ההזמנות' },
                ].map(item => (
                  <span key={item.label} className="flex items-center gap-2 text-[12.5px] font-medium text-stone-500">
                    <span className={`shrink-0 ${item.swatch}`} />
                    {item.label}
                  </span>
                ))}
              </div>
            </section>

            {/* Upcoming changes, grouped per day */}
            <section className={`${CARD} p-4`}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-[18px] font-bold text-stone-900">שינויים קרובים</h3>
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                  {futureBlockedList.length > 0 && (
                    <span className="rounded-full bg-red-50 px-2.5 py-1 text-red-600">{futureBlockedList.length} סגורים</span>
                  )}
                  {futureBreaksList.length > 0 && (
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">{futureBreaksList.length} הפסקות</span>
                  )}
                </div>
              </div>

              {groupedChanges.length === 0 ? (
                <EmptyState icon={CalendarDays} title="אין שינויים" description="כל הימים הקרובים בשעות הרגילות." />
              ) : (
                <>
                  <ul className="space-y-2">
                    {(showAllChanges ? groupedChanges : groupedChanges.slice(0, 6)).map(group => {
                      const date = dateFromKey(group.date);
                      return (
                        <li key={group.date} className="flex items-stretch gap-3 rounded-2xl bg-stone-50 p-2 ring-1 ring-inset ring-stone-900/[0.05]">
                          <button
                            type="button"
                            onClick={() => openDayEditor(date)}
                            aria-label={`עריכת ${formatHeWeekday(group.date)} ${formatHeDate(group.date)}`}
                            className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-xl py-1.5 transition-all active:scale-95 ${
                              group.blocked ? 'bg-red-100 text-red-700' : 'bg-white text-stone-800 ring-1 ring-inset ring-stone-900/[0.06]'
                            }`}
                          >
                            <span className="text-[11.5px] font-semibold opacity-70">{formatHeWeekday(group.date).replace('יום ', '')}</span>
                            <span className="text-[20px] font-bold leading-none tabular-nums">{date.getDate()}</span>
                          </button>
                          <div className="flex min-w-0 flex-1 flex-wrap content-center gap-1.5">
                            {group.blocked && (
                              <span className="flex h-9 items-center gap-1 rounded-full bg-red-600 pl-1 pr-3 text-[13px] font-semibold text-white">
                                <Moon size={13} /> יום סגור
                                <button
                                  type="button"
                                  onClick={() => reopenDate(group.date)}
                                  aria-label={`פתיחת ${formatHeDate(group.date)}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 active:bg-white/30"
                                >
                                  <X size={14} />
                                </button>
                              </span>
                            )}
                            {group.schedule && (
                              <span className="flex h-9 items-center gap-1 rounded-full bg-white pl-1 pr-3 text-[13px] font-semibold text-stone-700 ring-1 ring-inset ring-amber-600/30">
                                <Sun size={13} className="text-amber-600" />
                                <TimeRange start={group.schedule.start_time} end={group.schedule.end_time} />
                                <button
                                  type="button"
                                  onClick={() => removeCustomHours(group.date)}
                                  aria-label={`ביטול שעות מותאמות ב-${formatHeDate(group.date)}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-full text-stone-400 active:bg-stone-100"
                                >
                                  <X size={14} />
                                </button>
                              </span>
                            )}
                            {group.breaks.map(bts => (
                              <span key={bts.id} className="flex h-9 items-center gap-1 rounded-full bg-amber-100 pl-1 pr-3 text-[13px] font-semibold text-amber-800">
                                <Coffee size={13} />
                                <TimeRange start={bts.start_time} end={bts.end_time} />
                                <button
                                  type="button"
                                  onClick={() => removeBreak(bts.id)}
                                  aria-label="הסרת הפסקה"
                                  className="flex h-7 w-7 items-center justify-center rounded-full text-amber-700 active:bg-amber-200"
                                >
                                  <X size={14} />
                                </button>
                              </span>
                            ))}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {groupedChanges.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllChanges(v => !v)}
                      className="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl text-[14px] font-semibold text-[#8B6747] active:bg-[#C29B76]/10"
                    >
                      {showAllChanges ? 'הצגת פחות' : `הצגת כל ${groupedChanges.length} הימים`}
                      <ChevronDown size={16} className={`transition-transform ${showAllChanges ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {/* ======================= CUSTOMERS ======================= */}
        {activeTab === 'customers' && (
          <div className="anim-fade-up space-y-4">
            <div className="px-1">
              <h2 className="text-[24px] font-bold leading-tight tracking-tight text-stone-900">לקוחות</h2>
              <p className="mt-1 text-[14px] leading-relaxed text-stone-500">הקישי על לקוחה כדי לראות את הכרטיס שלה, ליצור קשר או לקבוע לה תור.</p>
            </div>

            {/* Overview */}
            <section className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-[#33281F] via-stone-900 to-[#171311] p-4 text-white shadow-[0_16px_40px_-16px_rgba(28,25,23,0.7)]">
              <div aria-hidden="true" className="pointer-events-none absolute -left-16 -top-20 h-52 w-52 rounded-full bg-[#C29B76]/25 blur-3xl" />
              <div className="relative flex items-end justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-white/60">סה״כ לקוחות</p>
                  <p className="mt-1 text-[38px] font-bold leading-none tracking-tight tabular-nums">{customerCounts.all}</p>
                </div>
                <div className="text-left">
                  <p className="text-[13px] font-medium text-white/60">חוזרות</p>
                  <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-[#E9CBA9]">
                    {customerCounts.all ? Math.round((customerCounts.loyal / customerCounts.all) * 100) : 0}%
                  </p>
                </div>
              </div>
              <div className="relative mt-4 flex gap-2">
                <MetricTile label="קבועות" value={customerCounts.loyal} onClick={() => setCustomerFilter('loyal')} />
                <MetricTile label="עם תור קרוב" value={customerCounts.upcoming} onClick={() => setCustomerFilter('upcoming')} />
                <MetricTile
                  label="לא הגיעו מזמן"
                  value={customerCounts.dormant}
                  highlight={customerCounts.dormant > 0}
                  onClick={() => setCustomerFilter('dormant')}
                />
              </div>
            </section>

            {/* Search + filters */}
            <div className="sticky top-[calc(4.6rem+env(safe-area-inset-top))] z-[90] -mx-4 space-y-2 bg-[#F6F1EA]/90 px-4 py-2 backdrop-blur-xl">
              <div className="relative">
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="חיפוש לפי שם או טלפון"
                  enterKeyHint="search"
                  className="h-12 w-full rounded-2xl border border-stone-900/[0.08] bg-white pl-12 pr-11 text-right text-[16px] outline-none transition-all placeholder:text-stone-400 focus:border-[#C29B76]/60 focus:ring-4 focus:ring-[#C29B76]/15"
                />
                <Search size={19} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-stone-400" />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="ניקוי חיפוש"
                    className="absolute left-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-stone-500 active:bg-stone-100"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
              <div role="tablist" aria-label="סינון לקוחות" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
                {([
                  { id: 'all', label: 'כולן', count: customerCounts.all },
                  { id: 'loyal', label: 'קבועות', count: customerCounts.loyal },
                  { id: 'upcoming', label: 'עם תור קרוב', count: customerCounts.upcoming },
                  { id: 'dormant', label: 'לא הגיעו מזמן', count: customerCounts.dormant },
                  { id: 'new', label: 'ביקור אחד', count: customerCounts.new },
                  { id: 'blocked', label: 'חסומות', count: customerCounts.blocked },
                ] as const).map(f => {
                  const active = customerFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setCustomerFilter(f.id)}
                      className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition-all active:scale-95 ${
                        active ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 ring-1 ring-inset ring-stone-900/[0.08]'
                      }`}
                    >
                      {f.label}
                      <span className={`tabular-nums ${active ? 'text-white/60' : 'text-stone-400'}`}>{f.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {customerFilter === 'dormant' && filteredCustomers.length > 0 && (
              <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[13.5px] leading-relaxed text-amber-800 ring-1 ring-inset ring-amber-600/15">
                לקוחות שלא הגיעו 45 יום ואין להן תור עתידי. הודעה קצרה בוואטסאפ יכולה להחזיר אותן.
              </p>
            )}

            {customerFilter === 'blocked' ? (
              <section className="space-y-2">
                <div className="rounded-2xl bg-stone-50 px-4 py-3 text-[13.5px] leading-relaxed text-stone-600 ring-1 ring-inset ring-stone-900/[0.06]">
                  לקוחה חסומה רואה את היומן כאילו הכל תפוס — בלי שום הודעה על חסימה. תורים קיימים שלה לא מתבטלים אוטומטית.
                </div>
                <button
                  type="button"
                  onClick={() => { setBlockNumberDraft({ phone: '', name: '' }); setIsBlockNumberOpen(true); }}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-semibold text-stone-800 ring-1 ring-inset ring-stone-900/10 active:bg-stone-50"
                >
                  <Plus size={18} /> חסימת מספר טלפון
                </button>
                {blockedCustomers.length === 0 ? (
                  <div className={CARD}>
                    <EmptyState icon={Lock} title="אין לקוחות חסומות" description="אפשר לחסום מכרטיס הלקוחה, או לפי מספר טלפון." />
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {blockedCustomers.map(b => (
                      <li key={b.phone} className={`flex items-center gap-3 p-3 ${CARD}`}>
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                          <Lock size={18} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px] font-bold text-stone-900">{b.name}</span>
                          <span dir="ltr" className="block text-right text-[13px] tabular-nums text-stone-500">{b.phone}</span>
                        </span>
                        <button
                          type="button"
                          disabled={savingFlag}
                          onClick={() => void setCustomerBlocked(b.phone, b.name, false)}
                          className="h-10 shrink-0 rounded-xl px-3 text-[14px] font-semibold text-[#8B6747] ring-1 ring-inset ring-[#C29B76]/30 active:bg-[#C29B76]/10 disabled:opacity-50"
                        >
                          ביטול חסימה
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : filteredCustomers.length === 0 ? (
              <div className={CARD}>
                <EmptyState
                  icon={Users}
                  title={searchTerm ? 'לא נמצאה לקוחה' : 'אין לקוחות ברשימה הזו'}
                  description={searchTerm ? 'נסי חיפוש אחר או סינון אחר.' : 'נסי סינון אחר.'}
                />
              </div>
            ) : (
              <ul className="space-y-2">
                {filteredCustomers.map((customer, index) => {
                  const next = customer.upcoming[0];
                  return (
                    <li
                      key={customer.phone}
                      style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}
                      className={`anim-fade-up flex items-center gap-1 py-1 pl-1.5 pr-1 ${CARD}`}
                    >
                      <button
                        type="button"
                        onClick={() => { setCustomerAction(null); setExpandedCustomer(customer.phone); }}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-2.5 py-2.5 text-right active:bg-stone-50"
                      >
                        <span
                          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[16px] font-bold ${
                            customer.isLoyal
                              ? `${GOLD_GRADIENT} text-white shadow-[0_4px_12px_-3px_rgba(194,155,118,0.65)]`
                              : 'bg-stone-100 text-stone-600'
                          }`}
                        >
                          {getInitials(customer.name)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-[16.5px] font-bold leading-tight text-stone-900">{customer.name}</span>
                            {customer.isLoyal && <VipBadge count={customer.totalBookings} />}
                          </span>
                          {next ? (
                            <span className="mt-1 flex items-center gap-1 truncate text-[13px] font-semibold text-[#8B6747]">
                              <CalendarDays size={13} className="shrink-0" />
                              {next.date === todayStr ? 'היום' : `${formatHeWeekday(next.date).replace('יום ', '')} ${formatHeDate(next.date)}`} · {next.start_time.slice(0, 5)}
                              {next.status === 'pending' && <span className="font-medium text-amber-600"> (ממתין)</span>}
                            </span>
                          ) : (
                            <span className={`mt-1 block truncate text-[13px] ${customer.isDormant ? 'font-semibold text-amber-700' : 'text-stone-500'}`}>
                              {customer.daysSinceLastVisit !== null ? `ביקור אחרון ${formatDaysAgo(customer.daysSinceLastVisit)}` : customer.favoriteService}
                            </span>
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const firstName = customer.name.trim().split(' ')[0];
                          const text = customer.isDormant ? encodeURIComponent(`היי ${firstName}, מתגעגעות אלייך 💕 רוצה לקבוע תור?`) : undefined;
                          window.open(whatsappLink(customer.phone, text));
                        }}
                        aria-label={`וואטסאפ ל${customer.name}`}
                        className={`${ACTION_CIRCLE} ${customer.isDormant ? 'bg-emerald-500 text-white' : 'bg-emerald-50 text-emerald-600'}`}
                      >
                        <MessageCircle size={19} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* ======================= SERVICES ======================= */}
        {activeTab === 'services' && (
          <div className="anim-fade-up space-y-4">
            <div className="flex items-end justify-between gap-3 px-1">
              <div className="min-w-0">
                <h2 className="text-[24px] font-bold leading-tight tracking-tight text-stone-900">שירותים ומחירון</h2>
                <p className="mt-1 text-[14px] leading-relaxed text-stone-500">מה שמופיע כאן מוצג ללקוחות בדף קביעת התורים.</p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenServiceModal()}
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-stone-900 px-4 text-[14px] font-semibold text-white shadow-[0_4px_14px_-4px_rgba(28,25,23,0.45)] transition-all active:scale-95"
              >
                <Plus size={17} /> שירות חדש
              </button>
            </div>

            {dbServices.length === 0 ? (
              <div className={CARD}>
                <EmptyState icon={Sparkles} title="אין שירותים" description="הוסיפי שירות ראשון כדי שלקוחות יוכלו לקבוע תור." />
              </div>
            ) : (
              <div className="grid gap-2 md:grid-cols-2">
                {dbServices.map((service, index) => (
                  <div
                    key={service.id}
                    style={{ animationDelay: `${Math.min(index, 10) * 35}ms` }}
                    className={`anim-fade-up flex items-center justify-between gap-2 py-2 pl-2 pr-4 ${CARD}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenServiceModal(service)}
                      className="min-w-0 flex-1 py-1.5 text-right"
                    >
                      <h3 className="truncate text-[16.5px] font-bold leading-tight text-stone-900">{service.title}</h3>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className="text-[15px] font-bold tabular-nums text-[#8B6747]">{service.price}</span>
                        <span className="truncate text-[13px] tabular-nums text-stone-500">
                          {service.duration_minutes} דק&apos;
                        </span>
                      </div>
                    </button>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenServiceModal(service)}
                        aria-label={`עריכת ${service.title}`}
                        className={`${ACTION_CIRCLE} text-stone-600 active:bg-stone-100`}
                      >
                        <Edit3 size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteService(service.id)}
                        aria-label={`מחיקת ${service.title}`}
                        className={`${ACTION_CIRCLE} text-red-500 active:bg-red-50`}
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ======================= ACTIVITY ======================= */}
        {activeTab === 'activity' && (
          <div className="anim-fade-up space-y-4">
            <div className="px-1">
              <h2 className="text-[24px] font-bold leading-tight tracking-tight text-stone-900">פעילות אחרונה</h2>
              <p className="mt-1 text-[14px] text-stone-500">20 הפעולות האחרונות במערכת.</p>
            </div>

            <section className={`${CARD} p-4`}>
              {activities.length === 0 ? (
                <EmptyState icon={History} title="אין פעילות להצגה" description="פעולות במערכת יופיעו כאן אוטומטית." />
              ) : (
                <ol className="relative space-y-3 before:absolute before:bottom-2 before:right-[6px] before:top-2 before:w-px before:bg-stone-200">
                  {activities.map((act, index) => (
                    <li
                      key={act.id}
                      style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}
                      className="anim-fade-up relative pr-6"
                    >
                      <span className="absolute right-0 top-1.5 h-3.5 w-3.5 rounded-full bg-white ring-[3px] ring-[#C29B76]" />
                      <p className="text-[14.5px] leading-relaxed text-stone-800">{act.description || act.action}</p>
                      <p className="mt-0.5 text-[12.5px] tabular-nums text-stone-400">
                        {new Date(act.created_at).toLocaleDateString('he-IL')} · {new Date(act.created_at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
      </main>

      {/* ---------------- Analytics sheet ---------------- */}
      {isAnalyticsOpen && (
        <div className={SCRIM} onClick={() => setIsAnalyticsOpen(false)} role="dialog" aria-modal="true" aria-label="תובנות והכנסות">
          <div className={`${SHEET} px-4 pt-3 sm:max-w-lg`} onClick={(e) => e.stopPropagation()}>
            <SheetHandle />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-[20px] font-bold text-stone-900">תובנות והכנסות</h2>
              <button
                type="button"
                onClick={() => setIsAnalyticsOpen(false)}
                aria-label="סגירה"
                className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}
              >
                <X size={19} />
              </button>
            </div>

            <div className="relative mb-3 overflow-hidden rounded-3xl bg-gradient-to-br from-[#33281F] via-stone-900 to-[#171311] p-5 text-white">
              <div aria-hidden="true" className="pointer-events-none absolute -left-10 -top-16 h-40 w-40 rounded-full bg-[#C29B76]/30 blur-3xl" />
              <p className="relative text-[14px] text-white/60">הכנסה צפויה היום</p>
              <p className="relative mt-1 text-[38px] font-bold leading-none tracking-tight tabular-nums text-[#E9CBA9]">
                {formatILS(analytics.todayRevenue)}
              </p>
              <p className="relative mt-2.5 text-[12.5px] text-white/50">לפי תורים מאושרים ומחירון השירותים</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'הכנסה החודש', value: formatILS(analytics.monthRevenue) },
                { label: 'שעות עבודה היום', value: formatWorkDuration(analytics.todayWorkMinutes) },
                { label: 'הושלמו היום', value: analytics.completedToday },
                { label: 'הטיפול המבוקש', value: analytics.topService, small: true },
              ].map(({ label, value, small }) => (
                <div key={label} className="rounded-2xl bg-stone-50 p-3.5 ring-1 ring-inset ring-stone-900/[0.05]">
                  <p className="text-[13px] text-stone-500">{label}</p>
                  <p className={`mt-1.5 truncate font-bold leading-tight tabular-nums ${small ? 'text-[15px] text-[#8B6747]' : 'text-[22px] text-stone-900'}`}>
                    {value}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Quick calendar sheet ---------------- */}
      {isQuickCalendarOpen && (
        <div className={SCRIM} onClick={() => setIsQuickCalendarOpen(false)} role="dialog" aria-modal="true" aria-label="בחירת תאריך">
          <div className={`${SHEET} px-4 pt-3 text-center sm:max-w-sm`} onClick={(e) => e.stopPropagation()}>
            <SheetHandle />
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-stone-900">מעבר לתאריך</h2>
              <button
                type="button"
                onClick={() => setIsQuickCalendarOpen(false)}
                aria-label="סגירה"
                className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}
              >
                <X size={19} />
              </button>
            </div>
            <DayPicker
                    locale={he}
                    dir="rtl"
              mode="single"
              selected={selectedDate}
              onSelect={(d) => { if (d) { setSelectedDate(d); setIsQuickCalendarOpen(false); } }}
              modifiers={dayPickerModifiers}
              modifiersClassNames={dayPickerModifiersClassNames}
            />
            {calendarLegend}
          </div>
        </div>
      )}

      {/* ---------------- Manual booking sheet ---------------- */}
      {isManualBookingOpen && (
        <div
          className={SCRIM}
          onClick={() => !savingManualBooking && setIsManualBookingOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="תור חדש"
        >
          <form
            onSubmit={handleCreateManualBooking}
            className={`${SHEET} max-h-[92dvh] overflow-y-auto px-4 pt-3 text-right sm:max-w-md`}
            onClick={(e) => e.stopPropagation()}
          >
            <SheetHandle />
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-[20px] font-bold text-stone-900">תור חדש</h2>
                <p className="text-[13px] text-stone-500">התור נשמר כמאושר</p>
              </div>
              <button
                type="button"
                onClick={() => !savingManualBooking && setIsManualBookingOpen(false)}
                aria-label="סגירה"
                className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}
              >
                <X size={19} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="manual-service" className={FIELD_LABEL}>טיפול</label>
                <select
                  id="manual-service"
                  required
                  value={manualBookingForm.serviceId}
                  onChange={(e) =>
                    setManualBookingForm((prev) => ({ ...prev, serviceId: e.target.value, startTime: '' }))
                  }
                  className={`${FIELD} appearance-none`}
                >
                  {dbServices.length === 0 && <option value="">אין שירותים</option>}
                  {dbServices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} · {s.price} · {s.duration_minutes} דק&apos;
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="manual-date" className={FIELD_LABEL}>תאריך</label>
                <input
                  id="manual-date"
                  type="date"
                  required
                  value={manualBookingForm.date}
                  onChange={(e) =>
                    setManualBookingForm((prev) => ({ ...prev, date: e.target.value, startTime: '' }))
                  }
                  className={`${FIELD} tabular-nums`}
                />
              </div>

              <div>
                <span className={FIELD_LABEL}>שעה</span>
                {blockedDates.some((bd) => bd.date === manualBookingForm.date) ? (
                  <p className="rounded-2xl bg-red-50 px-4 py-3 text-[14px] font-medium text-red-600">
                    היום סגור — אין שעות זמינות.
                  </p>
                ) : manualAvailableSlots.length === 0 ? (
                  <p className="rounded-2xl bg-stone-100 px-4 py-3 text-[14px] font-medium text-stone-500">
                    אין שעות פנויות לטיפול הזה בתאריך שנבחר.
                  </p>
                ) : (
                  <div className="grid max-h-[11rem] grid-cols-4 gap-2 overflow-y-auto">
                    {manualAvailableSlots.map((slot) => {
                      const active = manualBookingForm.startTime === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setManualBookingForm((prev) => ({ ...prev, startTime: slot }))}
                          className={`h-11 rounded-xl text-[15px] font-semibold tabular-nums transition-all active:scale-95 ${
                            active
                              ? 'bg-stone-900 text-white shadow-[0_4px_12px_-4px_rgba(28,25,23,0.6)]'
                              : 'bg-stone-50 text-stone-800 ring-1 ring-inset ring-stone-900/[0.08]'
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="manual-name" className={FIELD_LABEL}>שם הלקוחה</label>
                <input
                  id="manual-name"
                  type="text"
                  required
                  autoComplete="off"
                  value={manualBookingForm.customerName}
                  onChange={(e) =>
                    setManualBookingForm((prev) => ({ ...prev, customerName: e.target.value }))
                  }
                  placeholder="שם מלא"
                  className={FIELD}
                />
              </div>

              <div>
                <label htmlFor="manual-phone" className={FIELD_LABEL}>טלפון</label>
                <input
                  id="manual-phone"
                  type="tel"
                  required
                  inputMode="numeric"
                  pattern="[0-9]*"
                  dir="ltr"
                  value={manualBookingForm.customerPhone}
                  onChange={(e) =>
                    setManualBookingForm((prev) => ({
                      ...prev,
                      customerPhone: e.target.value.replace(/\D/g, ''),
                    }))
                  }
                  placeholder="05XXXXXXXX"
                  className={`${FIELD} text-right tabular-nums`}
                />
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={manualBookingForm.sendSms}
                onClick={() => setManualBookingForm((prev) => ({ ...prev, sendSms: !prev.sendSms }))}
                className="flex w-full items-center justify-between gap-3 rounded-2xl bg-stone-50 px-4 py-3.5 text-right ring-1 ring-inset ring-stone-900/[0.06]"
              >
                <span className="text-[15px] font-medium text-stone-800">שליחת SMS אישור ללקוחה</span>
                <span className={`relative h-8 w-[3.25rem] shrink-0 rounded-full transition-colors ${manualBookingForm.sendSms ? 'bg-[#C29B76]' : 'bg-stone-300'}`}>
                  <span
                    className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${manualBookingForm.sendSms ? 'right-1' : 'right-[1.5rem]'}`}
                  />
                </span>
              </button>
            </div>

            <div className="sticky bottom-0 -mx-4 mt-5 bg-white px-4 pt-2">
              <button
                type="submit"
                disabled={savingManualBooking || !manualBookingForm.startTime || dbServices.length === 0}
                className={`${BTN_DARK} h-14 text-[16px]`}
              >
                {savingManualBooking && <Loader2 size={18} className="animate-spin" />}
                {savingManualBooking
                  ? 'שומרת...'
                  : manualBookingForm.startTime
                    ? `קביעת תור ב-${manualBookingForm.startTime}`
                    : 'בחרי שעה'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ---------------- Service sheet ---------------- */}
      {isServiceModalOpen && (
        <div className={SCRIM} onClick={() => setIsServiceModalOpen(false)} role="dialog" aria-modal="true" aria-label="עריכת שירות">
          <form
            onSubmit={handleSaveService}
            className={`${SHEET} max-h-[92dvh] overflow-y-auto px-4 pt-3 text-right sm:max-w-md`}
            onClick={(e) => e.stopPropagation()}
          >
            <SheetHandle />
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[20px] font-bold text-stone-900">
                {editingService ? 'עריכת שירות' : 'שירות חדש'}
              </h2>
              <button
                type="button"
                onClick={() => setIsServiceModalOpen(false)}
                aria-label="סגירה"
                className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}
              >
                <X size={19} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="service-title" className={FIELD_LABEL}>שם הטיפול</label>
                <input
                  id="service-title"
                  type="text"
                  required
                  value={serviceForm.title}
                  onChange={e => setServiceForm({ ...serviceForm, title: e.target.value })}
                  placeholder="לדוגמה: מבנה אנטומי - ג'ל"
                  className={FIELD}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="service-price" className={FIELD_LABEL}>מחיר לתצוגה</label>
                  <input
                    id="service-price"
                    type="text"
                    required
                    value={serviceForm.price}
                    onChange={e => setServiceForm({ ...serviceForm, price: e.target.value })}
                    placeholder="150 ₪"
                    className={FIELD}
                  />
                </div>
                <div>
                  <label htmlFor="service-minutes" className={FIELD_LABEL}>משך בדקות</label>
                  <input
                    id="service-minutes"
                    type="number"
                    inputMode="numeric"
                    required
                    min={5}
                    max={300}
                    step={5}
                    value={serviceForm.duration_minutes}
                    onChange={e => setServiceForm({ ...serviceForm, duration_minutes: Number(e.target.value) })}
                    placeholder="90"
                    className={`${FIELD} tabular-nums`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="service-duration" className={FIELD_LABEL}>זמן טיפול לתצוגה ללקוחות</label>
                <input
                  id="service-duration"
                  type="text"
                  required
                  value={serviceForm.duration}
                  onChange={e => setServiceForm({ ...serviceForm, duration: e.target.value })}
                  placeholder="לדוגמה: שעה וחצי"
                  className={FIELD}
                />
              </div>
            </div>

            <button type="submit" className={`mt-5 ${BTN_DARK} h-14 text-[16px]`}>
              {editingService ? 'שמירת שינויים' : 'הוספת השירות'}
            </button>
          </form>
        </div>
      )}

      {/* ---------------- Day editor sheet ---------------- */}
      {isDayEditorOpen && (() => {
        const dayKey = toLocalDateString(selectedDate);
        const isPastDay = dayKey < todayStr;
        const isBeyondWindow = dayKey > savedMaxDate;
        const hoursDirty = customHoursStartTime !== selectedWorkHours.start || customHoursEndTime !== selectedWorkHours.end;
        const TL_START = 7 * 60;
        const TL_SPAN = 15 * 60;
        const pos = (min: number) => `${Math.min(100, Math.max(0, ((min - TL_START) / TL_SPAN) * 100))}%`;
        const width = (from: number, to: number) => `${Math.max(0, Math.min(100, ((to - TL_START) / TL_SPAN) * 100) - Math.max(0, ((from - TL_START) / TL_SPAN) * 100))}%`;
        const workStart = timeToMinutes(customHoursStartTime || '09:00');
        const workEnd = timeToMinutes(customHoursEndTime || '16:00');

        return (
          <div className={SCRIM} onClick={() => setIsDayEditorOpen(false)} role="dialog" aria-modal="true" aria-label="עריכת יום">
            <div className={`${SHEET} max-h-[94dvh] overflow-y-auto px-4 pt-3 text-right sm:max-w-md`} onClick={(e) => e.stopPropagation()}>
              <SheetHandle />

              {/* Day switcher */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => shiftSelectedDay(-1)}
                  aria-label="היום הקודם"
                  className={`${ACTION_CIRCLE} bg-stone-100 text-stone-700`}
                >
                  <ChevronRight size={22} />
                </button>
                <div className="min-w-0 text-center">
                  <p className="text-[13px] font-medium text-stone-500">
                    {dayKey === todayStr ? 'היום' : formatHeWeekday(dayKey)}
                  </p>
                  <h2 className="text-[24px] font-bold leading-tight tracking-tight text-stone-900">{formatHeDate(dayKey)}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => shiftSelectedDay(1)}
                  aria-label="היום הבא"
                  className={`${ACTION_CIRCLE} bg-stone-100 text-stone-700`}
                >
                  <ChevronLeft size={22} />
                </button>
              </div>

              <p className="mt-2 text-center text-[13.5px] text-stone-500">
                {dailyBookings.length === 0 ? 'אין תורים ביום הזה' : dailyBookings.length === 1 ? 'תור אחד ביום הזה' : `${dailyBookings.length} תורים ביום הזה`}
                {isBeyondWindow && ' · מחוץ לטווח ההזמנות של הלקוחות'}
                {isPastDay && ' · יום שעבר'}
              </p>

              {/* Open / closed */}
              <div role="radiogroup" aria-label="מצב היום" className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-stone-100 p-1">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!isFullBlocked}
                  onClick={() => { if (isFullBlocked) toggleDayBlocked(); }}
                  className={`flex h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold transition-all ${
                    !isFullBlocked ? 'bg-white text-emerald-700 shadow-[0_2px_8px_-2px_rgba(28,25,23,0.15)]' : 'text-stone-500'
                  }`}
                >
                  <Sun size={17} /> פתוח לתורים
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isFullBlocked}
                  onClick={() => { if (!isFullBlocked) toggleDayBlocked(); }}
                  className={`flex h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold transition-all ${
                    isFullBlocked ? 'bg-red-600 text-white shadow-[0_2px_8px_-2px_rgba(220,38,38,0.5)]' : 'text-stone-500'
                  }`}
                >
                  <Moon size={17} /> סגור
                </button>
              </div>

              {isFullBlocked ? (
                <div className="mt-4 rounded-2xl bg-red-50 px-4 py-5 text-center">
                  <p className="text-[15.5px] font-semibold text-red-700">היום סגור לתורים חדשים</p>
                  <p className="mt-1 text-[13.5px] text-red-600/80">לקוחות לא יכולות לקבוע תורים חדשים ביום הזה.</p>
                  {dailyBookings.length > 0 && (
                    <div className="mt-3 space-y-1.5 text-right">
                      <p className="text-[13px] font-semibold text-red-700">התורים הקיימים נשארים בתוקף:</p>
                      {dailyBookings.map(b => (
                        <div key={b.id} className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[14px]">
                          <span className="truncate font-semibold text-stone-800">{b.customer_name}</span>
                          <TimeRange start={b.start_time} end={b.end_time} className="shrink-0 text-stone-500" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Visual day timeline */}
                  <div className="mt-5" aria-hidden="true">
                    <div className="relative h-10 overflow-hidden rounded-xl bg-[repeating-linear-gradient(135deg,#f1f5f9_0_4px,#f8fafc_4px_8px)] ring-1 ring-inset ring-stone-900/[0.06]">
                      {workEnd > workStart && (
                        <div
                          className="absolute inset-y-0 bg-emerald-100 transition-all duration-300"
                          style={{ right: pos(workStart), width: width(workStart, workEnd) }}
                        />
                      )}
                      {currentDayBreaks.map(bts => (
                        <div
                          key={bts.id}
                          className="absolute inset-y-0 bg-amber-300/80"
                          style={{ right: pos(timeToMinutes(bts.start_time)), width: width(timeToMinutes(bts.start_time), timeToMinutes(bts.end_time)) }}
                        />
                      ))}
                      {dailyBookings.map(b => (
                        <div
                          key={b.id}
                          className={`absolute inset-y-2 rounded-md ${b.status === 'pending' ? 'bg-amber-500' : GOLD_GRADIENT}`}
                          style={{ right: pos(timeToMinutes(b.start_time)), width: width(timeToMinutes(b.start_time), timeToMinutes(b.end_time)) }}
                        />
                      ))}
                    </div>
                    <div className="relative mt-1 h-4 text-[11px] font-medium tabular-nums text-stone-400">
                      {[8, 11, 14, 17, 20].map(h => (
                        <span key={h} className="absolute" style={{ right: pos(h * 60), transform: 'translateX(50%)' }}>
                          {String(h).padStart(2, '0')}
                        </span>
                      ))}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-stone-500">
                      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-200" /> פתוח</span>
                      <span className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${GOLD_GRADIENT}`} /> תורים</span>
                      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-300" /> הפסקה</span>
                    </div>
                  </div>

                  {/* Working hours */}
                  <section className={`mt-5 border-t ${HAIRLINE} pt-5`}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-[16px] font-bold text-stone-900">
                        <Clock size={18} className="text-[#8B6747]" /> שעות עבודה
                      </h3>
                      {currentDaySchedule ? <Badge tone="amber">מותאם</Badge> : <Badge tone="slate">רגיל</Badge>}
                    </div>

                    <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
                      {hourPresets.map(p => {
                        const active = customHoursStartTime === p.start && customHoursEndTime === p.end;
                        return (
                          <button
                            key={`${p.start}-${p.end}`}
                            type="button"
                            aria-pressed={active}
                            onClick={() => { setCustomHoursStartTime(p.start); setCustomHoursEndTime(p.end); }}
                            className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold transition-all active:scale-95 ${
                              active ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 ring-1 ring-inset ring-stone-900/[0.1]'
                            }`}
                          >
                            <TimeRange start={p.start} end={p.end} />
                            {p.isDefault && <span className={active ? 'text-white/60' : 'text-stone-400'}>רגיל</span>}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex items-end gap-2">
                      <label className="flex-1">
                        <span className={FIELD_LABEL}>פתיחה</span>
                        <input type="time" value={customHoursStartTime} onChange={e => setCustomHoursStartTime(e.target.value)} className={INPUT} />
                      </label>
                      <span className="pb-3.5 text-[15px] font-medium text-stone-400">עד</span>
                      <label className="flex-1">
                        <span className={FIELD_LABEL}>סגירה</span>
                        <input type="time" value={customHoursEndTime} onChange={e => setCustomHoursEndTime(e.target.value)} className={INPUT} />
                      </label>
                    </div>

                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={saveDayHours}
                        disabled={!hoursDirty}
                        className={hoursDirty
                          ? `${BTN_DARK} flex-1`
                          : 'flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-50 text-[15px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15'}
                      >
                        {hoursDirty ? 'שמירת שעות' : <><CheckCheck size={18} /> השעות שמורות</>}
                      </button>
                      {currentDaySchedule && (
                        <button
                          type="button"
                          onClick={resetDayHours}
                          className="h-12 shrink-0 rounded-2xl px-4 text-[14px] font-semibold text-stone-600 ring-1 ring-inset ring-stone-900/[0.1] active:bg-stone-100"
                        >
                          איפוס לקבוע
                        </button>
                      )}
                    </div>
                  </section>

                  {/* Breaks */}
                  <section className={`mt-5 border-t ${HAIRLINE} pt-5`}>
                    <h3 className="flex items-center gap-2 text-[16px] font-bold text-stone-900">
                      <Coffee size={18} className="text-amber-600" /> הפסקות
                    </h3>

                    {currentDayBreaks.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {currentDayBreaks.map(bts => (
                          <span key={bts.id} className="flex h-11 items-center gap-1 rounded-full bg-amber-100 pl-1 pr-4 text-[14.5px] font-semibold text-amber-800">
                            <TimeRange start={bts.start_time} end={bts.end_time} />
                            <button
                              type="button"
                              onClick={() => removeBreak(bts.id)}
                              aria-label="הסרת הפסקה"
                              className="flex h-9 w-9 items-center justify-center rounded-full active:bg-amber-200"
                            >
                              <X size={16} />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-[13.5px] text-stone-500">אין הפסקות ביום הזה.</p>
                    )}

                    <div className="mt-3 rounded-2xl bg-stone-50 p-3 ring-1 ring-inset ring-stone-900/[0.05]">
                      <div className="flex items-end gap-2">
                        <label className="flex-1">
                          <span className={FIELD_LABEL}>מ-</span>
                          <input type="time" value={breakStartTime} onChange={e => setBreakStartTime(e.target.value)} className={`${INPUT} bg-white`} />
                        </label>
                        <label className="flex-1">
                          <span className={FIELD_LABEL}>עד</span>
                          <input type="time" value={breakEndTime} onChange={e => setBreakEndTime(e.target.value)} className={`${INPUT} bg-white`} />
                        </label>
                        <button
                          type="button"
                          onClick={addDayBreak}
                          aria-label="הוספת הפסקה"
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#C29B76] text-white shadow-[0_4px_14px_-4px_rgba(194,155,118,0.6)] active:scale-95"
                        >
                          <Plus size={22} strokeWidth={2.5} />
                        </button>
                      </div>
                    </div>
                  </section>
                </>
              )}

              <div className="sticky bottom-0 -mx-4 mt-5 bg-white px-4 pt-2">
                <button type="button" onClick={() => setIsDayEditorOpen(false)} className={`${BTN_GOLD} h-14 text-[16px]`}>
                  סיום
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ---------------- Cancel booking sheet ---------------- */}
      {cancelTarget && (
        <div
          className={SCRIM.replace('z-[150]', 'z-[170]')}
          onClick={() => !isCancelling && setCancelTarget(null)}
          role="dialog"
          aria-modal="true"
          aria-label="ביטול תור"
        >
          <div className={`${SHEET} px-4 pt-3 text-right sm:max-w-sm`} onClick={(e) => e.stopPropagation()}>
            <SheetHandle />
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-500">
                <Trash2 size={22} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[20px] font-bold leading-tight text-stone-900">ביטול התור</h2>
                <p className="mt-0.5 text-[13.5px] text-stone-500">הפעולה תפנה את השעה ביומן</p>
              </div>
            </div>

            <div className="mt-4 rounded-2xl bg-stone-50 p-4 ring-1 ring-inset ring-stone-900/[0.05]">
              <p className="text-[17px] font-bold text-stone-900">{cancelTarget.customer_name}</p>
              <p className="mt-0.5 text-[14px] font-medium text-[#8B6747]">{cancelTarget.service_title}</p>
              <p className="mt-1.5 text-[14px] text-stone-600">
                {formatHeWeekday(cancelTarget.date)}, {formatHeDate(cancelTarget.date)} ·{' '}
                <TimeRange start={cancelTarget.start_time} end={cancelTarget.end_time} />
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={cancelSendSms}
              onClick={() => setCancelSendSms(v => !v)}
              className="mt-3 flex w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3.5 text-right ring-1 ring-inset ring-stone-900/[0.08]"
            >
              <span>
                <span className="block text-[15px] font-semibold text-stone-900">שליחת SMS ללקוחה</span>
                <span className="mt-0.5 block text-[13px] text-stone-500">
                  {cancelSendSms ? 'הלקוחה תקבל הודעה שהתור בוטל' : 'הלקוחה לא תקבל הודעה'}
                </span>
              </span>
              <span className={`relative h-8 w-[3.25rem] shrink-0 rounded-full transition-colors ${cancelSendSms ? 'bg-[#C29B76]' : 'bg-stone-300'}`}>
                <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${cancelSendSms ? 'right-1' : 'right-[1.5rem]'}`} />
              </span>
            </button>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={confirmCancelBooking}
                disabled={isCancelling}
                className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-red-600 text-[16px] font-bold text-white shadow-[0_6px_18px_-6px_rgba(220,38,38,0.6)] transition-all active:scale-[0.98] disabled:opacity-60"
              >
                {isCancelling && <Loader2 size={18} className="animate-spin" />}
                {isCancelling ? 'מבטלת...' : 'ביטול התור'}
              </button>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={isCancelling}
                className="h-14 rounded-2xl px-5 text-[15px] font-semibold text-stone-600 ring-1 ring-inset ring-stone-900/[0.1] active:bg-stone-50"
              >
                חזרה
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Customer profile sheet ---------------- */}
      {selectedCustomer && (
        <div className={SCRIM} onClick={() => setExpandedCustomer(null)} role="dialog" aria-modal="true" aria-label={`כרטיס לקוחה: ${selectedCustomer.name}`}>
          <div className={`${SHEET} max-h-[92dvh] overflow-y-auto px-4 pt-3 text-right sm:max-w-md`} onClick={(e) => e.stopPropagation()}>
            <SheetHandle />
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-[22px] font-bold ${
                    selectedCustomer.isLoyal
                      ? `${GOLD_GRADIENT} text-white shadow-[0_6px_16px_-4px_rgba(194,155,118,0.7)]`
                      : 'bg-stone-100 text-stone-600'
                  }`}
                >
                  {getInitials(selectedCustomer.name)}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-[22px] font-bold leading-tight text-stone-900">{selectedCustomer.name}</h2>
                  <p dir="ltr" className="mt-0.5 text-right text-[14.5px] tabular-nums text-stone-500">{selectedCustomer.phone}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {selectedCustomer.isLoyal ? <Badge tone="gold">לקוחה קבועה</Badge> : <Badge tone="slate">ביקור אחד</Badge>}
                    {selectedCustomer.isDormant && <Badge tone="amber">לא הגיעה מזמן</Badge>}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpandedCustomer(null)}
                aria-label="סגירה"
                className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}
              >
                <X size={19} />
              </button>
            </div>

            {/* Quick actions */}
            <div className="mt-4 grid grid-cols-3 gap-2">
              <a
                href={`tel:${selectedCustomer.phone}`}
                className="flex h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-2xl bg-stone-100 text-[13.5px] font-semibold text-stone-800 active:scale-95"
              >
                <Phone size={20} /> חיוג
              </a>
              <button
                type="button"
                onClick={() => window.open(whatsappLink(selectedCustomer.phone))}
                className="flex h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-2xl bg-emerald-50 text-[13.5px] font-semibold text-emerald-700 active:scale-95"
              >
                <MessageCircle size={20} /> וואטסאפ
              </button>
              <button
                type="button"
                onClick={() => {
                  const c = selectedCustomer;
                  setExpandedCustomer(null);
                  openManualBookingModal('', { customerName: c.name, customerPhone: c.phone });
                }}
                className={`flex h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-2xl ${GOLD_GRADIENT} text-[13.5px] font-semibold text-white shadow-[0_6px_16px_-6px_rgba(150,113,79,0.8)] active:scale-95`}
              >
                <Plus size={20} strokeWidth={2.5} /> תור חדש
              </button>
            </div>

            {/* Stats */}
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { label: 'תורים', value: selectedCustomer.totalBookings },
                { label: 'לקוחה מאז', value: formatHeDate(selectedCustomer.firstVisit) },
                {
                  label: 'ביקור אחרון',
                  value: selectedCustomer.daysSinceLastVisit !== null ? formatDaysAgo(selectedCustomer.daysSinceLastVisit) : '—',
                },
              ].map(s => (
                <div key={s.label} className="rounded-2xl bg-stone-50 px-2 py-3 text-center ring-1 ring-inset ring-stone-900/[0.05]">
                  <p className="truncate text-[17px] font-bold leading-tight tabular-nums text-stone-900">{s.value}</p>
                  <p className="mt-1 text-[12px] text-stone-500">{s.label}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 flex items-center gap-1.5 px-1 text-[13.5px] text-stone-600">
              <Heart size={14} className="shrink-0 fill-red-400 text-red-400" />
              טיפול מועדף: <span className="truncate font-semibold text-[#8B6747]">{selectedCustomer.favoriteService}</span>
            </p>

            {/* Upcoming */}
            {selectedCustomer.upcoming.length > 0 && (
              <section className="mt-5">
                <h3 className="mb-2 text-[15px] font-bold text-stone-900">תורים קרובים</h3>
                <div className="space-y-2">
                  {selectedCustomer.upcoming.map(b => (
                    <div key={b.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#C29B76]/10 px-4 py-3 ring-1 ring-inset ring-[#C29B76]/25">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold text-stone-900">{b.service_title}</p>
                        <p className="mt-0.5 text-[13px] text-stone-600">
                          {b.date === todayStr ? 'היום' : `${formatHeWeekday(b.date)}, ${formatHeDate(b.date)}`} · <TimeRange start={b.start_time} end={b.end_time} />
                        </p>
                      </div>
                      <StatusChip status={b.status} />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* History */}
            <section className="mt-5">
              <h3 className="mb-2 text-[15px] font-bold text-stone-900">
                היסטוריה <span className="font-medium text-stone-400">({selectedCustomer.history.length})</span>
              </h3>
              {selectedCustomer.history.length === 0 ? (
                <p className="rounded-2xl bg-stone-50 px-4 py-3 text-[14px] text-stone-500">עדיין אין ביקורים קודמים.</p>
              ) : (
                <ol className="relative space-y-1 before:absolute before:bottom-3 before:right-[7px] before:top-3 before:w-px before:bg-stone-200">
                  {selectedCustomer.history.map(b => (
                    <li key={b.id} className="relative flex items-center justify-between gap-2 py-2 pr-6">
                      <span className={`absolute right-0 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white ring-[3px] ${b.status === 'pending' ? 'ring-amber-400' : 'ring-[#C29B76]'}`} />
                      <span className="min-w-0">
                        <span className="block truncate text-[14.5px] font-medium text-stone-800">{b.service_title}</span>
                        <span className="block text-[12.5px] tabular-nums text-stone-500">{formatHeDate(b.date)} · {b.start_time.slice(0, 5)}</span>
                      </span>
                      {b.status === 'pending' ? <Badge tone="amber">לא אושר</Badge> : <Badge tone="slate">בוצע</Badge>}
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {/* Manage: remove from list / block */}
            <section className="mt-6 border-t border-stone-900/[0.06] pt-4 pb-1">
              {customerAction === null ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomerAction('hide')}
                    className="flex h-12 items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-stone-700 ring-1 ring-inset ring-stone-900/10 active:bg-stone-50"
                  >
                    <Trash2 size={17} /> הסרה מהרשימה
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerAction('block')}
                    className="flex h-12 items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-red-600 ring-1 ring-inset ring-red-600/15 active:bg-red-50"
                  >
                    <Lock size={17} /> חסימת לקוחה
                  </button>
                </div>
              ) : (
                <div className={`anim-fade-up rounded-2xl p-4 ring-1 ring-inset ${customerAction === 'block' ? 'bg-red-50/70 ring-red-600/15' : 'bg-stone-50 ring-stone-900/[0.06]'}`}>
                  <p className="text-[15.5px] font-bold text-stone-900">
                    {customerAction === 'block' ? `לחסום את ${selectedCustomer.name}?` : `להסיר את ${selectedCustomer.name} מהרשימה?`}
                  </p>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-stone-600">
                    {customerAction === 'block'
                      ? 'היא תראה ביומן שאין תורים פנויים, בלי שום הודעה על חסימה. אפשר לבטל בכל רגע תחת ״חסומות״.'
                      : 'ההיסטוריה נשמרת לצורך הכנסות ותובנות. אם תקבע תור חדש בעתיד — היא תחזור לרשימה.'}
                  </p>
                  {selectedCustomer.upcoming.length > 0 && (
                    <p className="mt-2 flex items-start gap-1.5 text-[13.5px] font-medium text-amber-800">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                      יש לה {selectedCustomer.upcoming.length === 1 ? 'תור קרוב' : `${selectedCustomer.upcoming.length} תורים קרובים`} — {customerAction === 'block' ? 'החסימה' : 'ההסרה'} לא מבטלת אותם.
                    </p>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={savingFlag}
                      onClick={() => void (customerAction === 'block'
                        ? setCustomerBlocked(selectedCustomer.phone, selectedCustomer.name, true).then(ok => ok && setExpandedCustomer(null))
                        : removeCustomer(selectedCustomer))}
                      className={`flex h-12 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white disabled:opacity-60 ${customerAction === 'block' ? 'bg-red-600' : 'bg-stone-900'}`}
                    >
                      {savingFlag && <Loader2 size={17} className="animate-spin" />}
                      {customerAction === 'block' ? 'כן, לחסום' : 'כן, להסיר'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomerAction(null)}
                      className="h-12 rounded-2xl bg-white text-[15px] font-semibold text-stone-700 ring-1 ring-inset ring-stone-900/10"
                    >
                      ביטול
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ---------------- Block a phone number ---------------- */}
      {isBlockNumberOpen && (
        <div className={SCRIM} onClick={() => !savingFlag && setIsBlockNumberOpen(false)} role="dialog" aria-modal="true" aria-label="חסימת מספר טלפון">
          <form
            className={`${SHEET} px-4 pt-3 text-right sm:max-w-md`}
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (await setCustomerBlocked(blockNumberDraft.phone, blockNumberDraft.name.trim(), true)) setIsBlockNumberOpen(false);
            }}
          >
            <SheetHandle />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[20px] font-bold text-stone-900">חסימת מספר טלפון</h2>
                <p className="mt-0.5 text-[13.5px] leading-relaxed text-stone-500">גם למספר שעוד לא קבע תור. היומן ייראה לה מלא.</p>
              </div>
              <button type="button" onClick={() => setIsBlockNumberOpen(false)} aria-label="סגירה" className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}>
                <X size={19} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className={FIELD_LABEL}>מספר טלפון</span>
                <input
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  required
                  value={blockNumberDraft.phone}
                  onChange={(e) => setBlockNumberDraft(d => ({ ...d, phone: e.target.value }))}
                  placeholder="050-000-0000"
                  className={`${FIELD} text-right`}
                />
              </label>
              <label className="block">
                <span className={FIELD_LABEL}>שם (לא חובה)</span>
                <input
                  value={blockNumberDraft.name}
                  onChange={(e) => setBlockNumberDraft(d => ({ ...d, name: e.target.value }))}
                  placeholder="כדי לזהות אותה ברשימה"
                  className={FIELD}
                />
              </label>
            </div>
            <button type="submit" disabled={savingFlag || !blockNumberDraft.phone.trim()} className={`${BTN_DARK} mt-4 h-14 !bg-red-600 text-[16px]`}>
              {savingFlag ? <Loader2 size={18} className="animate-spin" /> : <Lock size={18} />} חסימה
            </button>
          </form>
        </div>
      )}

      {/* ---------------- Weekly hours sheet ---------------- */}
      {isWeeklyEditorOpen && (
        <div className={SCRIM} onClick={() => !savingWeekly && setIsWeeklyEditorOpen(false)} role="dialog" aria-modal="true" aria-label="שעות פעילות קבועות">
          <div className={`${SHEET} max-h-[94dvh] overflow-y-auto px-4 pt-3 text-right sm:max-w-md`} onClick={(e) => e.stopPropagation()}>
            <SheetHandle />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[20px] font-bold text-stone-900">שעות פעילות קבועות</h2>
                <p className="mt-0.5 text-[13.5px] leading-relaxed text-stone-500">
                  השינוי חל על כל השבועות הבאים. ימים שהגדרת להם שעות מותאמות לא ישתנו.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsWeeklyEditorOpen(false)}
                aria-label="סגירה"
                className={`${ACTION_CIRCLE} bg-stone-100 text-stone-600`}
              >
                <X size={19} />
              </button>
            </div>

            {/* Quick change for Sunday–Thursday */}
            <section className="mt-4 rounded-2xl bg-[#C29B76]/10 p-3.5 ring-1 ring-inset ring-[#C29B76]/25">
              <h3 className="text-[15px] font-bold text-stone-900">שינוי מהיר לימים א׳–ה׳</h3>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <label className="min-w-0">
                  <span className={FIELD_LABEL}>פתיחה</span>
                  <input type="time" value={quickWeekStart} onChange={e => setQuickWeekStart(e.target.value)} className={`${INPUT} min-w-0 bg-white`} />
                </label>
                <label className="min-w-0">
                  <span className={FIELD_LABEL}>סגירה</span>
                  <input type="time" value={quickWeekEnd} onChange={e => setQuickWeekEnd(e.target.value)} className={`${INPUT} min-w-0 bg-white`} />
                </label>
              </div>
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => {
                    setWeeklyDraft(prev => {
                      const next = { ...prev };
                      [0, 1, 2, 3, 4].forEach(d => { next[d] = { active: true, start: quickWeekStart, end: quickWeekEnd }; });
                      return next;
                    });
                  }}
                  className="h-12 w-full rounded-2xl bg-[#C29B76] text-[15px] font-bold text-white active:scale-[0.98]"
                >
                  החלה על ימים א׳–ה׳
                </button>
              </div>
            </section>

            {/* Per-day */}
            <ul className="mt-4 space-y-2">
              {[0, 1, 2, 3, 4, 5, 6].map(day => {
                const h = weeklyDraft[day];
                const changed = JSON.stringify(h) !== JSON.stringify(weeklyHours[day]);
                return (
                  <li
                    key={day}
                    className={`rounded-2xl p-3 ring-1 ring-inset transition-colors ${
                      changed ? 'bg-amber-50/60 ring-amber-500/30' : 'bg-stone-50 ring-stone-900/[0.06]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15.5px] font-bold text-stone-900">
                        יום {WEEKDAY_NAMES[day]}
                        {changed && <span className="mr-2 text-[12px] font-semibold text-amber-700">שונה</span>}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={h.active}
                        aria-label={`יום ${WEEKDAY_NAMES[day]} ${h.active ? 'פתוח' : 'סגור'}`}
                        onClick={() => updateDraftDay(day, { active: !h.active })}
                        className="flex h-10 items-center gap-2 rounded-full pl-1 pr-3 text-[13.5px] font-semibold text-stone-600"
                      >
                        {h.active ? 'פתוח' : 'סגור'}
                        <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${h.active ? 'bg-emerald-500' : 'bg-stone-300'}`}>
                          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${h.active ? 'right-1' : 'right-6'}`} />
                        </span>
                      </button>
                    </div>
                    {h.active && (
                      <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <input
                          type="time"
                          aria-label={`שעת פתיחה ביום ${WEEKDAY_NAMES[day]}`}
                          value={h.start}
                          onChange={e => updateDraftDay(day, { start: e.target.value })}
                          className={`${INPUT} h-11 min-w-0 bg-white`}
                        />
                        <span className="text-[14px] text-stone-400">עד</span>
                        <input
                          type="time"
                          aria-label={`שעת סגירה ביום ${WEEKDAY_NAMES[day]}`}
                          value={h.end}
                          onChange={e => updateDraftDay(day, { end: e.target.value })}
                          className={`${INPUT} h-11 min-w-0 bg-white`}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="sticky bottom-0 -mx-4 mt-4 bg-white px-4 pt-2">
              <button
                type="button"
                onClick={saveWeeklyEditor}
                disabled={savingWeekly || JSON.stringify(weeklyDraft) === JSON.stringify(weeklyHours)}
                className={`${BTN_DARK} h-14 text-[16px]`}
              >
                {savingWeekly && <Loader2 size={18} className="animate-spin" />}
                {savingWeekly ? 'שומרת...' : JSON.stringify(weeklyDraft) === JSON.stringify(weeklyHours) ? 'אין שינויים' : 'שמירת שעות הפעילות'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- "More" sheet ---------------- */}
      {isMoreOpen && (
        <div className={SCRIM} onClick={() => setIsMoreOpen(false)} role="dialog" aria-modal="true" aria-label="תפריט נוסף">
          <div className={`${SHEET} px-4 pt-3 sm:max-w-sm`} onClick={(e) => e.stopPropagation()}>
            <SheetHandle />
            <h2 className="mb-3 px-1 text-[18px] font-bold text-stone-900">עוד</h2>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'לקוחות קבועות', icon: Users, onClick: () => goToTab('customers'), active: activeTab === 'customers' },
                { label: 'שירותים ומחירון', icon: Sparkles, onClick: () => goToTab('services'), active: activeTab === 'services' },
                { label: 'תובנות והכנסות', icon: BarChart3, onClick: () => { setIsMoreOpen(false); setIsAnalyticsOpen(true); }, active: false },
                { label: 'פעילות אחרונה', icon: History, onClick: () => goToTab('activity'), active: activeTab === 'activity' },
                { label: 'ביקורות לקוחות', icon: Star, onClick: () => { setIsMoreOpen(false); setIsReviewsOpen(true); }, active: false },
                { label: pushOn ? 'התראות פעילות' : 'התראות לטלפון', icon: pushOn ? Bell : BellOff, onClick: () => { setIsMoreOpen(false); setIsPushOpen(true); }, active: false },
              ].map(({ label, icon: Icon, onClick, active }) => (
                <button
                  key={label}
                  type="button"
                  onClick={onClick}
                  className={`flex h-[5.5rem] flex-col items-start justify-between rounded-2xl p-3.5 text-right transition-all active:scale-[0.97] ${
                    active ? 'bg-stone-900 text-white' : 'bg-stone-50 text-stone-800 ring-1 ring-inset ring-stone-900/[0.06]'
                  }`}
                >
                  <Icon size={21} className={active ? 'text-[#E9CBA9]' : 'text-[#8B6747]'} />
                  <span className="text-[15px] font-semibold">{label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-red-600 ring-1 ring-inset ring-red-600/15 active:bg-red-50"
            >
              <LogOut size={18} /> התנתקות
            </button>
          </div>
        </div>
      )}

      {isReviewsOpen && <ReviewsAdminSheet onClose={() => setIsReviewsOpen(false)} />}
      {isPushOpen && <PushSettingsSheet onClose={() => setIsPushOpen(false)} onStatus={setPushOn} />}

      {/* ---------------- Bottom tab bar ---------------- */}
      <nav
        aria-label="ניווט ראשי"
        className={`fixed inset-x-0 bottom-0 z-[120] border-t ${HAIRLINE} bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl`}
      >
        <div className="mx-auto flex max-w-md items-stretch px-1">
          {NAV_TABS.map(({ id, label, icon: Icon, badge }) => {
            if (id === 'add') {
              return (
                <div key={id} className="flex flex-1 items-start justify-center">
                  <button
                    type="button"
                    onClick={() => openManualBookingModal()}
                    aria-label="קביעת תור חדש"
                    className={`-mt-5 flex h-[3.75rem] w-[3.75rem] items-center justify-center rounded-full ${GOLD_GRADIENT} text-white shadow-[0_10px_24px_-8px_rgba(150,113,79,0.9)] ring-4 ring-[#F6F1EA] transition-transform active:scale-90`}
                  >
                    <Plus size={28} strokeWidth={2.6} />
                  </button>
                </div>
              );
            }
            const isActive = id === 'more' ? isMoreTabActive || isMoreOpen : activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => (id === 'more' ? setIsMoreOpen(true) : goToTab(id))}
                aria-current={isActive ? 'page' : undefined}
                className="relative flex h-[4.25rem] flex-1 flex-col items-center justify-center gap-1 transition-transform active:scale-95"
              >
                <span
                  className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200 ${
                    isActive ? 'bg-[#C29B76]/18 text-[#7A5A3D]' : 'text-stone-400'
                  }`}
                >
                  <Icon size={22} strokeWidth={isActive ? 2.3 : 1.8} />
                </span>
                <span className={`text-[12px] leading-none ${isActive ? 'font-bold text-stone-900' : 'font-medium text-stone-500'}`}>
                  {label}
                </span>
                {!!badge && badge > 0 && (
                  <span className="absolute right-[calc(50%-1.6rem)] top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold leading-none tabular-nums text-white ring-2 ring-white">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
