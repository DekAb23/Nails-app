'use client';

import { useMemo, useRef } from 'react';

export default function OTPInput({ value, onChange, error }: { value: string, onChange: (val: string) => void, error?: string }) {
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