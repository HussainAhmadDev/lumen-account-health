import { useEffect, useState } from "react";

/** Only passes on complete dates: while a year is being typed the field reads 0002, 0020, 0202. */
export function DatePicker({ value, onChange }: { value: string; onChange: (date: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <div className="date">
      <label>
        Health as of
        <input
          type="date"
          min="2000-01-01"
          max="2099-12-31"
          value={draft}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            if (/^20\d\d-\d\d-\d\d$/.test(next)) onChange(next);
          }}
        />
      </label>
      <button className="ghost" disabled={value === ""} onClick={() => onChange("")}>
        Today
      </button>
    </div>
  );
}
