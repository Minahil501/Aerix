/** Arrow pointing where the wind blows to (meteorological direction is where it comes from). */
export function WindArrow({ deg, className }: { deg: number | null | undefined; className?: string }) {
  if (deg === null || deg === undefined) return null;
  return (
    <svg viewBox="0 0 24 24" className={className} style={{ transform: `rotate(${deg + 180}deg)` }} aria-hidden>
      <path d="M12 3 L18 19 L12 15.5 L6 19 Z" fill="currentColor" />
    </svg>
  );
}
