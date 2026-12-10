'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Star, X, Quote, PenLine, Check, MessageSquareHeart } from 'lucide-react';
import OTPInput from '@/components/OTPInput';
import { createVerifiedSession, getAllVerifiedPhones, clearAllSessions } from '@/lib/session';

const GOLD = '#c9a961';
const MAX_COMMENT = 600;
const RATING_LABELS = ['', 'לא מרוצה', 'יכול להיות טוב יותר', 'טוב', 'טוב מאוד', 'מושלם!'];

type PublicReview = { id: number; name: string; rating: number; comment: string; created_at: string };
type Summary = { count: number; average: number; distribution: number[] };
type Me = { eligible: boolean; review: { rating: number; comment: string } | null } | null;
type SheetStep = 'loading' | 'phone' | 'code' | 'form' | 'not-eligible' | 'done';

function Stars({ value, size = 14, className = '' }: { value: number; size?: number; className?: string }) {
  return (
    <div className={`flex items-center gap-0.5 ${className}`} aria-label={`${value} מתוך 5 כוכבים`}>
      {[1, 2, 3, 4, 5].map(i => {
        const fill = Math.max(0, Math.min(1, value - (i - 1)));
        return (
          <span key={i} className="relative inline-block" style={{ width: size, height: size }}>
            <Star size={size} className="absolute inset-0 text-slate-200" fill="currentColor" strokeWidth={0} />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star size={size} style={{ color: GOLD }} fill="currentColor" strokeWidth={0} />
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
    <article className="snap-start shrink-0 w-[80%] sm:w-[48%] bg-white rounded-[1.75rem] border border-slate-100 shadow-sm p-5 flex flex-col gap-3 text-right">
      <div className="flex items-center justify-between">
        <Stars value={review.rating} size={13} />
        <Quote size={18} className="text-[#c9a961]/30 rotate-180" />
      </div>
      <p className={`text-[13px] leading-relaxed text-slate-600 whitespace-pre-line ${expanded ? '' : 'line-clamp-4'}`}>{review.comment}</p>
      {long && (
        <button onClick={() => setExpanded(v => !v)} className="self-start text-[11px] font-semibold text-[#a88b4a]">
          {expanded ? 'הצג פחות' : 'קראי עוד'}
        </button>
      )}
      <div className="mt-auto pt-3 border-t border-slate-50 flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#e8d9b5] to-[#c9a961] text-white text-xs font-semibold flex items-center justify-center shrink-0">
          {review.name.charAt(0)}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-800 truncate">{review.name}</p>
          <p className="text-[10px] text-slate-400 flex items-center gap-1"><Check size={10} className="text-emerald-500" /> לקוחה מאומתת · {timeAgo(review.created_at)}</p>
        </div>
      </div>
    </article>
  );
}

export default function ReviewsSection() {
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
      return json.me ?? null;
    } catch {
      setLoadError(true);
      return null;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const applyMe = (me: Me) => {
    if (!me) {
      setSheetStep('phone');
      return;
    }
    if (!me.eligible) {
      setSheetStep('not-eligible');
      return;
    }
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
    const verified = getAllVerifiedPhones();
    if (verified.length) setPhone(verified[0]);
    applyMe(await load());
  };

  const sendCode = async () => {
    const digits = phone.replace(/\D/g, '');
    if (!/^05\d{8}$/.test(digits)) {
      setError('נא להזין מספר נייד תקין (10 ספרות, מתחיל ב-05)');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: digits, purpose: 'review' }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.reason === 'NOT_ELIGIBLE') {
        setSheetStep('not-eligible');
      } else if (res.ok && json.success) {
        setCode('');
        setSheetStep('code');
      } else {
        setError(res.status === 429 ? 'נשלחו יותר מדי קודים. נסי שוב בעוד כמה דקות.' : 'שגיאה בשליחת הקוד. נסי שוב.');
      }
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    if (code.length !== 4) return;
    setBusy(true);
    setError('');
    try {
      const digits = phone.replace(/\D/g, '');
      const res = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: digits, code }),
      });
      const json = await res.json().catch(() => ({}));
      if (!json.verified) {
        setError(json.error === 'EXPIRED' ? 'הקוד פג תוקף. בקשי קוד חדש' : json.error === 'TOO_MANY_ATTEMPTS' ? 'יותר מדי ניסיונות. בקשי קוד חדש' : 'קוד שגוי');
        return;
      }
      createVerifiedSession(digits);
      applyMe(await load());
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!rating) {
      setError('בחרי דירוג בכוכבים');
      return;
    }
    if (comment.trim().length < 2) {
      setError('כתבי כמה מילים על החוויה שלך');
      return;
    }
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
        setError('פג תוקף האימות, אמתי את המספר שוב');
        return;
      }
      if (res.status === 403) {
        setSheetStep('not-eligible');
        return;
      }
      if (!res.ok) {
        setError(res.status === 429 ? 'יותר מדי ניסיונות. נסי שוב מאוחר יותר.' : 'שגיאה בשליחת הביקורת. נסי שוב.');
        return;
      }
      setSheetStep('done');
      void load();
    } finally {
      setBusy(false);
    }
  };

  const maxBucket = useMemo(() => Math.max(1, ...(summary?.distribution ?? [0])), [summary]);
  const shownRating = hoverRating || rating;
  const hasReviews = !!summary && summary.count > 0;

  if (loadError && !summary) return null;

  return (
    <section className="mt-10 animate-in fade-in duration-700" aria-labelledby="reviews-title">
      <div className="text-center mb-4">
        <p className="text-[#c9a961] text-[9px] tracking-[0.4em] uppercase font-bold">Reviews</p>
        <h2 id="reviews-title" className="text-2xl font-serif italic text-slate-900 mt-1">מה הלקוחות אומרות</h2>
      </div>

      {hasReviews ? (
        <>
          <div className="bg-white rounded-[1.75rem] border border-slate-100 shadow-sm p-5 flex items-center gap-5">
            <div className="flex flex-col items-center shrink-0 min-w-[84px]">
              <span className="text-4xl font-light text-slate-900 leading-none">{summary!.average.toFixed(1)}</span>
              <Stars value={summary!.average} size={14} className="mt-2" />
              <span className="text-[10px] text-slate-400 mt-1.5">{summary!.count} ביקורות</span>
            </div>
            <div className="flex-1 space-y-1.5 border-r border-slate-100 pr-5">
              {[5, 4, 3, 2, 1].map(n => (
                <div key={n} className="flex items-center gap-2 text-[10px] text-slate-400">
                  <span className="w-2 text-center">{n}</span>
                  <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden" dir="rtl">
                    <div className="h-full rounded-full bg-[#c9a961]" style={{ width: `${(summary!.distribution[n - 1] / maxBucket) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 -mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {reviews.map(r => <ReviewCard key={r.id} review={r} />)}
          </div>
        </>
      ) : summary ? (
        <div className="bg-white rounded-[1.75rem] border border-dashed border-[#c9a961]/40 p-6 text-center">
          <MessageSquareHeart size={26} className="mx-auto text-[#c9a961]" />
          <p className="text-sm text-slate-600 mt-2">עוד אין ביקורות — היי הראשונה לשתף!</p>
        </div>
      ) : (
        <div className="h-28 rounded-[1.75rem] bg-white/60 border border-slate-100 animate-pulse" />
      )}

      <div className="flex justify-center mt-4">
        <button onClick={openSheet} className="flex items-center gap-2 px-7 py-3 rounded-full border border-[#c9a961]/50 text-slate-800 text-xs font-semibold tracking-wider bg-white shadow-sm active:scale-95 transition-all">
          <PenLine size={14} className="text-[#c9a961]" /> כתבי ביקורת
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-[300] bg-slate-950/40 backdrop-blur-sm flex items-end sm:items-center justify-center animate-in fade-in" onClick={() => !busy && setOpen(false)}>
          <div className="bg-[#FCFBFA] w-full sm:max-w-md rounded-t-[2.25rem] sm:rounded-[2.25rem] shadow-2xl max-h-[92dvh] overflow-y-auto animate-in slide-in-from-bottom-10 duration-300" onClick={e => e.stopPropagation()} dir="rtl">
            <div className="sticky top-0 bg-[#FCFBFA] px-6 pt-3 pb-4 flex flex-col items-center">
              <div className="w-10 h-1 rounded-full bg-slate-200 mb-4 sm:hidden" />
              <div className="w-full flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-900">{isUpdate && sheetStep === 'form' ? 'עדכון הביקורת שלך' : 'ביקורת על החוויה'}</h3>
                <button onClick={() => setOpen(false)} className="bg-slate-100 p-2 rounded-full text-slate-400" aria-label="סגירה"><X size={18} /></button>
              </div>
            </div>

            <div className="px-6" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
              {sheetStep === 'loading' && <div className="h-40 flex items-center justify-center text-sm text-slate-400 animate-pulse">טוען...</div>}

              {sheetStep === 'phone' && (
                <div className="space-y-4 text-center">
                  <p className="text-sm text-slate-500 leading-relaxed">כדי לשמור על ביקורות אמיתיות בלבד, נאמת את מספר הטלפון שאיתו קבעת תור.</p>
                  <input type="tel" inputMode="tel" value={phone} onChange={e => { setPhone(e.target.value); setError(''); }} placeholder="050-0000000" dir="ltr"
                    className="w-full bg-white border border-slate-100 rounded-2xl px-6 py-4 outline-none focus:ring-1 focus:ring-[#c9a961] text-center text-lg font-light shadow-sm" />
                  {error && <p className="text-red-500 text-xs">{error}</p>}
                  <button onClick={sendCode} disabled={busy} className="w-full py-4 bg-slate-900 text-white rounded-full font-semibold text-sm active:scale-95 transition-all disabled:opacity-60">
                    {busy ? 'שולחת קוד...' : 'שלחי לי קוד אימות'}
                  </button>
                </div>
              )}

              {sheetStep === 'code' && (
                <div className="space-y-5 text-center">
                  <p className="text-sm text-slate-500">הזיני את הקוד שנשלח ל-<span dir="ltr">{phone}</span></p>
                  <OTPInput value={code} onChange={v => { setCode(v); setError(''); }} error={error} />
                  <button onClick={verifyCode} disabled={busy || code.length !== 4} className="w-full py-4 bg-slate-900 text-white rounded-full font-semibold text-sm active:scale-95 transition-all disabled:opacity-40">
                    {busy ? 'מאמתת...' : 'אימות'}
                  </button>
                  <button onClick={() => { setSheetStep('phone'); setError(''); }} className="text-xs text-slate-400 underline underline-offset-4">שינוי מספר / שליחה מחדש</button>
                </div>
              )}

              {sheetStep === 'not-eligible' && (
                <div className="text-center space-y-3 py-6">
                  <div className="w-14 h-14 rounded-full bg-[#c9a961]/10 flex items-center justify-center mx-auto"><Star size={24} className="text-[#c9a961]" /></div>
                  <p className="text-base font-semibold text-slate-800">עוד לא הספקנו להיפגש 🙂</p>
                  <p className="text-sm text-slate-500 leading-relaxed">אפשר לכתוב ביקורת אחרי טיפול שהתקיים.<br />מחכה לראות אותך!</p>
                  <button onClick={() => setOpen(false)} className="mt-3 px-10 py-3 bg-slate-900 text-white rounded-full text-sm font-semibold">סגירה</button>
                </div>
              )}

              {sheetStep === 'form' && (
                <div className="space-y-5">
                  <div className="text-center">
                    <p className="text-xs text-slate-400 mb-3">איך היה הטיפול?</p>
                    <div className="flex justify-center gap-2" onMouseLeave={() => setHoverRating(0)} role="radiogroup" aria-label="דירוג">
                      {[1, 2, 3, 4, 5].map(i => (
                        <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i} כוכבים`}
                          onClick={() => { setRating(i); setError(''); }} onMouseEnter={() => setHoverRating(i)}
                          className="p-1 transition-transform active:scale-90 hover:scale-110">
                          <Star size={36} strokeWidth={1.2} className={i <= shownRating ? 'text-[#c9a961]' : 'text-slate-300'} fill={i <= shownRating ? 'currentColor' : 'none'} />
                        </button>
                      ))}
                    </div>
                    <p className="h-5 mt-2 text-sm font-semibold text-[#a88b4a]">{RATING_LABELS[shownRating]}</p>
                  </div>
                  <div>
                    <textarea value={comment} onChange={e => { setComment(e.target.value.slice(0, MAX_COMMENT)); setError(''); }} rows={4}
                      placeholder="ספרי על החוויה שלך — השירות, התוצאה, האווירה..."
                      className="w-full bg-white border border-slate-100 rounded-2xl px-4 py-3 outline-none focus:ring-1 focus:ring-[#c9a961] text-sm leading-relaxed resize-none shadow-sm" />
                    <p className="text-[10px] text-slate-300 text-left mt-1">{comment.length}/{MAX_COMMENT}</p>
                  </div>
                  {error && <p className="text-red-500 text-xs text-center">{error}</p>}
                  <button onClick={submit} disabled={busy} className="w-full py-4 bg-slate-900 text-white rounded-full font-semibold text-sm active:scale-95 transition-all disabled:opacity-60">
                    {busy ? 'שולחת...' : isUpdate ? 'עדכון ביקורת' : 'פרסום ביקורת'}
                  </button>
                  <p className="text-[10px] text-slate-400 text-center">יוצג רק השם הפרטי והאות הראשונה של שם המשפחה.</p>
                </div>
              )}

              {sheetStep === 'done' && (
                <div className="text-center space-y-3 py-6">
                  <div className="w-14 h-14 rounded-full bg-[#c9a961] text-white flex items-center justify-center mx-auto shadow-lg"><Check size={26} /></div>
                  <p className="text-lg font-semibold text-slate-800">תודה רבה! ❤️</p>
                  <p className="text-sm text-slate-500">הביקורת שלך פורסמה.</p>
                  <button onClick={() => setOpen(false)} className="mt-3 px-10 py-3 bg-slate-900 text-white rounded-full text-sm font-semibold">סגירה</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
