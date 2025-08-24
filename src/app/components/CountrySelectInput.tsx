'use client';

type CountrySelectInputProps = {
  value: string;
  onChange: (next: string) => void;
  suggestions?: string[];
  placeholder?: string;
};

const DEFAULT_COUNTRIES = [
  'US','United States','GB','United Kingdom','India','Pakistan','Russia','Latvia','Brazil','Spain','France',
  'Germany','Italy','Japan','South Korea','China','Turkey','Saudi Arabia','United Arab Emirates',
  'Iran','Egypt','Thailand','Vietnam','Indonesia','Malaysia','Philippines','Israel','Ukraine',
  'Poland','Netherlands','Sweden','Norway','Denmark','Finland','Romania','Hungary','Czechia',
  'Greece','Portugal','Argentina','Mexico','Colombia','Chile','Peru','Canada','Australia',
  'New Zealand','Ireland','South Africa'
];

function sanitizeCountryInput(input: string): string {
  const trimmed = input.trim().slice(0, 40);
  return trimmed.replace(/[^A-Za-z0-9 \-]/g, '').replace(/\s+/g, ' ').trim();
}

export default function CountrySelectInput({
  value,
  onChange,
  suggestions = DEFAULT_COUNTRIES,
  placeholder = 'Country (e.g., US, GB, India)…'
}: CountrySelectInputProps) {
  return (
    <label className="text-sm flex items-center gap-2">
      <span className="text-white/80">Country</span>
      <input
        list="vibes-country-suggestions"
        className="bg-white/15 border border-white/20 rounded-lg px-2 py-1 text-sm placeholder:text-white/60 min-w-[200px]"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(sanitizeCountryInput(e.target.value))}
        inputMode="text"
        autoComplete="off"
      />
      <datalist id="vibes-country-suggestions">
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </label>
  );
}
