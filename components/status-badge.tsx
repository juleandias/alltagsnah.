import { cn } from '@/lib/utils';
import type { Tone } from '@/lib/format';

const TONES: Record<Tone, string> = {
  primary: 'bg-teal-50 text-teal-800 ring-teal-200',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200',
  error: 'bg-red-50 text-red-800 ring-red-200',
  neutral: 'bg-stone-100 text-stone-700 ring-stone-200',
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
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
