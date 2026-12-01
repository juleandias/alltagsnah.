/**
 * Decorative "nearby" motif: concentric rings around a home point, like the radius of a neighbourhood.
 * Original line illustration; purely decorative.
 */
export function NearbyRings({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 400" fill="none" className={className} aria-hidden>
      {[60, 105, 150, 195].map((r, i) => (
        <circle key={r} cx="200" cy="200" r={r} stroke="currentColor" strokeWidth={1.5} strokeDasharray={i % 2 ? '2 7' : undefined} />
      ))}
      {[
        [200, 95],
        [305, 200],
        [94, 262],
        [262, 342],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="5" fill="currentColor" />
      ))}
    </svg>
  );
}
