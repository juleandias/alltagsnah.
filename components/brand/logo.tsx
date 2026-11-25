import Link from 'next/link';
import { HeartHandshake } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Logo({ className, href = '/' }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn('group inline-flex items-center gap-2.5', className)}>
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-transform duration-300 group-hover:-rotate-6">
        <HeartHandshake className="h-5 w-5" />
      </span>
      <span className="font-display text-xl tracking-tight text-foreground">
        Alltagsnah<span className="text-clay-600">.</span>
      </span>
    </Link>
  );
}
