'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft, Mail, MapPin, Phone, SearchX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { formatPrice } from '@/lib/format';
import type { ProviderWithServices } from '@/lib/queries';
import type { ServiceCategory } from '@/lib/types';

export default function ProviderProfilePage() {
  const { slug } = useParams<{ slug: string }>();
  const [provider, setProvider] = useState<ProviderWithServices | null | undefined>(undefined);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [failed, setFailed] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      setNotConfigured(true);
      return;
    }

    setNotConfigured(false);
    void import('@/lib/queries')
      .then(({ fetchCategories, fetchProviderBySlug }) => Promise.all([fetchProviderBySlug(slug), fetchCategories()]))
      .then(([p, c]) => {
        setProvider(p);
        setCategories(c);
      })
      .catch((e) => {
        console.error('provider load failed', e);
        setFailed(true);
      });
  }, [slug]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
      <Link href="/anbieter" className="inline-flex items-center gap-2 font-bold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Alle Anbieter
      </Link>
      <div className="mt-8">
        {notConfigured ? (
          <p role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
            Anbieterprofile sind in dieser Vorschau nicht verfügbar, weil Supabase nicht konfiguriert ist.
          </p>
        ) : failed ? (
          <ErrorNotice text="Das Anbieterprofil konnte nicht geladen werden." />
        ) : provider === undefined ? (
          <LoadingBlock rows={3} />
        ) : provider === null ? (
          <EmptyState icon={SearchX} title="Anbieter nicht gefunden" text="Dieses Profil existiert nicht oder ist derzeit nicht freigeschaltet." />
        ) : (
          <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
            <div className="animate-fade-up">
              <div className="flex items-center gap-5">
                <span className="flex h-20 w-20 items-center justify-center rounded-3xl bg-primary font-display text-4xl text-primary-foreground">
                  {provider.name[0]}
                </span>
                <div>
                  <h1 className="font-display text-4xl sm:text-5xl">{provider.name}</h1>
                  <p className="mt-2 flex items-center gap-2 text-lg text-muted-foreground">
                    <MapPin className="h-5 w-5" /> {provider.city}
                  </p>
                </div>
              </div>
              {provider.description && (
                <p className="mt-8 whitespace-pre-line text-lg text-foreground/85">{provider.description}</p>
              )}
              {provider.service_area && (
                <div className="mt-8 rounded-2xl bg-secondary p-5">
                  <p className="font-bold">Einsatzgebiet</p>
                  <p className="mt-1 text-foreground/80">{provider.service_area}</p>
                </div>
              )}
              <h2 className="mt-12 font-display text-3xl">Leistungen & Preise</h2>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                {provider.provider_services.length === 0 && (
                  <p className="text-muted-foreground">Dieser Anbieter hat noch keine Leistungen hinterlegt.</p>
                )}
                {provider.provider_services.map((s) => {
                  const c = categories.find((x) => x.id === s.category_id);
                  return (
                    <div key={s.id} className="rounded-2xl border bg-white p-5">
                      <div className="flex items-start justify-between gap-3">
                        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary">
                          <ServiceIcon name={c?.icon ?? ''} className="h-5 w-5" />
                        </span>
                        <span className="text-lg font-bold">{formatPrice(Number(s.price_per_hour))}<span className="text-sm font-normal text-muted-foreground"> / Std.</span></span>
                      </div>
                      <h3 className="mt-4 text-lg font-bold">{c?.name}</h3>
                      <p className="mt-1 text-muted-foreground">{s.description || c?.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
            <aside className="h-fit rounded-3xl border bg-white p-6 shadow-sm lg:sticky lg:top-28">
              <h2 className="font-display text-2xl">Unterstützung anfragen</h2>
              <p className="mt-2 text-muted-foreground">Kostenlos und unverbindlich. Der Anbieter bestätigt Ihre Anfrage persönlich.</p>
              <Button asChild size="lg" className="mt-6 w-full">
                <Link href={`/app/bookings/new?anbieter=${provider.id}`}>Jetzt anfragen</Link>
              </Button>
              <ul className="mt-6 space-y-3 border-t pt-6">
                {provider.street && (
                  <li className="flex gap-3"><MapPin className="mt-0.5 h-5 w-5 text-primary" />{provider.street}, {provider.postal_code} {provider.city}</li>
                )}
                {provider.phone && (
                  <li><a href={`tel:${provider.phone}`} className="flex gap-3 hover:text-primary"><Phone className="h-5 w-5 text-primary" />{provider.phone}</a></li>
                )}
                {provider.email && (
                  <li><a href={`mailto:${provider.email}`} className="flex gap-3 break-all hover:text-primary"><Mail className="h-5 w-5 shrink-0 text-primary" />{provider.email}</a></li>
                )}
              </ul>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
