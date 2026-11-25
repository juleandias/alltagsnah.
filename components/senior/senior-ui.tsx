import Link from 'next/link';
import { forwardRef } from 'react';
import { CircleAlert as AlertCircle, ChevronRight, Loader as Loader2, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'outline' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90 border-primary',
  outline: 'bg-white text-foreground border-foreground/70 hover:bg-secondary',
  danger: 'bg-white text-red-800 border-red-700 hover:bg-red-50',
};

const BASE =
  'inline-flex min-h-[64px] items-center justify-center gap-3 rounded-2xl border-[3px] px-6 py-3 text-xl font-bold transition-all duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60';

export const SeniorButton = forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean; icon?: LucideIcon }
>(function SeniorButton({ variant = 'primary', busy, icon: Icon, className, children, disabled, ...rest }, ref) {
  return (
    <button ref={ref} className={cn(BASE, VARIANTS[variant], className)} disabled={disabled || busy} {...rest}>
      {busy ? <Loader2 className="h-7 w-7 animate-spin" /> : Icon && <Icon className="h-7 w-7 shrink-0" />}
      {children}
    </button>
  );
});

export function SeniorLinkButton({
  href,
  variant = 'primary',
  icon: Icon,
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  icon?: LucideIcon;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className={cn(BASE, VARIANTS[variant], className)}>
      {Icon && <Icon className="h-7 w-7 shrink-0" />}
      {children}
    </Link>
  );
}

export function SeniorTile({
  href,
  icon: Icon,
  title,
  text,
  badge,
  tone = 'plain',
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  text: string;
  badge?: string;
  tone?: 'plain' | 'strong';
}) {
  const strong = tone === 'strong';
  return (
    <Link
      href={href}
      className={cn(
        'group flex min-h-[120px] items-center gap-5 rounded-3xl border-[3px] p-6 transition-all duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 active:scale-[0.99]',
        strong ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90' : 'border-foreground/15 bg-white hover:border-primary'
      )}
    >
      <span className={cn('flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl', strong ? 'bg-white/15' : 'bg-secondary text-primary')}>
        <Icon className="h-9 w-9" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-3 text-2xl font-bold">
          {title}
          {badge && (
            <span className={cn('rounded-full px-3 py-0.5 text-lg', strong ? 'bg-white text-primary' : 'bg-amber-100 text-amber-950')}>{badge}</span>
          )}
        </span>
        <span className={cn('mt-1 block text-lg', strong ? 'text-white/90' : 'text-foreground/75')}>{text}</span>
      </span>
      <ChevronRight className="h-8 w-8 shrink-0 transition-transform group-hover:translate-x-1" />
    </Link>
  );
}

export function SeniorPageTitle({ title, text }: { title: string; text?: string }) {
  return (
    <div className="mb-8">
      <h1 className="font-display text-4xl leading-tight sm:text-5xl">{title}</h1>
      {text && <p className="mt-3 text-xl leading-relaxed text-foreground/80">{text}</p>}
    </div>
  );
}

export function SeniorCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('rounded-3xl border-[3px] border-foreground/15 bg-white p-6', className)}>{children}</div>;
}

export function SeniorField({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xl font-bold">{label}</label>
      {hint && <p className="text-lg text-foreground/70">{hint}</p>}
      {children}
    </div>
  );
}

export const seniorInput =
  'block w-full rounded-2xl border-[3px] border-foreground/30 bg-white px-5 py-4 text-xl focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/30';

export function SeniorEmpty({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text: string; action?: React.ReactNode }) {
  return (
    <SeniorCard className="flex flex-col items-center py-10 text-center">
      <Icon className="h-14 w-14 text-primary" />
      <p className="mt-4 text-2xl font-bold">{title}</p>
      <p className="mt-2 max-w-md text-xl text-foreground/75">{text}</p>
      {action && <div className="mt-6 w-full max-w-sm">{action}</div>}
    </SeniorCard>
  );
}

export function SeniorError({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-4 rounded-3xl border-[3px] border-red-700 bg-red-50 p-6 text-red-900 sm:flex-row sm:items-center">
      <AlertCircle className="h-9 w-9 shrink-0" />
      <p className="flex-1 text-xl font-bold">{text}</p>
      {onRetry && <SeniorButton variant="danger" onClick={onRetry}>Noch einmal</SeniorButton>}
    </div>
  );
}

export function SeniorLoading() {
  return (
    <div className="flex items-center gap-4 py-10 text-xl font-bold" aria-busy="true">
      <Loader2 className="h-9 w-9 animate-spin text-primary" /> Einen Moment bitte …
    </div>
  );
}
