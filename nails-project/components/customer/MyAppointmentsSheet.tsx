'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck2, CalendarPlus, CalendarX2, Clock, LogOut, Phone } from 'lucide-react';
import OTPInput from '@/components/OTPInput';
import {
  BTN_PRIMARY, CARD, FIELD, FIELD_LABEL, Sheet, Spinner, addToCalendar, formatMonthShort, formatWeekdayShort, parseLocalDate, useUI,
} from '@/components/customer/ui';
import {
  formatPhone, loadProfile, normalizeIsraeliMobile, otpErrorMessage, otpSendFailedMessage, requestOtp, verifyOtp,
} from '@/lib/customerApi';
import { clearAllSessions, createVerifiedSession, getAllVerifiedPhones } from '@/lib/session';

type Appointment = {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  service_title: string;
  status?: string;
};

type Stage = 'phone' | 'code' | 'loading' | 'list';

const isPast = (a: Appointment) => new Date(`${a.date}T${a.start_time}`) <= new Date();

function AppointmentCard({ app, past, onCancel, cancelling }: { app: Appointment; past?: boolean; onCancel?: () => void; cancelling?: boolean }) {
  const date = parseLocalDate(app.date);
  const pending = app.status === 'pending';
  return (
    <li className={`${CARD} overflow-hidden ${past ? 'opacity-80' : ''}`}>
      <div className="flex gap-3.5 p-4">
        <div className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-2xl py-2 ${past ? 'bg-stone-100 text-stone-500' : 'bg-sand text-stone-900'}`}>
          <span className="text-[12px] font-medium text-stone-500">{formatWeekdayShort(date)}</span>
          <span className="text-[22px] font-bold leading-tight tabular-nums">{date.getDate()}</span>
          <span className="text-[12px] font-medium text-stone-500">{formatMonthShort(date)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="text-[16px] font-bold leading-snug text-stone-900">{app.service_title}</h4>
          <p className="mt-1 flex items-center gap-1.5 text-[14px] text-stone-500">
            <Clock size={14} aria-hidden="true" />
            <span dir="ltr" className="tabular-nums">{app.start_time.slice(0, 5)}–{app.end_time.slice(0, 5)}</span>
          </p>
          <span
            className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${
              past ? 'bg-stone-100 text-stone-600' : pending ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${past ? 'bg-stone-400' : pending ? 'bg-amber-500' : 'bg-emerald-500'}`} />
            {past ? 'בוצע' : pending ? 'ממתין לאישור של אדר' : 'מאושר'}
          </span>
        </div>
      </div>
      {!past && (
        <div className="grid grid-cols-2 border-t border-stone-900/[0.06]">
          <button
            type="button"
            onClick={() => addToCalendar({ title: `${app.service_title} · Adar Cosmetics`, date: app.date, start: app.start_time, end: app.end_time })}
            className="flex h-12 items-center justify-center gap-2 text-[14px] font-semibold text-stone-700 active:bg-stone-50"
          >
            <CalendarPlus size={17} aria-hidden="true" /> הוספה ליומן
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={cancelling}
            className="flex h-12 items-center justify-center gap-2 border-r border-stone-900/[0.06] text-[14px] font-semibold text-red-600 active:bg-red-50 disabled:opacity-50"
          >
            {cancelling ? <Spinner size={16} /> : <CalendarX2 size={17} aria-hidden="true" />} ביטול התור
          </button>
        </div>
      )}
    </li>
  );
}

export default function MyAppointmentsSheet({ open, onClose, onBookNew }: { open: boolean; onClose: () => void; onBookNew: () => void }) {
  const { toast, confirm } = useUI();
  const [stage, setStage] = useState<Stage>('phone');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [tab, setTab] = useState<'upcoming' | 'history'>('upcoming');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  /** Loads bookings with the server session; returns false when the session is missing. */
  const loadList = useCallback(async (expectedPhone: string) => {
    setStage('loading');
    try {
      const res = await fetch('/api/my-bookings', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json.phone === expectedPhone) {
          setAppointments(json.bookings || []);
          setStage('list');
          return true;
        }
      }
    } catch {
      // Falls through to verification.
    }
    clearAllSessions();
    setStage('phone');
    return false;
  }, []);

  useEffect(() => {
    if (!open) return;
    const remembered = getAllVerifiedPhones()[0] || loadProfile()?.phone || '';
    // Reset the sheet each time it opens, starting from the remembered number.
    setPhone(remembered ? formatPhone(remembered) : '');
    setPhoneError('');
    setCode('');
    setCodeError('');
    setTab('upcoming');
    const verified = getAllVerifiedPhones()[0];
    if (verified) void loadList(verified);
    else setStage('phone');
  }, [open, loadList]);

  const sendCode = async () => {
    const digits = normalizeIsraeliMobile(phone);
    if (!digits) {
      setPhoneError('נא להזין מספר נייד תקין (10 ספרות, מתחיל ב-05)');
      return;
    }
    setBusy(true);
    setPhoneError('');
    const sent = await requestOtp(digits, 'appointments');
    setBusy(false);
    if (sent.noBookings) {
      setPhoneError('לא מצאנו תורים פעילים למספר הזה.');
      return;
    }
    if (!sent.ok) {
      setPhoneError(otpSendFailedMessage(sent.status));
      return;
    }
    setCode('');
    setCodeError('');
    setCooldown(30);
    setStage('code');
  };

  const verify = async (value = code) => {
    const digits = normalizeIsraeliMobile(phone);
    if (!digits || value.length !== 4 || busy) return;
    setBusy(true);
    const result = await verifyOtp(digits, value);
    setBusy(false);
    if (!result.verified) {
      setCodeError(otpErrorMessage(result.error));
      setCode('');
      return;
    }
    createVerifiedSession(digits);
    await loadList(digits);
  };

  const resend = async () => {
    const digits = normalizeIsraeliMobile(phone);
    if (!digits || cooldown > 0) return;
    const sent = await requestOtp(digits, 'appointments');
    if (!sent.ok) {
      toast(otpSendFailedMessage(sent.status), 'error');
      return;
    }
    setCode('');
    setCodeError('');
    setCooldown(30);
    toast('שלחנו קוד חדש', 'success');
  };

  const cancelAppointment = async (app: Appointment) => {
    const ok = await confirm({
      title: 'לבטל את התור?',
      message: `${app.service_title} · ${app.date.split('-').reverse().slice(0, 2).join('.')} בשעה ${app.start_time.slice(0, 5)}. אדר תקבל הודעה על הביטול.`,
      confirmLabel: 'כן, לבטל את התור',
      cancelLabel: 'השאירי את התור',
      destructive: true,
    });
    if (!ok) return;
    setCancellingId(app.id);
    try {
      const res = await fetch('/api/my-bookings/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: app.id }),
      });
      if (res.ok) {
        setAppointments(prev => prev.filter(a => a.id !== app.id));
        toast('התור בוטל', 'success');
      } else if (res.status === 401) {
        clearAllSessions();
        setStage('phone');
        toast('תוקף האימות פג. נא לאמת את המספר שוב.', 'error');
      } else {
        const json = await res.json().catch(() => ({}));
        toast(json.error === 'PAST_BOOKING' ? 'אי אפשר לבטל תור שהמועד שלו כבר הגיע.' : 'הביטול לא הצליח, נסי שוב.', 'error');
      }
    } catch {
      toast('אין חיבור לאינטרנט. נסי שוב.', 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const logout = () => {
    clearAllSessions();
    void fetch('/api/session', { method: 'DELETE' });
    setAppointments([]);
    setCode('');
    setStage('phone');
  };

  const { upcoming, history } = useMemo(() => {
    const sorted = [...appointments].sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
    return { upcoming: sorted.filter(a => !isPast(a)), history: sorted.filter(isPast).reverse() };
  }, [appointments]);

  const list = tab === 'upcoming' ? upcoming : history;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="התורים שלי"
      subtitle={stage === 'list' ? `מחוברת עם ${formatPhone(normalizeIsraeliMobile(phone) || phone)}` : undefined}
    >
      {stage === 'phone' && (
        <form onSubmit={(e) => { e.preventDefault(); void sendCode(); }} className="anim-fade-up space-y-4 pt-1">
          <div className="flex items-start gap-3 rounded-2xl bg-sand p-4">
            <CalendarCheck2 size={22} className="mt-0.5 shrink-0 text-champagne-deep" aria-hidden="true" />
            <p className="text-[15px] leading-relaxed text-stone-700">
              נשלח קוד אימות ב-SMS למספר שאיתו קבעת את התור, כדי לשמור על הפרטיות שלך.
            </p>
          </div>
          <div>
            <label htmlFor="appointments-phone" className={FIELD_LABEL}>מספר טלפון נייד</label>
            <input
              id="appointments-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              dir="ltr"
              value={phone}
              onChange={(e) => { setPhone(e.target.value); setPhoneError(''); }}
              placeholder="050-000-0000"
              aria-invalid={!!phoneError}
              aria-describedby={phoneError ? 'appointments-phone-error' : undefined}
              className={`${FIELD} text-right ${phoneError ? '!border-red-300' : ''}`}
            />
            {phoneError && <p id="appointments-phone-error" role="alert" className="mt-1.5 text-[14px] text-red-600">{phoneError}</p>}
          </div>
          <button type="submit" disabled={busy} className={BTN_PRIMARY}>
            {busy ? <><Spinner /> שולחת קוד...</> : 'שליחת קוד אימות'}
          </button>
        </form>
      )}

      {stage === 'code' && (
        <div className="anim-fade-up space-y-2 pt-2 text-center">
          <p className="text-[15px] text-stone-600">
            שלחנו קוד ל-<span dir="ltr" className="font-semibold text-stone-900">{formatPhone(normalizeIsraeliMobile(phone) || phone)}</span>
          </p>
          <div className="pt-3">
            <OTPInput value={code} onChange={(v) => { setCode(v); setCodeError(''); }} onComplete={(v) => void verify(v)} error={codeError} disabled={busy} />
          </div>
          <button type="button" onClick={() => void verify()} disabled={busy || code.length !== 4} className={BTN_PRIMARY}>
            {busy ? <><Spinner /> מאמתת...</> : 'הצגת התורים'}
          </button>
          <div className="flex items-center justify-center gap-4 pt-2 text-[14px]">
            <button type="button" onClick={resend} disabled={cooldown > 0} className="h-11 px-2 font-semibold text-champagne-ink disabled:font-normal disabled:text-stone-400">
              {cooldown > 0 ? `שליחה חוזרת בעוד ${cooldown} שנ׳` : 'שליחת קוד חדש'}
            </button>
            <span className="h-4 w-px bg-stone-300" aria-hidden="true" />
            <button type="button" onClick={() => setStage('phone')} className="h-11 px-2 font-semibold text-stone-600">שינוי מספר</button>
          </div>
        </div>
      )}

      {stage === 'loading' && (
        <div className="space-y-3 pt-1" aria-busy="true" aria-label="טוען את התורים">
          <div className="skeleton h-11 rounded-2xl" />
          {[0, 1].map(i => <div key={i} className="skeleton h-[9.5rem] rounded-[1.375rem]" />)}
        </div>
      )}

      {stage === 'list' && (
        <div className="anim-fade-up">
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-stone-900/[0.05] p-1" role="tablist" aria-label="סוג תורים">
            {([['upcoming', 'תורים קרובים', upcoming.length], ['history', 'היסטוריה', history.length]] as const).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`h-10 rounded-xl text-[14px] font-semibold transition-all ${tab === id ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'}`}
              >
                {label}{count > 0 && <span className="mr-1 tabular-nums text-stone-400">({count})</span>}
              </button>
            ))}
          </div>

          {list.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-sand">
                <CalendarCheck2 size={28} className="text-champagne-deep" aria-hidden="true" />
              </div>
              <p className="mt-4 text-[17px] font-bold text-stone-900">{tab === 'upcoming' ? 'אין תורים קרובים' : 'עדיין אין היסטוריה'}</p>
              <p className="mt-1 text-[15px] text-stone-500">{tab === 'upcoming' ? 'מה דעתך לקבוע תור חדש?' : 'טיפולים שהתקיימו יופיעו כאן'}</p>
              {tab === 'upcoming' && (
                <button type="button" onClick={onBookNew} className={`${BTN_PRIMARY} mt-5 !w-auto px-8`}>קביעת תור חדש</button>
              )}
            </div>
          ) : (
            <ul className="space-y-3">
              {list.map(app => (
                <AppointmentCard
                  key={app.id}
                  app={app}
                  past={tab === 'history'}
                  cancelling={cancellingId === app.id}
                  onCancel={() => void cancelAppointment(app)}
                />
              ))}
            </ul>
          )}

          <div className="mt-6 flex items-center justify-center gap-4 text-[14px]">
            <a href="tel:0508917748" className="flex h-11 items-center gap-1.5 px-2 font-semibold text-stone-600">
              <Phone size={15} aria-hidden="true" /> שאלה על תור?
            </a>
            <span className="h-4 w-px bg-stone-300" aria-hidden="true" />
            <button type="button" onClick={logout} className="flex h-11 items-center gap-1.5 px-2 font-semibold text-stone-600">
              <LogOut size={15} aria-hidden="true" /> החלפת מספר
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
