'use client';

import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <div>
      <p className="mb-3 font-bold text-muted-foreground sm:hidden">
        Schritt {current + 1} von {steps.length}: <span className="text-foreground">{steps[current]}</span>
      </p>
      <div className="h-2 overflow-hidden rounded-full bg-muted sm:hidden">
        <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${((current + 1) / steps.length) * 100}%` }} />
      </div>
      <ol className="hidden items-center gap-2 sm:flex">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-all duration-300',
                i < current && 'bg-primary text-primary-foreground',
                i === current && 'bg-primary text-primary-foreground ring-4 ring-primary/20',
                i > current && 'bg-muted text-muted-foreground'
              )}
            >
              {i < current ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={cn('hidden text-sm font-bold lg:inline', i === current ? 'text-foreground' : 'text-muted-foreground')}>{s}</span>
            {i < steps.length - 1 && <span className={cn('h-0.5 flex-1 rounded-full', i < current ? 'bg-primary' : 'bg-muted')} />}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ChoiceCard({
  selected,
  onClick,
  children,
  className,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'relative flex w-full items-center gap-4 rounded-2xl border-2 bg-white p-5 text-left transition-all duration-200',
        selected ? 'border-primary bg-accent shadow-md' : 'border-border hover:border-primary/40 hover:shadow-sm',
        className
      )}
    >
      {children}
      <span
        className={cn(
          'ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-all',
          selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
        )}
      >
        {selected && <Check className="h-4 w-4" />}
      </span>
    </button>
  );
}
