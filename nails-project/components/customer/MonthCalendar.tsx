'use client';

import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toDateKey } from '@/components/customer/ui';

const WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const WEEKDAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTH_TITLE = new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric' });
const DAY_LABEL = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });

const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const sameDay = (a: Date | null, b: Date | null) => !!a && !!b && toDateKey(a) === toDateKey(b);

export default function MonthCalendar({
  selected,
  onSelect,
  isDisabled,
  maxDate,
}: {
  selected: Date | null;
  onSelect: (date: Date) => void;
  isDisabled: (date: Date) => boolean;
  maxDate: Date;
}) {
  const today = useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);
  const minMonth = startOfMonth(today);
  const maxMonth = startOfMonth(maxDate);
  const [month, setMonth] = useState(() => startOfMonth(selected ?? today));
  const gridRef = useRef<HTMLDivElement>(null);

  const days = useMemo(() => {
    const first = startOfMonth(month);
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const cells: (Date | null)[] = Array(first.getDay()).fill(null);
    for (let d = 1; d <= count; d++) cells.push(new Date(month.getFullYear(), month.getMonth(), d));
    while (cells.length % 7) cells.push(null);
    return cells;
  }, [month]);

  const firstAvailable = useMemo(() => days.find(d => d && !isDisabled(d)) ?? null, [days, isDisabled]);
  const focusTarget = days.find(d => sameDay(d, selected)) ? selected : firstAvailable;

  const canPrev = month > minMonth;
  const canNext = month < maxMonth;

  const moveFocus = (from: Date, delta: number) => {
    const next = new Date(from.getFullYear(), from.getMonth(), from.getDate() + delta);
    if (next.getMonth() !== month.getMonth()) {
      if ((delta > 0 && !canNext) || (delta < 0 && !canPrev)) return;
      setMonth(startOfMonth(next));
    }
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${toDateKey(next)}"]`)?.focus());
  };

  const onKeyDown = (e: React.KeyboardEvent, date: Date) => {
    // Right-to-left grid: ArrowLeft moves forward in time.
    const map: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 7, ArrowUp: -7 };
    if (map[e.key] !== undefined) {
      e.preventDefault();
      moveFocus(date, map[e.key]);
    }
  };

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(m => addMonths(m, -1))}
          disabled={!canPrev}
          aria-label="החודש הקודם"
          className="flex h-11 w-11 items-center justify-center rounded-full text-stone-700 transition-colors hover:bg-stone-900/5 disabled:opacity-25"
        >
          <ChevronRight size={22} />
        </button>
        <h3 className="text-[17px] font-bold text-stone-900" aria-live="polite">{MONTH_TITLE.format(month)}</h3>
        <button
          type="button"
          onClick={() => setMonth(m => addMonths(m, 1))}
          disabled={!canNext}
          aria-label="החודש הבא"
          className="flex h-11 w-11 items-center justify-center rounded-full text-stone-700 transition-colors hover:bg-stone-900/5 disabled:opacity-25"
        >
          <ChevronLeft size={22} />
        </button>
      </div>

      <div className="grid grid-cols-7 pb-1" aria-hidden="true">
        {WEEKDAYS.map(w => (
          <span key={w} className="text-center text-[12px] font-semibold text-stone-400">{w}</span>
        ))}
      </div>

      <div ref={gridRef} className="grid grid-cols-7 gap-y-1" role="group" aria-label={MONTH_TITLE.format(month)}>
        {days.map((date, i) => {
          if (!date) return <span key={`e${i}`} />;
          const disabled = isDisabled(date);
          const isSelected = sameDay(date, selected);
          const isToday = sameDay(date, today);
          return (
            <div key={toDateKey(date)} className="flex justify-center">
              <button
                type="button"
                data-day={toDateKey(date)}
                disabled={disabled}
                tabIndex={sameDay(date, focusTarget) ? 0 : -1}
                aria-pressed={isSelected}
                aria-label={`${DAY_LABEL.format(date)}${isToday ? ' (היום)' : ''}${disabled ? ', לא זמין' : ''}`}
                onClick={() => onSelect(date)}
                onKeyDown={(e) => onKeyDown(e, date)}
                className={`relative flex h-11 w-11 items-center justify-center rounded-full text-[16px] tabular-nums transition-all duration-150 ${
                  isSelected
                    ? 'bg-stone-900 font-bold text-white shadow-[0_6px_16px_-6px_rgba(28,25,23,0.7)]'
                    : disabled
                      ? 'cursor-default text-stone-300'
                      : 'font-semibold text-stone-900 hover:bg-champagne/15 active:scale-90'
                }`}
              >
                {date.getDate()}
                {isToday && !isSelected && (
                  <span className={`absolute bottom-1.5 h-1 w-1 rounded-full ${disabled ? 'bg-stone-300' : 'bg-champagne'}`} />
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export { WEEKDAY_NAMES };
