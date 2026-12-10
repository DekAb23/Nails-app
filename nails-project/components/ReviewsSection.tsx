'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, MessageSquareHeart, PenLine, Quote, Star } from 'lucide-react';
import OTPInput from '@/components/OTPInput';
import { BTN_PRIMARY, BTN_SECONDARY, CARD, FIELD, FIELD_LABEL, Sheet, Spinner } from '@/components/customer/ui';
import {
  formatPhone, loadProfile, normalizeIsraeliMobile, otpErrorMessage, otpSendFailedMessage, requestOtp, verifyOtp,
} from '@/lib/customerApi';
import { clearAllSessions, createVerifiedSession, getAllVerifiedPhones } from '@/lib/session';

const MAX_COMMENT = 600;
const RATING_LABELS = ['', 'לא מרוצה', 'יכול להיות טוב יותר', 'טוב', 'טוב מאוד', 'מושלם!'];

type PublicReview = { id: number; name: string; rating: number; comment: string; created_at: string };
type Summary = { count: number; average: number; distribution: number[] };
type Me = { eligible: boolean; review: { rating: number; comment: string } | null } | null;
type SheetStep = 'loading' | 'phone' | 'code' | 'form' | 'not-eligible' | 'done';

function Stars({ value, size = 14, className = '' }: { value: number; size?: number; className?: string }) {
  return (
    <div className={`flex items-center gap-0.5 ${className}`} role="img" aria-label={`${value} מתוך 5 כוכבים`}>
      {[1, 2, 3, 4, 5].map(i => {
        const fill = Math.max(0, Math.min(1, value - (i - 1)));
        return (
          <span key={i} className="relative inline-block" style={{ width: size, height: size }}>
            <Star size={size} className="absolute inset-0 text-stone-200" fill="currentColor" strokeWidth={0} />
            {fill > 0 && (
              // Partial stars fill from the right (RTL).
              <span className="absolute inset-y-0 right-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star size={size} className="absolute right-0 top-0 text-champagne" fill="currentColor" strokeWidth={0} />
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

function timeAgo(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  const unit = (n: number, one: string, two: string, many: string) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`);
  if (days < 1) return 'היום';
  if (days < 2) return 'אתמול';
  if (days < 7) return `לפני ${days} ימים`;
  if (days < 30) return `לפני ${unit(Math.floor(days / 7), 'שבוע', 'שבועיים', 'שבועות')}`;
  if (days < 365) return `לפני ${unit(Math.floor(days / 30), 'חודש', 'חודשיים', 'חודשים')}`;
  return `לפני ${unit(Math.floor(days / 365), 'שנה', 'שנתיים', 'שנים')}`;
}

function ReviewCard({ review }: { review: PublicReview }) {
  const [expanded, setExpanded] = useState(false);
  const long = review.comment.length > 150;
  return (
    <article className={`${CARD} flex w-[82%] shrink-0 snap-start flex-col gap-3 p-5 text-right sm:w-[48%]`}>
      <div className="flex items-center justify-between">
        <Stars value={review.rating} size={15} />
        <Quote size={20} className="rotate-180 text-champagne/35" aria-hidden="true" />
      </div>
      <p className={`whitespace-pre-line text-[15px] leading-relaxed text-stone-700 ${expanded ? '' : 'line-clamp-4'}`}>{review.comment}</p>
      {long && (
        <button type="button" onClick={() => setExpanded(v => !v)} className="-my-1 self-start py-1 text-[13px] font-semibold text-champagne-ink">
          {expanded ? 'הצגת פחות' : 'להמשך קריאה'}
        </button>
      )}
      <div className="mt-auto flex items-center gap-2.5 border-t border-stone-900/[0.06] pt-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-champagne-light to-champagne text-[14px] font-bold text-white" aria-hidden="true">
          {review.name.charAt(0)}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold text-stone-900">{review.name}</p>
          <p className="flex items-center gap-1 text-[12px] text-stone-500">
            <Check size={12} className="text-emerald-600" aria-hidden="true" /> לקוחה מאומתת · {timeAgo(review.created_at)}
          </p>
        </div>
      </div>
    </article>
  );
}

export default function ReviewsSection({ onSummary }: { onSummary?: (s: { count: number; average: number }) => void }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [loadError, setLoadError] = useState(false);

  const [open, setOpen] = useState(false);
  const [sheetStep, setSheetStep] = useState<SheetStep>('loading');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [isUpdate, setIsUpdate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (): Promise<Me> => {
    try {
      const res = await fetch('/api/reviews', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      setSummary(json.summary);
      setReviews(json.reviews || []);
      setLoadError(false);
      onSummary?.({ count: json.summary.count, average: json.summary.average });
      return json.me ?? null;
    } catch {
      setLoadError(true);
      return null;
    }
  }, [onSummary]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyMe = (me: Me) => {
    if (!me) return setSheetStep('phone');
    if (!me.eligible) return setSheetStep('not-eligible');
    setIsUpdate(!!me.review);
    setRating(me.review?.rating ?? 0);
    setComment(me.review?.comment ?? '');
    setSheetStep('form');
  };

  const openSheet = async () => {
    setOpen(true);
    setError('');
    setCode('');
    setSheetStep('loading');
    const remembered = getAllVerifiedPhones()[0] || loadProfile()?.phone;
    if (remembered) setPhone(formatPhone(remembered));
    applyMe(await load());
  };

  const sendCode = async () => {
    const digits = normalizeIsraeliMobile(phone);
    if (!digits) {
      setError('נא להזין מספר נייד תקין (10 ספרות, מתחיל ב-05)');
      return;
    }
    setBusy(true);
    setError('');
    const sent = await requestOtp(digits, 'review');
    setBusy(false);
    if (sent.notEligible) setSheetStep('not-eligible');
    else if (sent.ok) {
      setCode('');
      setSheetStep('code');
    } else setError(otpSendFailedMessage(sent.status));
  };

  const verifyCode = async (value = code) => {
    const digits = normalizeIsraeliMobile(phone);
    if (!digits || value.length !== 4 || busy) return;
    setBusy(true);
    setError('');
    const result = await verifyOtp(digits, value);
    if (!result.verified) {
      setBusy(false);
      setCode('');
      setError(otpErrorMessage(result.error));
      return;
    }
    createVerifiedSession(digits);
    applyMe(await load());
    setBusy(false);
  };

  const submit = async () => {
    if (!rating) return setError('נא לבחור דירוג בכוכבים');
    if (comment.trim().length < 2) return setError('נשמח לשמוע כמה מילים על החוויה');
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, comment: comment.trim() }),
      });
      if (res.status === 401) {
        clearAllSessions();
        setSheetStep('phone');
        setError('תוקף האימות פג. נא לאמת את המספר שוב.');
      } else if (res.status === 403) {
        setSheetStep('not-eligible');
      } else if (!res.ok) {
        setError(res.status === 429 ? 'יותר מדי ניסיונות. אפשר לנסות שוב מאוחר יותר.' : 'השליחה לא הצליחה, נסי שוב.');
      } else {
        setSheetStep('done');
        void load();
      }
    } catch {
      setError('אין חיבור לאינטרנט. נסי שוב.');
    } finally {
      setBusy(false);
    }
  };

  const maxBucket = useMemo(() => Math.max(1, ...(summary?.distribution ?? [0])), [summary]);
  const shownRating = hoverRating || rating;
  const hasReviews = !!summary && summary.count > 0;

  if (loadError && !summary) return null;

  return (
    <section id="reviews" className="mt-10 scroll-mt-20" aria-labelledby="reviews-title">
      <div className="mb-3 flex items-end justify-between">
        <h2 id="reviews-title" className="text-[22px] font-bold text-stone-900">מה הלקוחות אומרות</h2>
        {hasReviews && <span className="text-[13px] text-stone-400">{summary!.count} ביקורות</span>}
      </div>

      {hasReviews ? (
        <>
          <div className={`${CARD} flex items-center gap-5 p-5`}>
            <div className="flex min-w-[88px] shrink-0 flex-col items-center">
              <span className="text-[40px] font-bold leading-none tabular-nums text-stone-900">{summary!.average.toFixed(1)}</span>
              <Stars value={summary!.average} size={15} className="mt-2" />
              <span className="mt-1.5 text-[12px] text-stone-500">מתוך 5</span>
            </div>
            <div className="flex-1 space-y-1.5 border-r border-stone-900/[0.06] pr-5" aria-label="התפלגות הדירוגים">
              {[5, 4, 3, 2, 1].map(n => (
                <div key={n} className="flex items-center gap-2 text-[12px] text-stone-500">
                  <span className="w-2 text-center tabular-nums">{n}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-900/[0.06]">
                    <div className="h-full rounded-full bg-champagne" style={{ width: `${(summary!.distribution[n - 1] / maxBucket) * 100}%` }} />
                  </div>
                  <span className="sr-only">{summary!.distribution[n - 1]} ביקורות</span>
                </div>
              ))}
            </div>
          </div>

          <div className="no-scrollbar -mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-3 pt-1">
            {reviews.map(r => <ReviewCard key={r.id} review={r} />)}
          </div>
        </>
      ) : summary ? (
        <div className="rounded-[1.375rem] border border-dashed border-champagne/50 bg-white/60 p-6 text-center">
          <MessageSquareHeart size={28} className="mx-auto text-champagne" aria-hidden="true" />
          <p className="mt-2 text-[15px] text-stone-600">עוד אין ביקורות. היי הראשונה לשתף!</p>
        </div>
      ) : (
        <div className="skeleton h-32 rounded-[1.375rem]" />
      )}

      <button type="button" onClick={openSheet} className={`${BTN_SECONDARY} mt-3`}>
        <PenLine size={17} className="text-champagne-deep" aria-hidden="true" /> כתיבת ביקורת
      </button>

      <Sheet
        open={open}
        onClose={() => !busy && setOpen(false)}
        title={sheetStep === 'form' && isUpdate ? 'עדכון הביקורת שלך' : 'ביקורת על החוויה'}
        subtitle={sheetStep === 'phone' ? 'כדי שכל הביקורות יהיו אמיתיות, נאמת את מספר הטלפון שאיתו קבעת תור.' : undefined}
      >
        {sheetStep === 'loading' && (
          <div className="flex h-40 items-center justify-center text-stone-400"><Spinner size={26} /></div>
        )}

        {sheetStep === 'phone' && (
          <form onSubmit={(e) => { e.preventDefault(); void sendCode(); }} className="anim-fade-up space-y-4">
            <div>
              <label htmlFor="review-phone" className={FIELD_LABEL}>מספר טלפון נייד</label>
              <input
                id="review-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                dir="ltr"
                value={phone}
                onChange={(e) => { setPhone(e.target.value); setError(''); }}
                placeholder="050-000-0000"
                aria-invalid={!!error}
                className={`${FIELD} text-right ${error ? '!border-red-300' : ''}`}
              />
              {error && <p role="alert" className="mt-1.5 text-[14px] text-red-600">{error}</p>}
            </div>
            <button type="submit" disabled={busy} className={BTN_PRIMARY}>
              {busy ? <><Spinner /> שולחת קוד...</> : 'שליחת קוד אימות'}
            </button>
          </form>
        )}

        {sheetStep === 'code' && (
          <div className="anim-fade-up space-y-2 text-center">
            <p className="text-[15px] text-stone-600">
              שלחנו קוד ל-<span dir="ltr" className="font-semibold text-stone-900">{phone}</span>
            </p>
            <div className="pt-3">
              <OTPInput value={code} onChange={(v) => { setCode(v); setError(''); }} onComplete={(v) => void verifyCode(v)} error={error} disabled={busy} />
            </div>
            <button type="button" onClick={() => void verifyCode()} disabled={busy || code.length !== 4} className={BTN_PRIMARY}>
              {busy ? <><Spinner /> מאמתת...</> : 'אימות'}
            </button>
            <button type="button" onClick={() => { setSheetStep('phone'); setError(''); }} className="h-11 px-2 text-[14px] font-semibold text-stone-600">
              שינוי מספר / שליחה חוזרת
            </button>
          </div>
        )}

        {sheetStep === 'not-eligible' && (
          <div className="anim-fade-up py-4 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-sand">
              <Star size={26} className="text-champagne" aria-hidden="true" />
            </div>
            <p className="mt-4 text-[17px] font-bold text-stone-900">עוד לא הספקנו להיפגש 🙂</p>
            <p className="mt-1 text-[15px] leading-relaxed text-stone-500">אפשר לכתוב ביקורת אחרי טיפול שהתקיים. מחכה לראות אותך!</p>
            <button type="button" onClick={() => setOpen(false)} className={`${BTN_PRIMARY} mt-5`}>הבנתי</button>
          </div>
        )}

        {sheetStep === 'form' && (
          <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="anim-fade-up space-y-5">
            <fieldset className="text-center">
              <legend className="mb-3 w-full text-[14px] font-medium text-stone-600">איך היה הטיפול?</legend>
              <div className="flex justify-center gap-1" onMouseLeave={() => setHoverRating(0)} role="radiogroup" aria-label="דירוג">
                {[1, 2, 3, 4, 5].map(i => (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    aria-checked={rating === i}
                    aria-label={`${i} כוכבים · ${RATING_LABELS[i]}`}
                    onClick={() => { setRating(i); setError(''); }}
                    onMouseEnter={() => setHoverRating(i)}
                    className="flex h-12 w-12 items-center justify-center rounded-full transition-transform active:scale-90"
                  >
                    <Star
                      size={36}
                      strokeWidth={1.3}
                      className={`transition-colors ${i <= shownRating ? 'text-champagne' : 'text-stone-300'}`}
                      fill={i <= shownRating ? 'currentColor' : 'none'}
                    />
                  </button>
                ))}
              </div>
              <p className="mt-1 h-6 text-[15px] font-semibold text-champagne-ink" aria-live="polite">{RATING_LABELS[shownRating]}</p>
            </fieldset>
            <div>
              <label htmlFor="review-comment" className={FIELD_LABEL}>ספרי לנו עוד</label>
              <textarea
                id="review-comment"
                value={comment}
                onChange={(e) => { setComment(e.target.value.slice(0, MAX_COMMENT)); setError(''); }}
                rows={4}
                placeholder="השירות, התוצאה, האווירה..."
                className={`${FIELD} h-auto resize-none py-3 leading-relaxed`}
              />
              <p className="mt-1 text-left text-[12px] tabular-nums text-stone-400">{comment.length}/{MAX_COMMENT}</p>
            </div>
            {error && <p role="alert" className="text-center text-[14px] text-red-600">{error}</p>}
            <button type="submit" disabled={busy} className={BTN_PRIMARY}>
              {busy ? <><Spinner /> שולחת...</> : isUpdate ? 'עדכון הביקורת' : 'פרסום הביקורת'}
            </button>
            <p className="text-center text-[13px] text-stone-500">יוצגו רק השם הפרטי והאות הראשונה של שם המשפחה.</p>
          </form>
        )}

        {sheetStep === 'done' && (
          <div className="py-4 text-center">
            <div className="anim-pop-in mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-champagne-light to-champagne-deep text-white shadow-lg">
              <Check size={30} strokeWidth={2.6} aria-hidden="true" />
            </div>
            <p className="mt-4 text-[19px] font-bold text-stone-900">תודה רבה! ❤️</p>
            <p className="mt-1 text-[15px] text-stone-500">הביקורת שלך פורסמה.</p>
            <button type="button" onClick={() => setOpen(false)} className={`${BTN_PRIMARY} mt-5`}>סגירה</button>
          </div>
        )}
      </Sheet>
    </section>
  );
}
