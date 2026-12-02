import Link from 'next/link';
import { ArrowRight, MapPin, ShieldCheck } from 'lucide-react';
import { ServiceIcon } from '@/components/service-icon';
import { formatPrice } from '@/lib/format';
import { lowestPrice } from '@/lib/pricing';
import type { ProviderWithServices } from '@/lib/queries';
import type { ServiceCategory } from '@/lib/types';

export function ProviderCard({ provider, categories }: { provider: ProviderWithServices; categories: ServiceCategory[] }) {
  const offered = categories.filter((c) => provider.provider_services.some((s) => s.category_id === c.id));
  const from = lowestPrice(provider.provider_services);
  return (
    <Link
      href={`/anbieter/${provider.slug}`}
      className="group flex flex-col rounded-2xl border bg-card p-6 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lift"
    >
      <div className="flex items-start justify-between gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary font-display text-2xl text-primary">
          {provider.name[0]}
        </span>
        {from !== null && (
          <span className="rounded-full bg-accent px-3 py-1 text-sm font-bold text-accent-foreground">
            ab {formatPrice(from)}/Std.
          </span>
        )}
      </div>
      <h3 className="mt-5 font-display text-2xl">{provider.name}</h3>
      {provider.status === 'active' && (
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Plattformfreigabe
        </p>
      )}
      <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
        <MapPin className="h-4 w-4" /> {provider.city}
        {provider.service_area && ` · ${provider.service_area}`}
      </p>
      {provider.description && <p className="mt-3 line-clamp-2 text-foreground/80">{provider.description}</p>}
      <div className="mt-5 flex flex-wrap gap-2">
        {offered.slice(0, 4).map((c) => (
          <span key={c.id} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm">
            <ServiceIcon name={c.icon} className="h-3.5 w-3.5 text-primary" /> {c.name}
          </span>
        ))}
        {offered.length === 0 && <span className="text-sm text-muted-foreground">Leistungen folgen in Kürze</span>}
      </div>
      <span className="mt-6 inline-flex items-center gap-2 font-bold text-primary">
        Profil ansehen <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
      </span>
    </Link>
  );
}
