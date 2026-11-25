import { FlaskConical } from 'lucide-react';
import type { Maturity } from '@/lib/feature-flags';
import { cn } from '@/lib/utils';

const STYLES: Record<Maturity, { label: string; cls: string }> = {
  live: { label: 'Live', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  beta: { label: 'Beta', cls: 'bg-sky-50 text-sky-800 ring-sky-200' },
  demo: { label: 'Demo', cls: 'bg-amber-50 text-amber-900 ring-amber-200' },
  planned: { label: 'Geplant', cls: 'bg-stone-100 text-stone-700 ring-stone-200' },
};

export function MaturityBadge({ maturity, className }: { maturity: Maturity; className?: string }) {
  const s = STYLES[maturity];
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ring-1 ring-inset', s.cls, className)}>
      {s.label}
    </span>
  );
}

export function DemoNotice({ title, text, className }: { title: string; text: string; className?: string }) {
  return (
    <div role="note" className={cn('flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950', className)}>
      <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
      <div>
        <p className="font-bold">{title}</p>
        <p className="text-amber-900/90">{text}</p>
      </div>
    </div>
  );
}
