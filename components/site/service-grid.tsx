'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { ServiceIcon } from '@/components/service-icon';
import type { ServiceCategory } from '@/lib/types';

export function ServiceGrid() {
  const [categories, setCategories] = useState<ServiceCategory[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      setNotConfigured(true);
      return;
    }

    void import('@/lib/queries')
      .then(({ fetchCategories }) => fetchCategories())
      .then(setCategories)
      .catch((e) => {
        console.error('categories load failed', e);
        setFailed(true);
      });
  }, []);

  if (notConfigured) {
    return (
      <p role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
        Die Leistungsübersicht ist in dieser Vorschau nicht verfügbar, weil Supabase nicht konfiguriert ist.
      </p>
    );
  }

  if (failed) return <p className="text-muted-foreground">Die Leistungen konnten gerade nicht geladen werden.</p>;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {(categories ?? Array.from({ length: 6 }, () => null)).map((c, i) =>
        c ? (
          <Link
            key={c.id}
            href={`/hilfe-finden?leistung=${c.slug}`}
            className="group relative overflow-hidden rounded-3xl border bg-white p-7 transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-xl hover:shadow-primary/5"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
              <ServiceIcon name={c.icon} className="h-7 w-7" />
            </span>
            <h3 className="mt-5 font-display text-2xl">{c.name}</h3>
            <p className="mt-2 text-muted-foreground">{c.description}</p>
            <ArrowUpRight className="absolute right-6 top-6 h-6 w-6 text-muted-foreground transition-all duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
          </Link>
        ) : (
          <div key={i} className="h-56 animate-pulse rounded-3xl bg-muted" />
        )
      )}
    </div>
  );
}
