'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertCircle, CalendarDays, CalendarX2, Check, Clock, Star } from 'lucide-react';
import type { Booking } from '@/lib/supabase';
import { BTN_PRIMARY, BTN_SECONDARY, BUSINESS, CARD, Spinner, formatLongDate } from '@/components/customer/ui';

type CancelBooking = Pick<Booking, 'service_title' | 'date' | 'start_time' | 'end_time' | 'customer_name' | 'status'>;

function Row({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: React.ReactNode }) {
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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-ivory px-4 text-right" style={{ paddingTop: 'max(2rem, env(safe-area-inset-top))', paddingBottom: 'max(2rem, env(safe-area-inset-bottom))' }}>
      <div className="mx-auto w-full max-w-md flex-1">
        <Link href="/" className="mb-8 block text-center font-[family-name:var(--font-playfair)] text-[26px] italic text-stone-900">
          Adar Cosmetics
        </Link>
        <main className="anim-fade-up">{children}</main>
      </div>
    </div>
  );
}

export default function CancelBookingPage() {
  const params = useParams();
  const token = params.token as string;

  const [booking, setBooking] = useState<CancelBooking | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);

  useEffect(() => {
    (async () => {
      if (!token) {
        setError('הקישור לביטול אינו תקין');
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/cancel/${encodeURIComponent(token)}`, { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        const data: CancelBooking | null = res.ok ? json.booking : null;
        if (!data) setError('לא מצאנו תור שמתאים לקישור הזה. ייתכן שהוא כבר בוטל או שהקישור פג.');
        else {
          setBooking(data);
          if (data.status === 'cancelled') setCancelled(true);
        }
      } catch {
        setError('אין חיבור לאינטרנט. נסי לרענן את הדף.');
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const handleCancel = async () => {
    if (!booking || !token) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/cancel/${encodeURIComponent(token)}`, { method: 'POST' });
      if (!res.ok) setError('הביטול לא הצליח. נסי שוב, או צרי קשר עם אדר.');
      else setCancelled(true);
    } catch {
      setError('אין חיבור לאינטרנט. נסי שוב.');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <Shell>
        <div className="flex flex-col items-center py-16 text-stone-400" aria-busy="true">
          <Spinner size={28} />
          <p className="mt-3 text-[15px]">טוענת את פרטי התור...</p>
        </div>
      </Shell>
    );
  }

  if (!booking) {
    return (
      <Shell>
        <div className={`${CARD} p-6 text-center`}>
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
            <AlertCircle size={26} aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-[20px] font-bold text-stone-900">הקישור לא נמצא</h1>
          <p className="mt-1.5 text-[15px] leading-relaxed text-stone-500">{error}</p>
          <div className="mt-5 space-y-2">
            <Link href="/" className={BTN_PRIMARY}>לעמוד הראשי</Link>
            <a href={BUSINESS.whatsapp} target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}>שליחת הודעה לאדר</a>
          </div>
        </div>
      </Shell>
    );
  }

  const details = (
    <div className={`${CARD} mt-6 divide-y divide-stone-900/[0.06] px-4`}>
      <Row icon={Star} label="טיפול" value={booking.service_title} />
      <Row icon={CalendarDays} label="מועד" value={formatLongDate(booking.date)} />
      <Row icon={Clock} label="שעה" value={<span dir="ltr" className="tabular-nums">{booking.start_time.slice(0, 5)}–{booking.end_time.slice(0, 5)}</span>} />
    </div>
  );

  if (cancelled) {
    return (
      <Shell>
        <div className="text-center">
          <div className="anim-pop-in mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-stone-900 text-white">
            <Check size={30} strokeWidth={2.6} aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-[24px] font-bold text-stone-900">התור בוטל</h1>
          <p className="mt-1.5 text-[15px] text-stone-500">אדר קיבלה עדכון. נשמח לראות אותך בפעם אחרת.</p>
        </div>
        {details}
        <Link href="/" className={`${BTN_PRIMARY} mt-6`}>קביעת תור חדש</Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[1.25rem] bg-red-50 text-red-600">
          <CalendarX2 size={28} aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-[24px] font-bold text-stone-900">ביטול התור</h1>
        <p className="mt-1.5 text-[15px] text-stone-500">היי {booking.customer_name.split(' ')[0]}, לבטל את התור הזה?</p>
      </div>
      {details}
      {error && <p role="alert" className="mt-4 rounded-2xl bg-red-50 p-3 text-center text-[14px] text-red-700">{error}</p>}
      <div className="mt-6 space-y-2">
        <button
          type="button"
          onClick={handleCancel}
          disabled={cancelling}
          className={`${BTN_PRIMARY} !bg-red-600 !shadow-[0_10px_24px_-12px_rgba(220,38,38,0.7)]`}
        >
          {cancelling ? <><Spinner /> מבטלת...</> : 'כן, לבטל את התור'}
        </button>
        <Link href="/" className={BTN_SECONDARY}>השאירי את התור</Link>
      </div>
    </Shell>
  );
}
