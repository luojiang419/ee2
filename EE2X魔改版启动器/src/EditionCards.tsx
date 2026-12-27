import type { Edition } from "./lib/types";
import "./edition-cards.css";

const editions = [
  { id: "yuanhang", label: "远航版" },
  { id: "mod", label: "魔改版" }
] as const;

export function EditionBadge({ id }: { id: Edition }) {
  const sail = id === "yuanhang";
  return (
    <svg className={`edition-badge ${id}`} viewBox="0 0 112 112" fill="none" aria-hidden="true">
      <path d="M56 3 99 19v38q-1 31-43 52Q14 88 13 57V19Z" fill="#07121f" stroke="currentColor" strokeWidth="2"/>
      <path d="M56 8 94 22v35q0 26-38 46Q18 83 18 57V22Z" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".58"/>
      <path d="M56 8v95Q18 83 18 57V22Z" fill="currentColor" opacity=".09"/>
      <path d="m13 19 5 3L56 8 94 22l5-3L56 3Z" fill="currentColor"/>
      <path d="m56 89 4 4-4 4-4-4Z" fill="currentColor"/>
      {sail ? <>
        <circle cx="56" cy="51" r="29" stroke="currentColor" strokeDasharray="1 5" opacity=".72"/>
        <path d="M54 17v48" stroke="#e0fbff" strokeWidth="2.5"/>
        <path d="m56 17 18 5-18 4ZM51 29 29 59l22-5Z" fill="currentColor"/>
        <path d="M58 29q18 9 24 29l-24-5Z" fill="#eefeff"/>
        <path d="M58 29q9 11 9 26l-9-2ZM51 29 43 56l8-2Z" fill="#59bbeb"/>
        <path d="m25 62 28 3 34-6-11 12H38Z" fill="#e0faff"/>
        <path d="m53 65 34-6-11 12H53Z" fill="currentColor"/>
        <path d="M30 74q7-4 14 0t14 0 14 0 12-1M42 81q6 3 13 0t14 0" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
      </> : <>
        <path d="m27 29 12 7 17-15 17 15 12-7-4 26-8 20-17 11-17-11-8-20Z" fill="#271911" stroke="currentColor" strokeWidth="2"/>
        <path d="m32 37 16 7 8-17 8 17 16-7-5 14-19 9-19-9Z" fill="#fff2d1"/>
        <path d="m56 27 8 17 16-7-5 14-19 9Z" fill="currentColor"/>
        <path d="m35 55 14 7 1 6-12-5Zm42 0-14 7-1 6 12-5Z" fill="#ff8d38"/>
        <path d="m40 68 10 4 6-10 6 10 10-4-16 14Z" fill="currentColor"/>
        <path d="M56 32v24l-6-9Z" fill="#ffc578"/>
        <path d="m26 60 4 3 6 12-7-7Zm60 0-4 3-6 12 7-7Z" fill="currentColor"/>
      </>}
    </svg>
  );
}

export function EditionCards({ value, disabled, onChange }: {
  value: Edition;
  disabled: boolean;
  onChange: (id: Edition) => void;
}) {
  return <div className="edition-cards" role="radiogroup" aria-label="默认游戏版本">
    {editions.map(({ id, label }) => (
      <label key={id} className={`edition-card ${id}`}>
        <input type="radio" name="edition" value={id} checked={value === id}
          disabled={disabled} onChange={() => onChange(id)} />
        <EditionBadge id={id} />
        <strong>{label}</strong>
        <svg className="edition-check" viewBox="0 0 20 20" aria-hidden="true">
          <path d="m5 10 3.5 3.5L15 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </label>
    ))}
  </div>;
}
