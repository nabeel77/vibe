'use client';

import { useMemo, useState } from 'react';

type LanguageMultiSelectProps = {
  value: string[];
  onChange: (next: string[]) => void;
  suggestions?: string[];
  placeholder?: string;
  maxItems?: number;
};

const RAW_SUGGESTIONS = [
  'English','Urdu','Hindi','Punjabi','Portuguese','Spanish','French','German',
  'Italian','Russian','Latvian','Arabic','Turkish','Persian',
  'Gujarati','Polish','Dutch','Swedish','Ukrainian','Czech','Romanian','Greek',
  'Indonesian','Malay','Filipino','Japanese','Korean','Chinese','Mandarin',
] as const satisfies readonly string[];

const collator = new Intl.Collator(undefined, { sensitivity: 'base' });

export const SUGGESTIONS_SORTED: string[] = Array.from(
  new Map(
    [...RAW_SUGGESTIONS]
      .filter((value) => value.trim().length > 0) 
      .map((value) => [value.toLowerCase(), value]) 
  ).values()
).sort((a, b) => collator.compare(a, b));

function sanitizeLanguageToken(input: string): string {
  const trimmed = input.trim().slice(0, 40); 
  const safe = trimmed.replace(/[^A-Za-z0-9 \-']/g, '');
  return safe.replace(/\s+/g, ' ').trim();
}

export default function LanguageMultiSelect({
  value,
  onChange,
  suggestions = SUGGESTIONS_SORTED,
  placeholder = 'Add languages (e.g., English, ru, Urdu)…',
  maxItems = 8
}: LanguageMultiSelectProps) {
  const [input, setInput] = useState('');

  const normalizedSet = useMemo(
    () => new Set(value.map((v) => v.trim().toLowerCase()).filter(Boolean)),
    [value]
  );

  const commit = (raw: string) => {
    const token = sanitizeLanguageToken(raw);
    if (!token) return;
    if (value.length >= maxItems) {
      setInput('');
      return;
    }
    const key = token.toLowerCase();
    if (!normalizedSet.has(key)) {
      onChange([...value, token]);
    }
    setInput('');
  };

  const remove = (token: string) => {
    onChange(value.filter((v) => v !== token));
  };

  return (
    <div className="flex flex-wrap gap-2 items-center">
      {value.map((lang) => (
        <span
          key={lang}
          className="inline-flex items-center gap-1 rounded-lg bg-white/15 border border-white/25 px-2 py-1 text-sm"
        >
          {lang}
          <button
            type="button"
            aria-label={`Remove ${lang}`}
            onClick={() => remove(lang)}
            className="rounded hover:bg-white/20 px-1 leading-none"
          >
            ✕
          </button>
        </span>
      ))}

      <div className="relative">
        <input
          list="vibes-language-suggestions"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              commit(input.replace(/,$/, ''));
            }
            if (e.key === 'Backspace' && !input && value.length) {
              remove(value[value.length - 1]);
            }
          }}
          onBlur={() => commit(input)}
          className="bg-white/15 border border-white/25 rounded-lg px-2 py-1 text-sm placeholder:text-white/60 min-w-[220px]"
          placeholder={placeholder}
          inputMode="text"
          autoComplete="off"
        />
        <datalist id="vibes-language-suggestions">
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
    </div>
  );
}
