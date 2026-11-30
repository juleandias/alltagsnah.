'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Search, Store } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { ProviderCard } from '@/components/site/provider-card';
import { ServiceIcon } from '@/components/service-icon';
import type { ProviderWithServices } from '@/lib/queries';
import type { ServiceCategory } from '@/lib/types';
import { cn } from '@/lib/utils';

export function ProviderDirectory({ initialCategory }: { initialCategory?: string | null }) {
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [providers, setProviders] = useState<ProviderWithServices[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);
  const [category, setCategory] = useState<string | null>(initialCategory ?? null);
  const [query, setQuery] = useState('');

  const load = () => {
    setFailed(false);
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      setNotConfigured(true);
      setProviders([]);
      return;
    }

    setNotConfigured(false);
    void import('@/lib/queries')
      .then(({ fetchCategories, fetchProviders }) => Promise.all([fetchCategories(), fetchProviders()]))
      .then(([c, p]) => {
        setCategories(c);
        setProviders(p);
      })
      .catch((e) => {
        console.error('directory load failed', e);
        setFailed(true);
      });
  };

  useEffect(load, []);

  const selected = categories.find((c) => c.slug === category);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (providers ?? []).filter((p) => {
      if (selected && !p.provider_services.some((s) => s.category_id === selected.id)) return false;
      if (!q) return true;
      return [p.name, p.city, p.postal_code, p.service_area].some((v) => v.toLowerCase().includes(q));
    });
  }, [providers, selected, query]);

  if (notConfigured) {
    return (
      <p role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
        Die Anbietersuche ist in dieser Vorschau nicht verfügbar, weil Supabase nicht konfiguriert ist.
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-col gap-4 rounded-3xl border bg-white p-4 sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ort, Postleitzahl oder Name – z. B. 48429 oder Hörstel"
            className="pl-12"
            aria-label="Anbieter suchen"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Chip active={!category} onClick={() => setCategory(null)}>
            Alle Leistungen
          </Chip>
          {categories.map((c) => (
            <Chip key={c.id} active={category === c.slug} onClick={() => setCategory(c.slug)}>
              <ServiceIcon name={c.icon} className="h-4 w-4" /> {c.name}
            </Chip>
          ))}
        </div>
      </div>

      <div className="mt-8">
        {failed ? (
          <ErrorNotice text="Die Anbieter konnten nicht geladen werden." onRetry={load} />
        ) : providers === null ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            <LoadingBlock rows={1} />
            <LoadingBlock rows={1} />
            <LoadingBlock rows={1} />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Store}
            title={providers.length === 0 ? 'Die ersten Anbieter starten gerade' : 'Kein passender Anbieter gefunden'}
            text={
              providers.length === 0
                ? 'Wir gewinnen derzeit Pilotpartner in Rheine und Umgebung. Registrieren Sie sich schon jetzt – oder starten Sie selbst als Anbieter.'
                : 'Versuchen Sie eine andere Leistung oder einen anderen Ort.'
            }
            action={
              providers.length === 0 ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button asChild>
                    <Link href="/registrieren">Als Familie registrieren</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/registrieren?typ=anbieter">Als Anbieter starten</Link>
                  </Button>
                </div>
              ) : undefined
            }
          />
        ) : (
          <>
            <p className="mb-4 text-muted-foreground">
              {filtered.length} {filtered.length === 1 ? 'Anbieter' : 'Anbieter'}
              {selected && ` für „${selected.name}“`}
            </p>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {filtered.map((p) => (
                <ProviderCard key={p.id} provider={p} categories={categories} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-4 py-2 font-bold transition-all duration-200',
        active ? 'border-primary bg-primary text-primary-foreground' : 'bg-white hover:border-primary/40 hover:bg-accent'
      )}
    >
      {children}
    </button>
  );
}
