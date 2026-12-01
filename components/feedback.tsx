import Link from 'next/link';
import { AlertTriangle, ChevronRight, RotateCw, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Shared UI states for the whole app.
 * Use these instead of ad-hoc markup so loading, empty and error states look and sound the same everywhere.
 */

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center rounded-2xl border border-dashed border-input bg-card/60 px-6 py-12 text-center', className)}>
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-accent-foreground" aria-hidden>
        <Icon className="h-7 w-7" />
      </span>
      <h3 className="font-display text-xl">{title}</h3>
      <p className="mt-2 max-w-md text-muted-foreground">{text}</p>
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}

/** Generic skeleton line/box. Purely visual; wrap groups in a container with aria-busy. */
export function SkeletonBox({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-muted', className)} aria-hidden />;
}

export function LoadingBlock({ rows = 3, label = 'Wird geladen' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-3" aria-busy="true" role="status" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-2xl border bg-card p-5">
          <SkeletonBox className="h-11 w-11 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-2">
            <SkeletonBox className="h-4 w-2/5" />
            <SkeletonBox className="h-3.5 w-3/5" />
          </div>
        </div>
      ))}
      <span className="sr-only">{label} …</span>
    </div>
  );
}

/** Compact inline error with optional retry, for use inside a page section. */
export function ErrorNotice({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-destructive/25 bg-destructive/5 px-5 py-4 text-destructive">
      <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
      <span className="flex-1 text-foreground">{text}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 font-bold text-primary hover:bg-accent"
        >
          <RotateCw className="h-4 w-4" aria-hidden /> Erneut versuchen
        </button>
      )}
    </div>
  );
}

/** Full-section error when a whole view could not be shown. */
export function ErrorState({
  title = 'Das hat leider nicht geklappt',
  text,
  onRetry,
  action,
}: {
  title?: string;
  text: string;
  onRetry?: () => void;
  action?: React.ReactNode;
}) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-2xl border border-destructive/20 bg-card px-6 py-12 text-center">
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive" aria-hidden>
        <AlertTriangle className="h-7 w-7" />
      </span>
      <h3 className="font-display text-xl">{title}</h3>
      <p className="mt-2 max-w-md text-muted-foreground">{text}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 font-bold text-primary-foreground shadow-soft hover:bg-primary/90"
          >
            <RotateCw className="h-4 w-4" aria-hidden /> Erneut versuchen
          </button>
        )}
        {action}
      </div>
    </div>
  );
}

export type Crumb = { label: string; href?: string };

export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  if (items.length < 2) return null;
  return (
    <nav aria-label="Brotkrumen-Navigation" className={className}>
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="inline-flex items-center gap-1">
              {item.href && !last ? (
                <Link href={item.href} className="rounded-md px-1 py-0.5 font-semibold hover:bg-accent hover:text-accent-foreground">
                  {item.label}
                </Link>
              ) : (
                <span className={cn('px-1', last && 'font-semibold text-foreground')} aria-current={last ? 'page' : undefined}>
                  {item.label}
                </span>
              )}
              {!last && <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function PageHeader({
  title,
  text,
  action,
  eyebrow,
}: {
  title: string;
  text?: string;
  action?: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="font-display text-3xl sm:text-4xl">{title}</h1>
        {text && <p className="mt-2 max-w-2xl text-lg text-muted-foreground">{text}</p>}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}
