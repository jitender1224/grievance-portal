/**
 * Neutral placeholder mark for the GIGW identity slot (plan 04 J5). Deliberately NOT a real government emblem; replace only
 * with an asset the body is authorised to use. Decorative: the name next to it carries the meaning.
 */
export function Emblem() {
  return (
    <svg className="emblem" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="20" cy="20" r="4" fill="currentColor" />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} x1="20" y1="20" x2={20 + 14 * Math.cos((i * Math.PI) / 6)} y2={20 + 14 * Math.sin((i * Math.PI) / 6)} stroke="currentColor" strokeWidth="1.5" />
      ))}
    </svg>
  );
}
