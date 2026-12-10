'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import { SiWaze } from 'react-icons/si';
import { Instagram, Phone, Calendar, Check, X, Lock, RotateCcw, History } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/dist/style.css';
import { format } from 'date-fns';
import { supabase, Booking, BlockedDate, BlockedTimeSlot, DailySchedule, Service } from '@/lib/supabase';
import { isPhoneVerified, createVerifiedSession, clearAllSessions, getAllVerifiedPhones } from '@/lib/session';
import { fetchWeeklyHours, FALLBACK_WEEKLY_HOURS, WeeklyHours } from '@/lib/businessHours';

type Step = 'services' | 'calendar' | 'contact' | 'verification' | 'success';

type TemporaryBookingData = {
  customer_name: string;
  customer_phone: string;
  service_id: string;
  service_title: string;
  service_name?: string;
  service_duration: number;
  service_price: string | number;
  date: string;
  start_time: string;
  end_time: string;
  cancellation_token: string;
  status: string;
  is_verified: boolean;
  verification_code: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isValidPhoneNumber(phone: string): boolean {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('972')) digits = '0' + digits.slice(3);
  return /^05\d{8}$/.test(digits);
}

function OTPInput({ value, onChange, error }: { value: string, onChange: (val: string) => void, error?: string }) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  
  const digits = useMemo(() => {
    const arr = value.split('').slice(0, 4);
    while (arr.length < 4) arr.push('');
    return arr;
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    const val = e.target.value.replace(/\D/g, '').slice(-1);
    const newDigits = [...digits];
    newDigits[index] = val;
    onChange(newDigits.join(''));
    if (val && index < 3) inputs.current[index + 1]?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputs.current[index - 1]?.focus();
    }
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex gap-3" dir="ltr">
        {[0, 1, 2, 3].map((i) => (
          <input
            key={i}
            ref={(el) => { inputs.current[i] = el; }}
            type="tel"
            inputMode="numeric"
            maxLength={1}
            value={digits[i]}
            onChange={(e) => handleChange(e, i)}
            onKeyDown={(e) => handleKeyDown(e, i)}
            className={`w-12 h-14 md:w-14 md:h-16 bg-white border ${error ? 'border-red-300' : 'border-slate-100'} rounded-2xl text-center text-2xl font-light shadow-sm focus:ring-1 focus:ring-[#c9a961] outline-none transition-all`}
          />
        ))}
      </div>
      {error && <p className="text-red-500 text-[10px] font-bold uppercase tracking-widest animate-pulse">{error}</p>}
    </div>
  );
}

export default function Home() {
  const [step, setStep] = useState<Step>('services');
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [bookings, setBookings] = useState<Booking[]>([]);
  // Bumped after a slot collision so the day's availability is re-fetched.
  const [slotsRefreshKey, setSlotsRefreshKey] = useState(0);
  const [, setLoadingBookings] = useState(false);
  const [savingBooking, setSavingBooking] = useState(false);
  const [, setBookingError] = useState('');
  
  const [verificationCode, setVerificationCode] = useState<string>('');
  const [temporaryBookingData, setTemporaryBookingData] = useState<TemporaryBookingData | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verificationError, setVerificationError] = useState<string>('');
  const [resendingOtp, setResendingOtp] = useState(false);
  const [otpResendFeedback, setOtpResendFeedback] = useState('');
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);
  
  const [showMyAppointments, setShowMyAppointments] = useState(false);
  const [appointmentsPhone, setAppointmentsPhone] = useState<string>('');
  const [myAppointments, setMyAppointments] = useState<Booking[]>([]);
  const [showHistory, setShowHistory] = useState(false); 
  const [appointmentsVerified, setAppointmentsVerified] = useState(false);
  const [appointmentsVerificationCode, setAppointmentsVerificationCode] = useState<string>('');
  const [appointmentsVerificationError, setAppointmentsVerificationError] = useState<string>('');
  const [appointmentsNeedsVerification, setAppointmentsNeedsVerification] = useState(false);
  const [appointmentsLoading, setAppointmentsLoading] = useState(false);
  const [appointmentsError, setAppointmentsError] = useState<string>(''); 
  const [, setShowAccessibilityModal] = useState(false);
  const [, setShowPrivacyModal] = useState(false);

  const [blockedDates, setBlockedDates] = useState<BlockedDate[]>([]);
  const [blockedTimeSlots, setBlockedTimeSlots] = useState<BlockedTimeSlot[]>([]);
  const [dailySchedule, setDailySchedule] = useState<DailySchedule | null>(null);
  const [weeklyHours, setWeeklyHours] = useState<WeeklyHours>(FALLBACK_WEEKLY_HOURS);
  const [services, setServices] = useState<Service[]>([]);
  
  const [dbMaxCalendarDate, setDbMaxCalendarDate] = useState<string | null>(null);

  useEffect(() => {
    const fetchServices = async () => {
      const { data, error } = await supabase
        .from('services')
        .select('*')
        .order('created_at', { ascending: true });
      if (!error && data) setServices(data);
    };
    fetchServices();
  }, []);

  useEffect(() => {
    if (otpResendCooldown <= 0) return;
    const timer = setTimeout(() => setOtpResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [otpResendCooldown]);

  useEffect(() => {
    if (!otpResendFeedback) return;
    const timer = setTimeout(() => setOtpResendFeedback(''), 4000);
    return () => clearTimeout(timer);
  }, [otpResendFeedback]);

  const selectedServiceData = useMemo(() => {
    const found = services.find(s => s.id === selectedService);
    if (!found) return null;
    return {
      id: found.id,
      title: found.title,
      price: found.price,
      duration: found.duration,
      durationMinutes: found.duration_minutes
    };
  }, [services, selectedService]);

  const isFormValid = customerName.trim().length > 0 && isValidPhoneNumber(customerPhone);

  const isBookingPast = (bookingDate: string, startTime: string) => {
    const now = new Date();
    const bookingDateTime = new Date(`${bookingDate}T${startTime}`);
    return now >= bookingDateTime;
  };

  const splitAppointments = useMemo(() => {
    const future: Booking[] = [];
    const past: Booking[] = [];
    
    myAppointments.forEach(app => {
      if (isBookingPast(app.date, app.start_time)) {
        past.push(app);
      } else {
        future.push(app);
      }
    });

    return {
      future: future.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time)),
      past: past.sort((a, b) => b.date.localeCompare(a.date) || b.start_time.localeCompare(a.start_time))
    };
  }, [myAppointments]);

  useEffect(() => { fetchData(); }, []);
  const fetchData = async () => {
    const { data: bd } = await supabase.from('blocked_dates').select('*');
    setBlockedDates(bd || []);

    setWeeklyHours(await fetchWeeklyHours());

    const { data: ds } = await supabase.from('daily_schedules').select('*').eq('date', '2035-12-31').maybeSingle();
    if (ds && ds.start_time) {
      setDbMaxCalendarDate(ds.start_time);
    }
  };

  useEffect(() => {
    if (selectedDate) {
      const dateStr = format(selectedDate, 'yyyy-MM-dd');
      const fetchDayData = async () => {
        setLoadingBookings(true);
        const busyRes = await fetch(`/api/availability?date=${dateStr}`, { cache: 'no-store' });
        const b = busyRes.ok ? ((await busyRes.json()).busy as Booking[]) : [];
        const { data: bt } = await supabase.from('blocked_time_slots').select('*').eq('date', dateStr);
        const { data: ds = null } = await supabase.from('daily_schedules').select('*').eq('date', dateStr).maybeSingle();
        setBookings(b || []); setBlockedTimeSlots(bt || []); setDailySchedule(ds);
        setLoadingBookings(false);
      };
      fetchDayData();
    }
  }, [selectedDate, slotsRefreshKey]);

  const parseDateString = (dateStr: string): Date => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
    return date;
  };

  const disabledDates = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    
    let maxDate = new Date();
    if (dbMaxCalendarDate) {
      const [y, m, d] = dbMaxCalendarDate.split('-').map(Number);
      maxDate = new Date(y, m - 1, d);
      maxDate.setHours(23, 59, 59, 999);
    } else {
      maxDate.setMonth(maxDate.getMonth() + 2);
    }

    const blockedDateObjects = blockedDates.map(bd => parseDateString(bd.date));
    const closedWeekdays = Object.entries(weeklyHours).filter(([, h]) => !h.active).map(([day]) => Number(day));
    return [{ before: today }, { after: maxDate }, { dayOfWeek: closedWeekdays }, ...blockedDateObjects];
  }, [blockedDates, dbMaxCalendarDate, weeklyHours]);

  const availableSlots = useMemo(() => {
    if (!selectedServiceData || !selectedDate) return [];
    const timeToMinutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
    const formatTime = (minutes: number) => { const h = Math.floor(minutes / 60); const m = minutes % 60; return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`; };
    const weekday = weeklyHours[selectedDate.getDay()];
    let workingStartMinutes = weekday.active ? timeToMinutes(weekday.start) : 0;
    let workingEndMinutes = weekday.active ? timeToMinutes(weekday.end) : 0;
    if (dailySchedule) { workingStartMinutes = timeToMinutes(dailySchedule.start_time); workingEndMinutes = timeToMinutes(dailySchedule.end_time); }
    const dateBlockedSlots = blockedTimeSlots.map(bt => ({ start: timeToMinutes(bt.start_time), end: timeToMinutes(bt.end_time) }));
    const duration = selectedServiceData.durationMinutes;
    const slots = [];
    let currentPos = workingStartMinutes;
    while (currentPos + duration <= workingEndMinutes) {
      const slotEnd = currentPos + duration;
      const isTaken = bookings.some(b => currentPos < timeToMinutes(b.end_time) && slotEnd > timeToMinutes(b.start_time));
      const isBlocked = dateBlockedSlots.some(b => currentPos < b.end && slotEnd > b.start);
      if (!isTaken && !isBlocked) slots.push({ start: formatTime(currentPos), end: formatTime(slotEnd), key: formatTime(currentPos) });
      currentPos += 30;
    }
    const today = new Date();
    if (format(selectedDate, 'yyyy-MM-dd') === format(today, 'yyyy-MM-dd')) {
      const nowMins = today.getHours() * 60 + today.getMinutes();
      return slots.filter(s => timeToMinutes(s.start) > nowMins);
    }
    return slots;
  }, [selectedServiceData, selectedDate, bookings, blockedTimeSlots, dailySchedule, weeklyHours]);

  const slotCollision = () => Object.assign(new Error('SLOT_COLLISION'), { code: 'SLOT_COLLISION' });
  const notVerified = () => Object.assign(new Error('NOT_VERIFIED'), { code: 'NOT_VERIFIED' });

  // Live check (via the server) that a slot is still free, without exposing other customers' details.
  const isSlotStillFree = async (date: string, start: string, end: string) => {
    const res = await fetch(`/api/availability?date=${date}`, { cache: 'no-store' });
    if (!res.ok) return true;
    const { busy = [] } = await res.json().catch(() => ({}));
    const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    return !(busy as { start_time: string; end_time: string }[]).some(
      (b) => toMin(start) < toMin(b.end_time) && toMin(end) > toMin(b.start_time)
    );
  };

  // The server creates the booking for the phone verified in the session cookie and notifies the manager.
  const createBookingOnServer = async (data: { customer_name: string; service_id: string; date: string; start_time: string }) => {
    const res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (res.status === 401) throw notVerified();
    if (res.status === 409 || res.status === 400) throw slotCollision();
    if (!res.ok) throw new Error('BOOKING_FAILED');
    return (await res.json()).booking;
  };

  const requestOtp = async (phone: string, purpose: 'booking' | 'appointments') => {
    const res = await fetch('/api/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, purpose }),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok && json.success === true, noBookings: json.reason === 'NO_BOOKINGS', status: res.status };
  };

  const verifyOtp = async (phone: string, code: string) => {
    const res = await fetch('/api/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, code }),
    });
    const json = await res.json().catch(() => ({}));
    return { verified: json.verified === true, error: String(json.error || '') };
  };

  const otpErrorMessage = (error: string) =>
    error === 'EXPIRED' ? 'הקוד פג תוקף. בקשי קוד חדש'
      : error === 'TOO_MANY_ATTEMPTS' ? 'יותר מדי ניסיונות. בקשי קוד חדש'
        : 'קוד אימות שגוי';

  const otpSendFailedMessage = (status: number) =>
    status === 429
      ? 'נשלחו יותר מדי קודים. נסי שוב בעוד כמה דקות.'
      : 'שגיאה בשליחת קוד האימות ב-SMS. אנא ודאי שמספר הטלפון תקין ונסי שנית.';

  const handleWhatsAppBooking = async (e?: React.MouseEvent | React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (savingBooking) return;
    setBookingError('');
    setVerificationError('');

    if (!selectedServiceData || !selectedDate || !selectedTime) {
      setBookingError('נא לבחור שירות, תאריך ושעה');
      alert('נא לבחור שירות, תאריך ושעה');
      return;
    }

    const nameTrimmed = customerName.trim();
    if (!nameTrimmed) {
      setBookingError('נא להזין שם מלא');
      alert('נא להזין שם מלא');
      return;
    }

    let cleanPhone = String(customerPhone || '').replace(/\D/g, '');
    if (cleanPhone.startsWith('972')) {
      cleanPhone = '0' + cleanPhone.slice(3);
    }
    if (!/^05\d{8}$/.test(cleanPhone)) {
      setBookingError('מספר טלפון לא תקין');
      alert('מספר טלפון לא תקין');
      return;
    }

    setSavingBooking(true);
    try {
      const targetDate = selectedDate instanceof Date ? selectedDate : new Date(selectedDate || Date.now());
      const dateStr = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;

      const duration = Number(selectedServiceData?.durationMinutes) || 60;
      const slot = availableSlots.find((s) => s.key === selectedTime);
      const startTimeStr = (slot?.start || selectedTime || '').slice(0, 5);
      if (!slot || !/^\d{2}:\d{2}$/.test(startTimeStr)) {
        throw slotCollision();
      }

      const [sh, sm] = startTimeStr.split(':').map(Number);
      const endTotal = (sh || 0) * 60 + (sm || 0) + duration;
      const endTimeStr = slot.end
        || `${String(Math.floor(endTotal / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`;

      // Re-check live availability so the customer doesn't verify a slot someone else just took.
      if (!(await isSlotStillFree(dateStr, startTimeStr, endTimeStr))) {
        throw slotCollision();
      }

      const bookingRequest = { customer_name: nameTrimmed, service_id: String(selectedServiceData.id), date: dateStr, start_time: startTimeStr };

      // Returning customer with a valid server session: book directly.
      if (isPhoneVerified(cleanPhone)) {
        try {
          await createBookingOnServer(bookingRequest);
          setStep('success');
          return;
        } catch (err: unknown) {
          if (!(isRecord(err) && err.code === 'NOT_VERIFIED')) throw err;
          clearAllSessions();
        }
      }

      const sent = await requestOtp(cleanPhone, 'booking');
      if (!sent.ok) {
        alert(otpSendFailedMessage(sent.status));
        return;
      }

      setTemporaryBookingData({
        customer_name: nameTrimmed,
        customer_phone: cleanPhone,
        service_id: String(selectedServiceData.id),
        service_title: selectedServiceData.title,
        service_duration: duration,
        service_price: selectedServiceData.price,
        date: dateStr,
        start_time: startTimeStr,
        end_time: endTimeStr,
        cancellation_token: '',
        status: 'pending',
        is_verified: false,
        verification_code: '',
      });
      setVerificationCode('');
      setVerificationError('');
      setBookingError('');
      setOtpResendFeedback('');
      setOtpResendCooldown(30);
      setStep('verification');
    } catch (err: unknown) {
      console.error('handleWhatsAppBooking error:', err);
      const errorDetails = isRecord(err) ? err : {};
      if (errorDetails.code === 'SLOT_COLLISION') {
        setSlotsRefreshKey((k) => k + 1);
        setSelectedTime(null);
        setStep('calendar');
        setBookingError('השעה שנבחרה כבר אינה זמינה, אנא בחרי שעה אחרת.');
        alert('השעה שנבחרה כבר אינה זמינה, אנא בחרי שעה אחרת.');
      } else {
        setBookingError('שגיאה ברישום התור. אנא נסי שנית.');
        alert('שגיאה ברישום התור. אנא נסי שנית.');
      }
    } finally {
      setSavingBooking(false);
    }
  };

  const handleVerification = async () => {
    if (!temporaryBookingData || verificationCode.length !== 4 || verifying) return;
    setVerifying(true);
    setVerificationError('');

    try {
      const result = await verifyOtp(temporaryBookingData.customer_phone, verificationCode);
      if (!result.verified) {
        setVerificationError(otpErrorMessage(result.error));
        setVerificationCode('');
        return;
      }
      createVerifiedSession(temporaryBookingData.customer_phone);

      await createBookingOnServer({
        customer_name: temporaryBookingData.customer_name,
        service_id: temporaryBookingData.service_id,
        date: temporaryBookingData.date,
        start_time: temporaryBookingData.start_time,
      });

      setTemporaryBookingData(null);
      setStep('success');
    } catch (err: unknown) {
      console.error('handleVerification error:', err);
      const errorDetails = isRecord(err) ? err : {};
      if (errorDetails.code === 'SLOT_COLLISION') {
        // The phone is already verified, so send her straight back to pick another time.
        setSlotsRefreshKey((k) => k + 1);
        setTemporaryBookingData(null);
        setSelectedTime(null);
        setStep('calendar');
        setVerificationError('');
        alert('השעה שנבחרה נתפסה הרגע על ידי לקוחה אחרת. אנא בחרי שעה אחרת.');
      } else {
        setVerificationError('שגיאה בשמירת התור, אנא נסי שנית');
      }
    } finally {
      setVerifying(false);
    }
  };

  const fetchMyAppointments = useCallback(async (phone: string, skipVerification = false) => {
    const phoneDigits = phone.replace(/\D/g, '');
    if (!isValidPhoneNumber(phoneDigits)) {
      setAppointmentsError('נא להזין מספר טלפון נייד תקין בן 10 ספרות (המתחיל ב-05)');
      setAppointmentsLoading(false);
      return;
    }
    setAppointmentsLoading(true);
    setAppointmentsError('');

    // With a valid server session, load the bookings directly.
    if (skipVerification || isPhoneVerified(phoneDigits)) {
      const res = await fetch('/api/my-bookings', { cache: 'no-store' });
      if (res.ok) {
        const { phone: sessionPhone, bookings: list = [] } = await res.json();
        if (sessionPhone === phoneDigits) {
          if (list.length === 0) {
            setAppointmentsError('לא נמצאו תורים רשומים עבור מספר טלפון זה.');
            setAppointmentsVerified(false);
          } else {
            setMyAppointments(list);
            setAppointmentsVerified(true);
          }
          setAppointmentsLoading(false);
          return;
        }
      }
      clearAllSessions();
    }

    const sent = await requestOtp(phoneDigits, 'appointments');
    if (sent.noBookings) {
      setAppointmentsError('לא נמצאו תורים רשומים עבור מספר טלפון זה.');
      setAppointmentsVerified(false);
      setAppointmentsLoading(false);
      return;
    }
    if (!sent.ok) {
      alert(otpSendFailedMessage(sent.status));
      setAppointmentsLoading(false);
      return;
    }

    setAppointmentsNeedsVerification(true);
    setOtpResendFeedback('');
    setOtpResendCooldown(30);
    setAppointmentsLoading(false);
  }, []);

  useEffect(() => {
    if (!showMyAppointments) return;
    const verifiedPhones = getAllVerifiedPhones();
    if (verifiedPhones.length > 0) {
      setAppointmentsPhone(verifiedPhones[0]);
      void fetchMyAppointments(verifiedPhones[0], true);
    }
  }, [showMyAppointments, fetchMyAppointments]);

  const handleAppointmentsVerification = async () => {
    const phoneDigits = appointmentsPhone.replace(/\D/g, '');
    if (appointmentsVerificationCode.length !== 4) return;

    const result = await verifyOtp(phoneDigits, appointmentsVerificationCode);
    if (result.verified) {
      createVerifiedSession(phoneDigits);
      setAppointmentsVerificationError('');
      setAppointmentsNeedsVerification(false);
      await fetchMyAppointments(phoneDigits, true);
    } else {
      setAppointmentsVerificationError(otpErrorMessage(result.error));
    }
  };

  const handleResendBookingOtp = async () => {
    if (!temporaryBookingData || resendingOtp || otpResendCooldown > 0) return;
    setResendingOtp(true);
    setOtpResendFeedback('');
    setVerificationError('');
    try {
      const sent = await requestOtp(temporaryBookingData.customer_phone, 'booking');
      if (!sent.ok) {
        alert(otpSendFailedMessage(sent.status));
        return;
      }
      setVerificationCode('');
      setOtpResendFeedback('קוד חדש נשלח אלייך!');
      setOtpResendCooldown(30);
    } catch (err) {
      console.error(err);
      alert(otpSendFailedMessage(0));
    } finally {
      setResendingOtp(false);
    }
  };

  const handleResendAppointmentsOtp = async () => {
    if (resendingOtp || otpResendCooldown > 0) return;
    setResendingOtp(true);
    setOtpResendFeedback('');
    setAppointmentsVerificationError('');
    try {
      const sent = await requestOtp(appointmentsPhone.replace(/\D/g, ''), 'appointments');
      if (!sent.ok) {
        alert(otpSendFailedMessage(sent.status));
        return;
      }
      setAppointmentsVerificationCode('');
      setOtpResendFeedback('קוד חדש נשלח אלייך!');
      setOtpResendCooldown(30);
    } catch (err) {
      console.error(err);
      alert(otpSendFailedMessage(0));
    } finally {
      setResendingOtp(false);
    }
  };

  const handleCancelAppointment = async (id: string) => {
    const appToCancel = myAppointments.find(a => a.id === id);
    if (!appToCancel) return;

    if (isBookingPast(appToCancel.date, appToCancel.start_time)) {
      alert('לא ניתן לבטל תור שזמנו כבר הגיע או עבר.');
      return;
    }

    if (!confirm('לבטל את התור?')) return;
    const res = await fetch('/api/my-bookings/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      setMyAppointments(prev => prev.filter(a => a.id !== id));
    } else if (res.status === 401) {
      clearAllSessions();
      setAppointmentsVerified(false);
      alert('פג תוקף האימות. אנא אמתי את מספר הטלפון שוב.');
    } else {
      alert('שגיאה בביטול התור. אנא נסי שנית.');
    }
  };

  const formatDateString = (dateStr: string): string => { 
    if(!dateStr) return '';
    const [, m, d] = dateStr.split('-').map(Number);
    return `${d}.${m}`;
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#FCFBFA] font-sans text-slate-900 selection:bg-[#c9a961]/20 overflow-x-hidden text-right">
      <button onClick={() => { setShowMyAppointments(true); setMyAppointments([]); setAppointmentsPhone(''); setAppointmentsVerified(false); setAppointmentsNeedsVerification(false); setAppointmentsVerificationCode(''); setAppointmentsError(''); setShowHistory(false); }} className="fixed top-5 left-5 z-[100] bg-white/80 backdrop-blur-md border border-slate-200 text-slate-800 px-5 py-2.5 rounded-full shadow-sm transition-all text-xs font-semibold flex items-center gap-2 active:scale-95"><Calendar size={14} className="text-[#c9a961]" /> התורים שלי</button>

      <div className="relative w-full h-[40vh] md:h-[50vh] overflow-hidden">
        <Image src="/hero-bg.jpeg" alt="Adar Cosmetics" fill priority className="object-cover brightness-[0.85]" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-[#FCFBFA]" />
        <div className="relative h-full flex flex-col items-center justify-center text-center px-4 pt-8">
          <div className="bg-white/80 backdrop-blur-xl rounded-[2.5rem] shadow-2xl px-10 py-10 md:px-16 md:py-14 mb-6 max-w-md w-full border border-white/50">
            <h1 className="text-4xl md:text-5xl font-serif italic text-slate-900 mb-2 uppercase">ADAR COSMETICS</h1>
            <p className="text-[#c9a961] text-[10px] tracking-[0.4em] uppercase font-bold">Boutique Experience</p>
          </div>
          <div className="flex items-center justify-center gap-6">
            <a href="https://wa.me/972508917748" target="_blank" rel="noopener noreferrer" className="w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center border border-white"><Image src="https://upload.wikimedia.org/wikipedia/commons/6/6b/WhatsApp.svg" width={24} height={24} alt="WA" /></a>
            <a href="tel:0508917748" className="w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center border border-white"><Phone size={22} className="text-[#c9a961]" /></a>
            <a href="https://waze.com/ul?q=מור 5, אור עקיבא" target="_blank" rel="noopener noreferrer" className="w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center border border-white"><SiWaze size={22} className="text-[#33CCFF]" /></a>
            <a href="https://www.instagram.com/adar_abergel_cosmetics/" target="_blank" rel="noopener noreferrer" className="w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center border border-white"><Instagram size={22} className="text-[#E1306C]" /></a>
          </div>
        </div>
      </div>
      
      <main className="max-w-2xl mx-auto px-4 mt-6">
        {step === 'services' && (
          <div className="space-y-6 animate-in fade-in duration-1000">
            <div className="grid grid-cols-1 gap-4">
              {services.map((s) => (
                <div key={s.id} onClick={() => setSelectedService(s.id)} className={`group cursor-pointer p-7 rounded-[2rem] transition-all border shadow-sm ${selectedService === s.id ? 'border-[#c9a961] bg-[#E5E1D8]' : 'border-slate-100 bg-[#FAF9F6] hover:bg-white'}`}>
                  <div className="flex justify-between items-center">
                    <div className="flex flex-col gap-1 text-right">
                      <h3 className="text-lg font-light text-slate-800">{s.title}</h3>
                      <p className="text-[10px] tracking-widest uppercase text-slate-400">{s.duration}</p>
                    </div>
                    <div className="text-left flex flex-col items-end"><span className="text-xl font-light text-slate-900">{s.price}</span><div className={`mt-1 h-[1px] w-5 bg-[#c9a961] ${selectedService === s.id ? 'w-full' : 'group-hover:w-full'}`}></div></div>
                  </div>
                </div>
              ))}
              {services.length === 0 && (
                <p className="text-center py-12 text-slate-400 font-light text-sm animate-pulse">טוען רשימת טיפולים מעודכנת...</p>
              )}
            </div>
            <div className="flex justify-center pt-8"><button onClick={() => setStep('calendar')} disabled={!selectedService} className={`px-16 py-4 rounded-full font-semibold transition-all shadow-lg text-sm tracking-widest uppercase ${selectedService ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-300'}`}>המשך לבחירת זמן</button></div>
          </div>
        )}

        {step === 'calendar' && (
          <div className="space-y-8 animate-in fade-in duration-500 bg-white p-10 rounded-[3rem] shadow-xl border border-slate-50">
            <button onClick={() => setStep('services')} className="text-slate-400 hover:text-slate-950 flex items-center gap-2 font-medium text-xs uppercase tracking-widest">← חזרה</button>
            <div className="flex justify-center p-2"><DayPicker mode="single" selected={selectedDate || undefined} onSelect={(date) => { setSelectedDate(date || null); setSelectedTime(null); }} disabled={disabledDates} /></div>
            {selectedDate && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {availableSlots.map((slot) => (
                  <button key={slot.key} onClick={() => setSelectedTime(slot.key)} className={`py-4 rounded-2xl text-sm font-medium transition-all border ${selectedTime === slot.key ? 'bg-slate-900 text-white border-slate-900 shadow-md' : 'bg-[#FAF9F6] border-transparent text-slate-600 hover:border-[#c9a961]/20'}`}>{slot.start}</button>
                ))}
              </div>
            )}
            <div className="flex justify-center pt-4"><button onClick={() => setStep('contact')} disabled={!selectedDate || !selectedTime} className={`px-16 py-4 rounded-full font-bold transition-all shadow-xl ${selectedDate && selectedTime ? 'bg-[#c9a961] text-white' : 'bg-slate-100 text-slate-300'}`}>המשך</button></div>
          </div>
        )}

        {step === 'contact' && (
          <div className="space-y-8 animate-in fade-in duration-500 bg-white p-12 rounded-[3rem] shadow-2xl border border-slate-50">
            <button onClick={() => setStep('calendar')} className="text-slate-400 hover:text-slate-950 flex items-center gap-2 font-medium text-xs uppercase tracking-widest">← חזרה</button>
            <div className="space-y-6 text-center">
              <h2 className="text-3xl font-sans font-semibold not-italic leading-tight text-slate-900">פרטי יצירת קשר</h2>
              <div className="space-y-4">
                <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="שם מלא" className="w-full bg-[#FAF9F6] border-none rounded-2xl px-8 py-5 outline-none focus:ring-1 focus:ring-[#c9a961] text-center text-lg font-light" />
                <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="מספר טלפון" className="w-full bg-[#FAF9F6] border-none rounded-2xl px-8 py-5 outline-none focus:ring-1 focus:ring-[#c9a961] text-center text-lg font-light" dir="ltr" />
              </div>
              <button type="button" onClick={handleWhatsAppBooking} disabled={!isFormValid || savingBooking} className={`w-full py-5 rounded-full font-bold text-sm tracking-[0.2em] uppercase shadow-2xl transition-all ${isFormValid ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-300'}`}>{savingBooking ? 'מעבד...' : 'בקשת תור ב-SMS'}</button>
            </div>
          </div>
        )}

        {step === 'verification' && (
          <div className="flex flex-col items-center py-20 space-y-10 animate-in fade-in bg-white rounded-[3rem] p-10 shadow-xl border border-slate-50">
            <div className="w-20 h-20 bg-slate-900 rounded-[2rem] flex items-center justify-center text-white shadow-2xl rotate-6"><Lock size={28} /></div>
            <div className="text-center">
              <h2 className="text-3xl font-sans font-semibold not-italic leading-tight mb-2">אימות טלפון</h2>
              <p className="text-[10px] text-slate-400 uppercase font-bold tracking-widest">הזיני את הקוד שנשלח אלייך</p>
            </div>
            <OTPInput value={verificationCode} onChange={setVerificationCode} error={verificationError} />
            <div className="flex flex-col items-center gap-2">
              {otpResendFeedback && (
                <p className="text-[10px] font-medium tracking-wider text-[#c9a961] animate-in fade-in">{otpResendFeedback}</p>
              )}
              <button
                type="button"
                onClick={handleResendBookingOtp}
                disabled={resendingOtp || otpResendCooldown > 0}
                className="text-xs text-slate-500 hover:text-slate-800 underline underline-offset-4 tracking-wider transition-colors py-1 disabled:opacity-40 disabled:no-underline disabled:hover:text-slate-500"
              >
                {resendingOtp
                  ? 'שולחת קוד...'
                  : otpResendCooldown > 0
                    ? `שלחי שוב בעוד ${otpResendCooldown} שניות`
                    : 'לא קיבלת קוד? שלחי שוב'}
              </button>
            </div>
            <button onClick={handleVerification} disabled={verifying || verificationCode.length !== 4} className="w-full max-w-xs py-5 bg-slate-900 text-white rounded-full font-bold shadow-2xl uppercase tracking-widest text-[10px] active:scale-95 transition-all">שלחי בקשת תור</button>
          </div>
        )}

        {step === 'success' && (
          <div className="text-center py-24 px-8 space-y-8 bg-white rounded-[4rem] border border-slate-50 shadow-2xl animate-in zoom-in">
            <div className="w-20 h-20 bg-amber-500 rounded-full flex items-center justify-center mx-auto text-white shadow-2xl animate-bounce"><Check size={36} /></div>
            <h2 className="text-4xl font-sans font-semibold not-italic leading-tight text-slate-900">הבקשה נשלחה!</h2>
            <p className="text-slate-500 max-w-sm mx-auto leading-relaxed text-sm">
              התור שלך שוריין במערכת וממתין כעת לאישור הסופי של אדר. <br />
              ברגע שהתור יאושר , תקבלי הודעת SMS למכשירך עם פרטי התור המלאים ! ❤️
            </p>
            <button onClick={() => window.location.reload()} className="px-16 py-5 bg-slate-950 text-white rounded-full font-bold shadow-2xl uppercase tracking-widest text-xs">סגור</button>
          </div>
        )}
      </main>

      {showMyAppointments && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-md z-[200] flex items-center justify-center p-4 animate-in fade-in" onClick={() => setShowMyAppointments(false)}>
          <div className="bg-[#FCFBFA] rounded-[3.5rem] shadow-2xl max-w-md w-full max-h-[85vh] overflow-hidden flex flex-col animate-in zoom-in-95" onClick={(e) => e.stopPropagation()}>
            <div className="bg-white px-10 py-8 flex items-center justify-between border-b border-slate-50">
              <h2 className="text-2xl font-sans font-semibold not-italic leading-tight">{showHistory ? 'היסטוריית הטיפולים שלי' : 'התורים העתידיים שלי'}</h2>
              <button onClick={() => setShowMyAppointments(false)} className="bg-slate-50 p-2.5 rounded-full text-slate-400"><X size={20} /></button>
            </div>
            
            {appointmentsVerified && !appointmentsNeedsVerification && (
              <div className="bg-white px-10 py-3 flex gap-3 border-b border-slate-100">
                <button onClick={() => setShowHistory(false)} className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${!showHistory ? 'bg-slate-900 text-white shadow-sm' : 'bg-slate-50 text-slate-400'}`}>תורים קרובים</button>
                <button onClick={() => setShowHistory(true)} className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${showHistory ? 'bg-slate-900 text-white shadow-sm' : 'bg-slate-50 text-slate-400'}`}>היסטוריית טיפולים</button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-10">
              {appointmentsNeedsVerification ? (
                <div className="space-y-10 text-center">
                  <div className="space-y-2">
                    <p className="text-[10px] tracking-[0.2em] text-[#c9a961] uppercase font-bold">Security Check</p>
                    <p className="text-sm text-slate-500">נשלח קוד למספר {appointmentsPhone}</p>
                  </div>
                  <OTPInput value={appointmentsVerificationCode} onChange={setAppointmentsVerificationCode} error={appointmentsVerificationError} />
                  <div className="flex flex-col items-center gap-2">
                    {otpResendFeedback && (
                      <p className="text-[10px] font-medium tracking-wider text-[#c9a961] animate-in fade-in">{otpResendFeedback}</p>
                    )}
                    <button
                      type="button"
                      onClick={handleResendAppointmentsOtp}
                      disabled={resendingOtp || otpResendCooldown > 0}
                      className="text-xs text-slate-500 hover:text-slate-800 underline underline-offset-4 tracking-wider transition-colors py-1 disabled:opacity-40 disabled:no-underline disabled:hover:text-slate-500"
                    >
                      {resendingOtp
                        ? 'שולחת קוד...'
                        : otpResendCooldown > 0
                          ? `שלחי שוב בעוד ${otpResendCooldown} שניות`
                          : 'לא קיבלת קוד? שלחי שוב'}
                    </button>
                  </div>
                  <button onClick={handleAppointmentsVerification} className="w-full py-5 bg-slate-900 text-white rounded-full font-bold shadow-xl text-[10px] tracking-widest uppercase active:scale-95 transition-all">אמת וצפה בתורים</button>
                </div>
              ) : !appointmentsVerified ? (
                <div className="space-y-8 text-center">
                  <p className="text-slate-400 text-sm">הזיני מספר טלפון כדי לצפות בתורים שלך</p>
                  {appointmentsError && (
                    <p className="text-red-500 text-[11px] font-bold uppercase tracking-wider animate-in fade-in bg-red-50/50 border border-red-100 rounded-xl py-2 px-4 max-w-xs mx-auto">
                      {appointmentsError}
                    </p>
                  )}
                  <input type="tel" value={appointmentsPhone} onChange={(e) => { setAppointmentsPhone(e.target.value); if(appointmentsError) setAppointmentsError(''); }} placeholder="050-0000000" className="w-full bg-white border border-slate-100 rounded-[2rem] px-8 py-5 outline-none focus:ring-1 focus:ring-[#c9a961] text-center text-xl font-light shadow-sm" dir="ltr" />
                  <button onClick={() => fetchMyAppointments(appointmentsPhone)} disabled={appointmentsLoading} className="w-full py-5 bg-slate-900 text-white rounded-full font-bold shadow-2xl text-xs tracking-widest uppercase active:scale-95">{appointmentsLoading ? 'שולח קוד...' : 'חפש תורים'}</button>
                </div>
              ) : (
                <div className="space-y-6">
                  {!showHistory ? (
                    splitAppointments.future.length === 0 ? (
                      <div className="text-center py-10 flex flex-col items-center justify-center gap-3 opacity-30">
                        <Calendar size={32} className="text-slate-400" />
                        <p className="font-sans text-sm font-medium not-italic leading-normal">אין לך תורים עתידיים כרגע</p>
                      </div>
                    ) : (
                      splitAppointments.future.map((app) => (
                        <div key={app.id} className="bg-white rounded-[2rem] p-8 border border-slate-50 shadow-sm transition-all hover:shadow-md text-right animate-in fade-in">
                          <div className="flex justify-between items-center mb-2">
                            <h4 className="font-semibold not-italic text-slate-800 text-lg leading-tight truncate">{app.service_title}</h4>
                            <span className={`text-[10px] font-bold leading-tight px-2.5 py-1 rounded-lg border ${
                              app.status === 'pending' 
                                ? 'bg-amber-50 text-amber-700 border-amber-200/50 animate-pulse' 
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200/50'
                            }`}>
                              {app.status === 'pending' ? 'ממתין לאישור של אדר' : 'מאושר - נתראה! ❤️'}
                            </span>
                          </div>
                          <p className="text-slate-400 text-xs mb-6">{formatDateString(app.date)} בשעה {app.start_time}</p>
                          <button onClick={() => handleCancelAppointment(app.id!)} className="text-red-400 font-bold text-[9px] uppercase tracking-[0.2em] hover:text-red-600 transition-colors underline underline-offset-8">ביטול תור</button>
                        </div>
                      ))
                    )
                  ) : (
                    splitAppointments.past.length === 0 ? (
                      <div className="text-center py-10 flex flex-col items-center justify-center gap-3 opacity-30">
                        <History size={32} className="text-slate-400" />
                        <p className="font-sans text-sm font-medium not-italic leading-normal">אין עדיין טיפולים קודמים מתועדים במערכת</p>
                      </div>
                    ) : (
                      splitAppointments.past.map((app) => (
                        <div key={app.id} className="bg-slate-50/50 rounded-[2rem] p-8 border border-slate-100 text-right animate-in fade-in opacity-85">
                          <div className="flex justify-between items-center mb-2">
                            <h4 className="font-semibold not-italic text-slate-700 text-base leading-tight truncate">{app.service_title}</h4>
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 bg-slate-100 border border-slate-200/60 px-3 py-1 rounded-xl">בוצע</span>
                          </div>
                          <p className="text-slate-400 text-xs">{formatDateString(app.date)} • בשעה {app.start_time}</p>
                        </div>
                      ))
                    )
                  )}
                  
                  <button onClick={() => { clearAllSessions(); void fetch('/api/session', { method: 'DELETE' }); setAppointmentsVerified(false); }} className="w-full text-[9px] text-slate-300 tracking-[0.3em] uppercase mt-10 font-bold hover:text-slate-500 transition-colors flex items-center justify-center gap-2"><RotateCcw size={10} /> Log out / Change Number</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <footer className="w-full py-12 text-center text-[10px] font-bold tracking-[0.1em] text-slate-400 flex items-center justify-center gap-3 md:gap-4 relative z-30 font-sans select-none">
        <button onClick={() => setShowAccessibilityModal(true)} className="hover:text-[#c9a961] active:text-[#c9a961] transition-colors cursor-pointer text-slate-400/80">הצהרת נגישות</button>
        <span className="text-slate-200/50">•</span>
        <span className="text-[9px] tracking-[0.4em] uppercase text-slate-300 font-light">© 2026 Adar Cosmetics</span>
        <span className="text-slate-200/50">•</span>
        <button onClick={() => setShowPrivacyModal(true)} className="hover:text-[#c9a961] active:text-[#c9a961] transition-colors cursor-pointer text-slate-400/80">מדיניות פרטיות</button>
      </footer>
    </div>
  );
}