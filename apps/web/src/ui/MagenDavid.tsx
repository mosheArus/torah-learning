/** Shared decorative emblem, drawn with the same stroke weight as our icons. */
export function MagenDavid({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>
      <path d="M12 2 20.66 17H3.34Z M12 22 3.34 7h17.32Z" />
    </svg>
  );
}
