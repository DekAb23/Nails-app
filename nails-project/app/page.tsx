'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { SiWaze } from 'react-icons/si';
import { FaWhatsapp } from 'react-icons/fa';
import {
  CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, Instagram, MapPin, MessageSquareText, Navigation, Phone,
  Star, Sun, Sunrise, Sunset, Wallet,
} from 'lucide-react';
import { supabase, Booking, BlockedDate, BlockedTimeSlot, DailySchedule, Service } from '@/lib/supabase';
import { clearAllSessions, createVerifiedSession, isPhoneVerified } from '@/lib/session';
import { fetchWeeklyHours, FALLBACK_WEEKLY_HOURS, WeeklyHours } from '@/lib/businessHours';
import {
  formatPhone, loadProfile, normalizeIsraeliMobile, otpErrorMessage, otpSendFailedMessage, requestOtp, saveProfile, verifyOtp,
} from '@/lib/customerApi';
import OTPInput from '@/components/OTPInput';
import ReviewsSection from '@/components/ReviewsSection';
import MonthCalendar from '@/components/customer/MonthCalendar';
import MyAppointmentsSheet from '@/components/customer/MyAppointmentsSheet';
import { AccessibilitySheet, PrivacySheet } from '@/components/customer/InfoSheets';
import {
  BTN_PRIMARY, BTN_SECONDARY, BUSINESS, CARD, FIELD, FIELD_LABEL, Spinner, StepIndicator, UIProvider,
  addToCalendar, formatDuration, formatLongDate, formatPrice, toDateKey, useUI,
} from '@/components/customer/ui';

type Step = 'services' | 'calendar' | 'contact' | 'verification' | 'success';

const STEP_NUMBER: Record<Step, number> = { services: 1, calendar: 2, contact: 3, verification: 4, success: 5 };
const HEADER_HEIGHT = 56;

type PendingBooking = { customer_name: string; customer_phone: string; service_id: string; date: string; start_time: string };
type BookedSummary = { title: string; date: string; start: string; end: string; duration: string; price: string };
type Slot = { start: string; end: string; key: string };

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const fromMinutes = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const codedError = (code: string) => Object.assign(new Error(code), { code });
const errorCode = (err: unknown) => (typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '');

export default function Home() {
  return (
    <UIProvider>
      <BookingApp />
    </UIProvider>
  );
}

/* ------------------------------------------------------------------ *
 * Layout pieces
 * ------------------------------------------------------------------ */

function TopBar({ overHero, onMyAppointments }: { overHero: boolean; onMyAppointments: () => void }) {
  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        overHero ? 'bg-transparent' : 'border-b border-stone-900/[0.06] bg-ivory/85 backdrop-blur-xl'
      }`}
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="mx-auto flex max-w-2xl items-center justify-between px-4" style={{ height: HEADER_HEIGHT }}>
        <span
          className={`font-[family-name:var(--font-playfair)] text-[19px] italic tracking-wide text-stone-900 transition-opacity duration-300 ${overHero ? 'opacity-0' : 'opacity-100'}`}
          aria-hidden={overHero}
        >
          Adar Cosmetics
        </span>
        <button
          type="button"
          onClick={onMyAppointments}
          className="flex h-10 items-center gap-2 rounded-full border border-stone-900/[0.08] bg-white/90 px-4 text-[14px] font-semibold text-stone-800 shadow-sm backdrop-blur-md transition-transform active:scale-95"
        >
          <CalendarDays size={17} className="text-champagne-deep" aria-hidden="true" />
          התורים שלי
        </button>
      </div>
    </header>
  );
}

function QuickAction({ href, label, children, external }: { href: string; label: string; children: React.ReactNode; external?: boolean }) {
  return (
    <a
      href={href}
      aria-label={label}
      title={label}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className="flex h-12 w-12 items-center justify-center rounded-full border border-stone-900/[0.06] bg-white text-stone-800 shadow-[0_8px_20px_-10px_rgba(28,25,23,0.45)] transition-transform active:scale-90"
    >
      {children}
    </a>
  );
}

function Hero({ rating, onRatingClick }: { rating: { count: number; average: number } | null; onRatingClick: () => void }) {
  return (
    <div className="relative">
      <div className="relative h-[236px] overflow-hidden">
        <Image src="/hero-bg.jpeg" alt="" fill priority sizes="100vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/5 to-ivory" />
        <div className="relative flex h-full items-center justify-center px-6" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 24px)' }}>
          <div className="anim-fade-up w-full max-w-[19rem] rounded-[1.75rem] border border-white/60 bg-white/75 px-6 py-5 text-center shadow-[0_20px_50px_-20px_rgba(28,25,23,0.5)] backdrop-blur-xl">
            <h1 className="whitespace-nowrap font-[family-name:var(--font-playfair)] text-[30px] italic leading-none text-stone-900">ADAR COSMETICS</h1>
            <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-[0.35em] text-champagne-deep">Boutique Experience</p>
          </div>
        </div>
      </div>

      <div className="relative -mt-7 flex justify-center gap-4">
        <QuickAction href={BUSINESS.whatsapp} label="שליחת הודעה בוואטסאפ" external><FaWhatsapp size={22} aria-hidden="true" /></QuickAction>
        <QuickAction href={`tel:${BUSINESS.phone}`} label="חיוג לאדר"><Phone size={20} aria-hidden="true" /></QuickAction>
        <QuickAction href={BUSINESS.waze} label="ניווט ב-Waze" external><SiWaze size={21} aria-hidden="true" /></QuickAction>
        <QuickAction href={BUSINESS.instagram} label="אינסטגרם" external><Instagram size={20} aria-hidden="true" /></QuickAction>
      </div>

      <div className="mt-3 flex items-center justify-center gap-2 text-[13px] text-stone-500">
        <span className="flex items-center gap-1"><MapPin size={14} aria-hidden="true" /> אור עקיבא</span>
        {rating && rating.count > 0 && (
          <>
            <span className="h-3 w-px bg-stone-300" aria-hidden="true" />
            <button type="button" onClick={onRatingClick} className="flex h-8 items-center gap-1 font-semibold text-stone-700">
              <Star size={14} className="text-champagne" fill="currentColor" aria-hidden="true" />
              <span className="tabular-nums">{rating.average.toFixed(1)}</span>
              <span className="font-normal text-stone-500">({rating.count} ביקורות)</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Fixed bottom bar for the main action of the current step. */
function ActionBar({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="anim-sheet-up fixed inset-x-0 bottom-0 z-40 border-t border-stone-900/[0.06] bg-ivory/90 backdrop-blur-xl"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 pt-3">{children}</div>
    </div>
  );
}

function SummaryRow({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sand text-champagne-deep">
        <Icon size={17} aria-hidden="true" />
      </span>
      <span className="text-[14px] text-stone-500">{label}</span>
      <span className="mr-auto text-left text-[15px] font-semibold text-stone-900">{value}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Booking app
 * ------------------------------------------------------------------ */

function BookingApp() {
  const { toast } = useUI();

  const [step, setStep] = useState<Step>('services');
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; phone?: string }>({});

  const [services, setServices] = useState<Service[]>([]);
  const [servicesLoaded, setServicesLoaded] = useState(false);
  const [blockedDates, setBlockedDates] = useState<BlockedDate[]>([]);
  const [weeklyHours, setWeeklyHours] = useState<WeeklyHours>(FALLBACK_WEEKLY_HOURS);
  const [dbMaxCalendarDate, setDbMaxCalendarDate] = useState<string | null>(null);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [blockedTimeSlots, setBlockedTimeSlots] = useState<BlockedTimeSlot[]>([]);
  const [dailySchedule, setDailySchedule] = useState<DailySchedule | null>(null);
  const [loadingDay, setLoadingDay] = useState(false);
  // Bumped after a slot collision so the day's availability is re-fetched.
  const [slotsRefreshKey, setSlotsRefreshKey] = useState(0);

  const [savingBooking, setSavingBooking] = useState(false);
  const [pendingBooking, setPendingBooking] = useState<PendingBooking | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationError, setVerificationError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [bookedSummary, setBookedSummary] = useState<BookedSummary | null>(null);

  const [rating, setRating] = useState<{ count: number; average: number } | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [showMyAppointments, setShowMyAppointments] = useState(false);
  const [showAccessibility, setShowAccessibility] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const slotsRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  /* ---------- Data ---------- */

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from('services').select('*').order('created_at', { ascending: true });
      if (!error && data) setServices(data);
      setServicesLoaded(true);
    })();
    (async () => {
      const { data: bd } = await supabase.from('blocked_dates').select('*');
      setBlockedDates(bd || []);
      setWeeklyHours(await fetchWeeklyHours());
      const { data: ds } = await supabase.from('daily_schedules').select('*').eq('date', '2035-12-31').maybeSingle();
      if (ds?.start_time) setDbMaxCalendarDate(ds.start_time);
    })();
  }, []);

  useEffect(() => {
    const profile = loadProfile();
    if (!profile) return;
    // Prefill from this device; runs once after mount because localStorage is client-only.
    setCustomerName(profile.name);
    setCustomerPhone(formatPhone(profile.phone));
  }, []);

  useEffect(() => {
    if (!selectedDate) return;
    const dateStr = toDateKey(selectedDate);
    let cancelled = false;
    (async () => {
      setLoadingDay(true);
      try {
        const busyRes = await fetch(`/api/availability?date=${dateStr}`, { cache: 'no-store' });
        const busy = busyRes.ok ? ((await busyRes.json()).busy as Booking[]) : [];
        const { data: bt } = await supabase.from('blocked_time_slots').select('*').eq('date', dateStr);
        const { data: ds = null } = await supabase.from('daily_schedules').select('*').eq('date', dateStr).maybeSingle();
        if (cancelled) return;
        setBookings(busy || []);
        setBlockedTimeSlots(bt || []);
        setDailySchedule(ds);
      } finally {
        if (!cancelled) setLoadingDay(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedDate, slotsRefreshKey]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 150);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Each step starts at the top, with focus on its heading for screen readers.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  /* ---------- Derived ---------- */

  const service = useMemo(() => services.find(s => s.id === selectedService) ?? null, [services, selectedService]);
  const serviceDuration = service ? formatDuration(service.duration_minutes, service.duration) : '';
  const servicePrice = service ? formatPrice(service.price) : '';

  const maxDate = useMemo(() => {
    if (dbMaxCalendarDate) {
      const [y, m, d] = dbMaxCalendarDate.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    const d = new Date();
    d.setMonth(d.getMonth() + 2);
    return d;
  }, [dbMaxCalendarDate]);

  const blockedSet = useMemo(() => new Set(blockedDates.map(b => b.date)), [blockedDates]);

  const isDayDisabled = useCallback((date: Date) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (date < today) return true;
    const last = new Date(maxDate);
    last.setHours(23, 59, 59, 999);
    if (date > last) return true;
    if (!weeklyHours[date.getDay()]?.active) return true;
    return blockedSet.has(toDateKey(date));
  }, [maxDate, weeklyHours, blockedSet]);

  const availableSlots = useMemo<Slot[]>(() => {
    if (!service || !selectedDate) return [];
    const weekday = weeklyHours[selectedDate.getDay()];
    let startMin = weekday?.active ? toMinutes(weekday.start) : 0;
    let endMin = weekday?.active ? toMinutes(weekday.end) : 0;
    if (dailySchedule) {
      startMin = toMinutes(dailySchedule.start_time);
      endMin = toMinutes(dailySchedule.end_time);
    }
    const blocked = blockedTimeSlots.map(bt => ({ start: toMinutes(bt.start_time), end: toMinutes(bt.end_time) }));
    const duration = service.duration_minutes;
    const slots: Slot[] = [];
    for (let pos = startMin; pos + duration <= endMin; pos += 30) {
      const end = pos + duration;
      const taken = bookings.some(b => pos < toMinutes(b.end_time) && end > toMinutes(b.start_time));
      const isBlocked = blocked.some(b => pos < b.end && end > b.start);
      if (!taken && !isBlocked) slots.push({ start: fromMinutes(pos), end: fromMinutes(end), key: fromMinutes(pos) });
    }
    const now = new Date();
    if (toDateKey(selectedDate) === toDateKey(now)) {
      const nowMin = now.getHours() * 60 + now.getMinutes();
      return slots.filter(s => toMinutes(s.start) > nowMin);
    }
    return slots;
  }, [service, selectedDate, bookings, blockedTimeSlots, dailySchedule, weeklyHours]);

  const slotGroups = useMemo(() => {
    const groups = [
      { id: 'morning', label: 'בוקר', icon: Sunrise, slots: [] as Slot[] },
      { id: 'noon', label: 'צהריים', icon: Sun, slots: [] as Slot[] },
      { id: 'evening', label: 'אחר הצהריים וערב', icon: Sunset, slots: [] as Slot[] },
    ];
    for (const s of availableSlots) {
      const m = toMinutes(s.start);
      groups[m < 12 * 60 ? 0 : m < 16 * 60 ? 1 : 2].slots.push(s);
    }
    return groups.filter(g => g.slots.length);
  }, [availableSlots]);

  const selectedSlot = availableSlots.find(s => s.key === selectedTime) ?? null;

  /* ---------- Actions ---------- */

  const selectDate = (date: Date) => {
    setSelectedDate(date);
    setSelectedTime(null);
    setTimeout(() => slotsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  };

  const backToCalendarAfterCollision = (message: string) => {
    setSlotsRefreshKey(k => k + 1);
    setSelectedTime(null);
    setPendingBooking(null);
    setStep('calendar');
    toast(message, 'error');
  };

  const isSlotStillFree = async (date: string, start: string, end: string) => {
    const res = await fetch(`/api/availability?date=${date}`, { cache: 'no-store' });
    if (!res.ok) return true;
    const { busy = [] } = await res.json().catch(() => ({}));
    return !(busy as { start_time: string; end_time: string }[]).some(
      b => toMinutes(start) < toMinutes(b.end_time) && toMinutes(end) > toMinutes(b.start_time)
    );
  };

  // The server creates the booking for the phone verified in the session cookie and notifies the manager.
  const createBookingOnServer = async (data: Omit<PendingBooking, 'customer_phone'>) => {
    const res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (res.status === 401) throw codedError('NOT_VERIFIED');
    if (res.status === 409 || res.status === 400) throw codedError('SLOT_COLLISION');
    if (!res.ok) throw codedError('BOOKING_FAILED');
    return (await res.json()).booking;
  };

  const finishBooking = (name: string, phone: string) => {
    saveProfile(name, phone);
    if (service && selectedDate && selectedSlot) {
      setBookedSummary({
        title: service.title,
        date: toDateKey(selectedDate),
        start: selectedSlot.start,
        end: selectedSlot.end,
        duration: serviceDuration,
        price: servicePrice,
      });
    }
    setPendingBooking(null);
    setStep('success');
  };

  const validateContact = () => {
    const errors: { name?: string; phone?: string } = {};
    if (customerName.trim().length < 2) errors.name = 'נא להזין שם מלא';
    if (!normalizeIsraeliMobile(customerPhone)) errors.phone = 'נא להזין מספר נייד תקין (10 ספרות, מתחיל ב-05)';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const submitContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBooking) return;
    if (!service || !selectedDate || !selectedSlot) {
      backToCalendarAfterCollision('נא לבחור מועד מחדש');
      return;
    }
    if (!validateContact()) return;

    const name = customerName.trim();
    const phone = normalizeIsraeliMobile(customerPhone)!;
    const dateStr = toDateKey(selectedDate);
    const request = { customer_name: name, service_id: String(service.id), date: dateStr, start_time: selectedSlot.start };

    setSavingBooking(true);
    try {
      // Re-check live availability so she doesn't verify a slot someone else just took.
      if (!(await isSlotStillFree(dateStr, selectedSlot.start, selectedSlot.end))) throw codedError('SLOT_COLLISION');

      // Returning customer with a valid server session: book directly.
      if (isPhoneVerified(phone)) {
        try {
          await createBookingOnServer(request);
          finishBooking(name, phone);
          return;
        } catch (err) {
          if (errorCode(err) !== 'NOT_VERIFIED') throw err;
          clearAllSessions();
        }
      }

      const sent = await requestOtp(phone, 'booking');
      if (sent.status === 409) throw codedError('SLOT_COLLISION');
      if (!sent.ok) {
        toast(otpSendFailedMessage(sent.status), 'error');
        return;
      }
      setPendingBooking({ ...request, customer_phone: phone });
      setVerificationCode('');
      setVerificationError('');
      setResendCooldown(30);
      setStep('verification');
    } catch (err) {
      console.error('Booking error:', err);
      if (errorCode(err) === 'SLOT_COLLISION') backToCalendarAfterCollision('השעה שבחרת כבר נתפסה. בחרי בבקשה שעה אחרת.');
      else toast('משהו השתבש בקביעת התור. נסי שוב.', 'error');
    } finally {
      setSavingBooking(false);
    }
  };

  const verifyAndBook = async (code = verificationCode) => {
    if (!pendingBooking || code.length !== 4 || verifying) return;
    setVerifying(true);
    setVerificationError('');
    try {
      const result = await verifyOtp(pendingBooking.customer_phone, code);
      if (!result.verified) {
        setVerificationError(otpErrorMessage(result.error));
        setVerificationCode('');
        return;
      }
      createVerifiedSession(pendingBooking.customer_phone);
      const { customer_phone, ...request } = pendingBooking;
      await createBookingOnServer(request);
      finishBooking(request.customer_name, customer_phone);
    } catch (err) {
      console.error('Verification error:', err);
      if (errorCode(err) === 'SLOT_COLLISION') backToCalendarAfterCollision('השעה שבחרת נתפסה הרגע. בחרי בבקשה שעה אחרת — המספר שלך כבר מאומת.');
      else setVerificationError('לא הצלחנו לשמור את התור, נסי שוב');
    } finally {
      setVerifying(false);
    }
  };

  const resendCode = async () => {
    if (!pendingBooking || resendCooldown > 0) return;
    const sent = await requestOtp(pendingBooking.customer_phone, 'booking');
    if (!sent.ok) {
      toast(otpSendFailedMessage(sent.status), 'error');
      return;
    }
    setVerificationCode('');
    setVerificationError('');
    setResendCooldown(30);
    toast('שלחנו קוד חדש', 'success');
  };

  const startOver = () => {
    setSelectedService(null);
    setSelectedDate(null);
    setSelectedTime(null);
    setBookedSummary(null);
    setStep('services');
  };

  const scrollToReviews = () => document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  /* ---------- Render ---------- */

  const inFlow = step === 'calendar' || step === 'contact' || step === 'verification';
  const showActionBar = (step === 'services' && !!service) || (step === 'calendar' && !!selectedSlot);
  const backTarget: Partial<Record<Step, Step>> = { calendar: 'services', contact: 'calendar', verification: 'contact' };

  const stepHeading = (text: string, sub?: React.ReactNode) => (
    <div className="mb-5">
      <h2 ref={headingRef} tabIndex={-1} className="text-[24px] font-bold leading-tight text-stone-900 outline-none">{text}</h2>
      {sub && <p className="mt-1.5 text-[15px] leading-relaxed text-stone-500">{sub}</p>}
    </div>
  );

  const bookingSummaryCard = (
    <div className={`${CARD} mb-5 flex items-center gap-3 p-3.5`}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sand text-champagne-deep">
        <CalendarDays size={20} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-bold text-stone-900">{service?.title}</p>
        <p className="truncate text-[13px] text-stone-500">
          {step === 'calendar' || !selectedDate || !selectedSlot
            ? `${serviceDuration} · ${servicePrice}`
            : <>{formatLongDate(selectedDate)} · <span dir="ltr" className="tabular-nums">{selectedSlot.start}</span></>}
        </p>
      </div>
      <button
        type="button"
        onClick={() => setStep(step === 'calendar' ? 'services' : 'calendar')}
        className="h-10 shrink-0 rounded-xl px-3 text-[14px] font-semibold text-champagne-ink active:bg-sand"
      >
        שינוי
      </button>
    </div>
  );

  return (
    <div className="min-h-dvh overflow-x-hidden bg-ivory text-right text-stone-900 selection:bg-champagne/25">
      <a href="#main" className="sr-only z-[500] rounded-xl bg-stone-900 px-4 py-3 text-white focus:not-sr-only focus:fixed focus:right-4 focus:top-4">
        דילוג לתוכן הראשי
      </a>

      <TopBar overHero={step === 'services' && !scrolled} onMyAppointments={() => setShowMyAppointments(true)} />

      {step === 'services' ? (
        <Hero rating={rating} onRatingClick={scrollToReviews} />
      ) : (
        <div style={{ height: `calc(${HEADER_HEIGHT}px + env(safe-area-inset-top))` }} />
      )}

      {inFlow && (
        <div className="mx-auto max-w-2xl px-4 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStep(backTarget[step]!)}
              className="-mr-2 flex h-11 items-center gap-0.5 rounded-xl px-2 text-[15px] font-semibold text-stone-700 active:bg-stone-900/5"
            >
              <ChevronRight size={20} aria-hidden="true" /> חזרה
            </button>
          </div>
          <div className="mt-1">
            <StepIndicator current={STEP_NUMBER[step]} />
          </div>
        </div>
      )}

      <main id="main" className={`mx-auto max-w-2xl px-4 pb-6 ${inFlow ? 'pt-6' : 'pt-5'}`}>
        {/* ---------------- Step 1: services ---------------- */}
        {step === 'services' && (
          <div className="anim-fade-up">
            <section aria-labelledby="services-title">
              <div className="mb-3 flex items-end justify-between">
                <h2 id="services-title" ref={headingRef} tabIndex={-1} className="text-[22px] font-bold text-stone-900 outline-none">בחרי טיפול</h2>
                {servicesLoaded && services.length > 0 && <span className="text-[13px] text-stone-400">{services.length} טיפולים</span>}
              </div>

              {!servicesLoaded ? (
                <div className="space-y-2.5" aria-busy="true" aria-label="טוען טיפולים">
                  {[0, 1, 2, 3, 4].map(i => <div key={i} className="skeleton h-[4.5rem] rounded-[1.375rem]" />)}
                </div>
              ) : services.length === 0 ? (
                <div className={`${CARD} p-6 text-center text-[15px] text-stone-500`}>
                  לא הצלחנו לטעון את הטיפולים. כדאי לרענן את הדף, או{' '}
                  <a href={BUSINESS.whatsapp} className="font-semibold text-champagne-ink underline underline-offset-4">לכתוב לנו בוואטסאפ</a>.
                </div>
              ) : (
                <div role="radiogroup" aria-labelledby="services-title" className="space-y-2.5">
                  {services.map(s => {
                    const active = selectedService === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setSelectedService(active ? null : s.id)}
                        className={`flex w-full items-center gap-3.5 rounded-[1.375rem] border p-4 text-right transition-all duration-200 active:scale-[0.99] ${
                          active
                            ? 'border-champagne bg-[#FDF8F2] shadow-[0_0_0_1px_var(--color-champagne),0_14px_30px_-18px_rgba(165,126,92,0.6)]'
                            : 'border-stone-900/[0.06] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)] hover:border-stone-900/15'
                        }`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all ${
                            active ? 'border-champagne bg-champagne text-white' : 'border-stone-300 bg-white'
                          }`}
                          aria-hidden="true"
                        >
                          {active && <Check size={14} strokeWidth={3} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[16px] font-semibold leading-snug text-stone-900">{s.title}</span>
                          <span className="mt-0.5 flex items-center gap-1 text-[13px] text-stone-500">
                            <Clock size={13} aria-hidden="true" /> {formatDuration(s.duration_minutes, s.duration)}
                          </span>
                        </span>
                        <span className="shrink-0 text-[17px] font-bold tabular-nums text-stone-900">{formatPrice(s.price)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <ReviewsSection onSummary={setRating} />
          </div>
        )}

        {/* ---------------- Step 2: date & time ---------------- */}
        {step === 'calendar' && (
          <div className="anim-fade-up">
            {stepHeading('מתי נוח לך להגיע?')}
            {bookingSummaryCard}

            <div className={`${CARD} p-3`}>
              <MonthCalendar selected={selectedDate} onSelect={selectDate} isDisabled={isDayDisabled} maxDate={maxDate} />
            </div>

            <div ref={slotsRef} className="scroll-mt-24">
              {!selectedDate ? (
                <p className="mt-5 flex items-center justify-center gap-2 text-center text-[14px] text-stone-500">
                  <CalendarDays size={16} aria-hidden="true" /> בחרי יום כדי לראות את השעות הפנויות
                </p>
              ) : (
                <section className="mt-6" aria-labelledby="slots-title" aria-busy={loadingDay}>
                  <h3 id="slots-title" className="mb-3 text-[17px] font-bold text-stone-900">{formatLongDate(selectedDate)}</h3>
                  {loadingDay ? (
                    <div className="grid grid-cols-3 gap-2">
                      {Array.from({ length: 9 }).map((_, i) => <div key={i} className="skeleton h-12 rounded-xl" />)}
                    </div>
                  ) : slotGroups.length === 0 ? (
                    <div className={`${CARD} p-5 text-center`}>
                      <p className="text-[16px] font-bold text-stone-900">אין שעות פנויות ביום הזה</p>
                      <p className="mt-1 text-[14px] text-stone-500">אפשר לבחור יום אחר, או לכתוב לאדר ולבדוק אם מתפנה מקום.</p>
                      <a href={BUSINESS.whatsapp} target="_blank" rel="noopener noreferrer" className={`${BTN_SECONDARY} mt-4`}>
                        <FaWhatsapp size={18} className="text-[#25D366]" aria-hidden="true" /> שאלה בוואטסאפ
                      </a>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {slotGroups.map(group => (
                        <div key={group.id} role="radiogroup" aria-label={group.label}>
                          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-stone-500">
                            <group.icon size={15} aria-hidden="true" /> {group.label}
                          </p>
                          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {group.slots.map(slot => {
                              const active = selectedTime === slot.key;
                              return (
                                <button
                                  key={slot.key}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  aria-label={`${slot.start} עד ${slot.end}`}
                                  onClick={() => setSelectedTime(active ? null : slot.key)}
                                  className={`h-12 rounded-xl border text-[16px] font-semibold tabular-nums transition-all duration-150 active:scale-95 ${
                                    active
                                      ? 'border-stone-900 bg-stone-900 text-white shadow-[0_8px_18px_-8px_rgba(28,25,23,0.7)]'
                                      : 'border-stone-900/10 bg-white text-stone-800 hover:border-champagne'
                                  }`}
                                >
                                  {slot.start}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
        )}

        {/* ---------------- Step 3: details ---------------- */}
        {step === 'contact' && (
          <div className="anim-fade-up">
            {stepHeading('כמעט סיימנו', 'לאן לשלוח את האישור על התור?')}
            {bookingSummaryCard}

            <form onSubmit={submitContact} noValidate className="space-y-4">
              <div>
                <label htmlFor="customer-name" className={FIELD_LABEL}>שם מלא</label>
                <input
                  id="customer-name"
                  value={customerName}
                  onChange={(e) => { setCustomerName(e.target.value); setFieldErrors(f => ({ ...f, name: undefined })); }}
                  autoComplete="name"
                  enterKeyHint="next"
                  placeholder="איך קוראים לך?"
                  aria-invalid={!!fieldErrors.name}
                  aria-describedby={fieldErrors.name ? 'name-error' : undefined}
                  className={`${FIELD} ${fieldErrors.name ? '!border-red-300' : ''}`}
                />
                {fieldErrors.name && <p id="name-error" role="alert" className="mt-1.5 text-[14px] text-red-600">{fieldErrors.name}</p>}
              </div>
              <div>
                <label htmlFor="customer-phone" className={FIELD_LABEL}>טלפון נייד</label>
                <input
                  id="customer-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  enterKeyHint="send"
                  dir="ltr"
                  value={customerPhone}
                  onChange={(e) => { setCustomerPhone(e.target.value); setFieldErrors(f => ({ ...f, phone: undefined })); }}
                  placeholder="050-000-0000"
                  aria-invalid={!!fieldErrors.phone}
                  aria-describedby={fieldErrors.phone ? 'phone-error' : 'phone-hint'}
                  className={`${FIELD} text-right ${fieldErrors.phone ? '!border-red-300' : ''}`}
                />
                {fieldErrors.phone ? (
                  <p id="phone-error" role="alert" className="mt-1.5 text-[14px] text-red-600">{fieldErrors.phone}</p>
                ) : (
                  <p id="phone-hint" className="mt-1.5 flex items-center gap-1.5 text-[13px] text-stone-500">
                    <MessageSquareText size={14} aria-hidden="true" /> נשלח לך קוד אימות ב-SMS
                  </p>
                )}
              </div>

              <button type="submit" disabled={savingBooking} className={`${BTN_PRIMARY} !mt-6`}>
                {savingBooking ? <><Spinner /> רגע אחד...</> : <>המשך לאימות <ChevronLeft size={19} aria-hidden="true" /></>}
              </button>
              <p className="text-center text-[13px] leading-relaxed text-stone-500">
                בהמשך את מאשרת את{' '}
                <button type="button" onClick={() => setShowPrivacy(true)} className="font-semibold text-stone-700 underline underline-offset-4">מדיניות הפרטיות</button>
              </p>
            </form>
          </div>
        )}

        {/* ---------------- Step 4: verification ---------------- */}
        {step === 'verification' && pendingBooking && (
          <div className="anim-fade-up text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-[1.25rem] bg-sand text-champagne-deep">
              <MessageSquareText size={28} aria-hidden="true" />
            </div>
            <h2 ref={headingRef} tabIndex={-1} className="text-[24px] font-bold text-stone-900 outline-none">הזיני את הקוד שקיבלת</h2>
            <p className="mt-1.5 text-[15px] text-stone-500">
              שלחנו SMS עם קוד בן 4 ספרות ל-<span dir="ltr" className="font-semibold text-stone-900">{formatPhone(pendingBooking.customer_phone)}</span>
            </p>

            <div className="mt-7">
              <OTPInput
                value={verificationCode}
                onChange={(v) => { setVerificationCode(v); setVerificationError(''); }}
                onComplete={(v) => void verifyAndBook(v)}
                error={verificationError}
                disabled={verifying}
              />
            </div>

            <button type="button" onClick={() => void verifyAndBook()} disabled={verifying || verificationCode.length !== 4} className={`${BTN_PRIMARY} mt-2`}>
              {verifying ? <><Spinner /> קובעת את התור...</> : 'אישור וקביעת התור'}
            </button>

            <div className="mt-3 flex items-center justify-center gap-4 text-[14px]">
              <button type="button" onClick={resendCode} disabled={resendCooldown > 0} className="h-11 px-2 font-semibold text-champagne-ink disabled:font-normal disabled:text-stone-400">
                {resendCooldown > 0 ? `שליחה חוזרת בעוד ${resendCooldown} שנ׳` : 'לא הגיע? שליחה חוזרת'}
              </button>
              <span className="h-4 w-px bg-stone-300" aria-hidden="true" />
              <button type="button" onClick={() => setStep('contact')} className="h-11 px-2 font-semibold text-stone-600">שינוי מספר</button>
            </div>
          </div>
        )}

        {/* ---------------- Done ---------------- */}
        {step === 'success' && (
          <div className="pt-4 text-center">
            <div className="anim-pop-in mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-champagne-light via-champagne to-champagne-deep shadow-[0_18px_40px_-14px_rgba(165,126,92,0.8)]">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path className="anim-draw-check" d="M5 12.5l4.5 4.5L19 7.5" stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <h2 ref={headingRef} tabIndex={-1} className="anim-fade-up mt-5 text-[26px] font-bold text-stone-900 outline-none">הבקשה נשלחה!</h2>
            <p className="anim-fade-up mx-auto mt-2 max-w-xs text-[15px] leading-relaxed text-stone-500">
              התור שמור לך וממתין לאישור של אדר. ברגע שיאושר, תקבלי SMS עם כל הפרטים.
            </p>

            {bookedSummary && (
              <>
                <div className={`${CARD} anim-fade-up mt-6 divide-y divide-stone-900/[0.06] px-4 text-right`}>
                  <SummaryRow icon={Star} label="טיפול" value={bookedSummary.title} />
                  <SummaryRow icon={CalendarDays} label="מועד" value={formatLongDate(bookedSummary.date)} />
                  <SummaryRow icon={Clock} label="שעה" value={<span dir="ltr" className="tabular-nums">{bookedSummary.start}–{bookedSummary.end}</span>} />
                  {bookedSummary.price && <SummaryRow icon={Wallet} label="מחיר" value={bookedSummary.price} />}
                  <SummaryRow icon={MapPin} label="כתובת" value={BUSINESS.address} />
                </div>

                <div className="anim-fade-up mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => addToCalendar({ title: `${bookedSummary.title} · Adar Cosmetics`, date: bookedSummary.date, start: bookedSummary.start, end: bookedSummary.end })}
                    className={BTN_SECONDARY}
                  >
                    <CalendarPlus size={18} aria-hidden="true" /> הוספה ליומן
                  </button>
                  <a href={BUSINESS.waze} target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}>
                    <Navigation size={18} aria-hidden="true" /> ניווט
                  </a>
                </div>
              </>
            )}

            <button type="button" onClick={startOver} className={`${BTN_PRIMARY} mt-3`}>סיום</button>
          </div>
        )}
      </main>

      {showActionBar && step === 'services' && service && (
        <ActionBar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold text-stone-900">{service.title}</p>
            <p className="text-[13px] text-stone-500">{serviceDuration} · {servicePrice}</p>
          </div>
          <button type="button" onClick={() => setStep('calendar')} className={`${BTN_PRIMARY} !w-auto shrink-0 px-6`}>
            בחירת מועד <ChevronLeft size={19} aria-hidden="true" />
          </button>
        </ActionBar>
      )}
      {showActionBar && step === 'calendar' && selectedDate && selectedSlot && (
        <ActionBar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold text-stone-900">{formatLongDate(selectedDate)}</p>
            <p className="text-[13px] text-stone-500">בשעה <span dir="ltr" className="tabular-nums">{selectedSlot.start}</span></p>
          </div>
          <button type="button" onClick={() => setStep('contact')} className={`${BTN_PRIMARY} !w-auto shrink-0 px-7`}>
            המשך <ChevronLeft size={19} aria-hidden="true" />
          </button>
        </ActionBar>
      )}

      <footer className={`mx-auto max-w-2xl px-4 pt-6 text-center ${showActionBar ? 'pb-32' : 'pb-10'}`} style={showActionBar ? undefined : { paddingBottom: 'max(2.5rem, env(safe-area-inset-bottom))' }}>
        <div className="mx-auto mb-5 h-px w-16 bg-champagne/40" aria-hidden="true" />
        <p className="font-[family-name:var(--font-playfair)] text-[17px] italic text-stone-800">Adar Cosmetics</p>
        <p className="mt-1 text-[13px] text-stone-500">{BUSINESS.address} · <a href={`tel:${BUSINESS.phone}`} dir="ltr" className="tabular-nums">{BUSINESS.phoneDisplay}</a></p>
        <div className="mt-3 flex items-center justify-center gap-1 text-[13px]">
          <button type="button" onClick={() => setShowAccessibility(true)} className="h-10 px-2 font-medium text-stone-600 underline-offset-4 hover:underline">הצהרת נגישות</button>
          <span className="text-stone-300" aria-hidden="true">·</span>
          <button type="button" onClick={() => setShowPrivacy(true)} className="h-10 px-2 font-medium text-stone-600 underline-offset-4 hover:underline">מדיניות פרטיות</button>
        </div>
        <p className="mt-1 text-[12px] text-stone-400" dir="ltr">© {new Date().getFullYear()} Adar Cosmetics</p>
      </footer>

      <MyAppointmentsSheet
        open={showMyAppointments}
        onClose={() => setShowMyAppointments(false)}
        onBookNew={() => { setShowMyAppointments(false); startOver(); }}
      />
      <AccessibilitySheet open={showAccessibility} onClose={() => setShowAccessibility(false)} />
      <PrivacySheet open={showPrivacy} onClose={() => setShowPrivacy(false)} />
    </div>
  );
}
