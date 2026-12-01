import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Brand mark: two arcs meeting over a house line – "close to home". Original artwork. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <rect width="40" height="40" rx="11" fill="currentColor" />
      <path d="M10 21.5 20 13l10 8.5" fill="none" stroke="hsl(var(--primary-foreground))" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 27.5c1.6-2.6 3.6-3.9 6-3.9s4.4 1.3 6 3.9" fill="none" stroke="hsl(var(--sage))" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, href = '/', tone = 'default' }: { className?: string; href?: string; tone?: 'default' | 'light' }) {
  return (
    <Link href={href} className={cn('group inline-flex min-h-[44px] items-center gap-2.5 rounded-xl', className)} aria-label="Alltagsnah – zur Startseite">
      <LogoMark className={cn('h-10 w-10 shadow-soft transition-transform duration-300 group-hover:-rotate-3', tone === 'light' ? 'text-primary ring-1 ring-white/25 rounded-[11px]' : 'text-primary')} />
      <span className={cn('font-display text-xl tracking-tight', tone === 'light' ? 'text-white' : 'text-foreground')}>
        Alltagsnah<span className={tone === 'light' ? 'text-sage' : 'text-clay-600'}>.</span>
      </span>
    </Link>
  );
}
