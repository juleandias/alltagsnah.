import { cn } from '@/lib/utils';
import type { Tone } from '@/lib/format';

// Status colours are paired with a text label and a dot, so meaning never relies on colour alone.
const TONES: Record<Tone, string> = {
  primary: 'bg-accent text-accent-foreground ring-primary/20',
  success: 'bg-emerald-50 text-emerald-900 ring-emerald-600/20',
  warning: 'bg-amber-50 text-amber-900 ring-amber-600/25',
  error: 'bg-red-50 text-red-800 ring-red-600/20',
  neutral: 'bg-muted text-foreground/75 ring-foreground/10',
};

export function StatusBadge({ label, tone, className }: { label: string; tone: Tone; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-sm font-bold ring-1 ring-inset',
        TONES[tone],
        className
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {label}
    </span>
  );
}
