'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { useOrg } from '@/components/provider/org-context';
import { fetchCategories } from '@/lib/queries';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { ProviderService, ServiceCategory } from '@/lib/types';

export default function ProviderServicesPage() {
  const { orgId } = useOrg();
  const [categories, setCategories] = useState<ServiceCategory[] | null>(null);
  const [services, setServices] = useState<ProviderService[]>([]);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [cats, svc] = await Promise.all([
        fetchCategories(),
        supabase.from('provider_services').select('id, organization_id, category_id, price_per_hour, description, active').eq('organization_id', orgId),
      ]);
      if (svc.error) throw svc.error;
      setCategories(cats);
      setServices((svc.data ?? []) as ProviderService[]);
    } catch (e) {
      console.error('services load failed', e);
      setFailed(true);
    }
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  const activeCount = services.filter((s) => s.active).length;

  return (
    <div>
      <PageHeader
        title="Leistungen & Preise"
        text="Wählen Sie, was Ihr Dienst anbietet. Nur aktive Leistungen sehen Familien in der Anbietersuche."
      />
      {failed ? (
        <ErrorNotice text="Die Leistungen konnten nicht geladen werden." onRetry={load} />
      ) : categories === null ? (
        <LoadingBlock rows={4} />
      ) : (
        <>
          {activeCount === 0 && (
            <p className="mb-6 rounded-2xl bg-amber-50 p-5 text-amber-900">
              Sie bieten noch keine Leistung an. Schalten Sie mindestens eine Leistung ein, damit Familien Sie finden und anfragen können.
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {categories.map((c) => (
              <ServiceEditor
                key={c.id}
                category={c}
                orgId={orgId}
                service={services.find((s) => s.category_id === c.id)}
                onSaved={(saved) => setServices((list) => [...list.filter((s) => s.id !== saved.id), saved])}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const SERVICE_COLUMNS = 'id, organization_id, category_id, price_per_hour, description, active';

function ServiceEditor({
  category,
  orgId,
  service,
  onSaved,
}: {
  category: ServiceCategory;
  orgId: string;
  service?: ProviderService;
  onSaved: (s: ProviderService) => void;
}) {
  const [active, setActive] = useState(service?.active ?? false);
  const [price, setPrice] = useState(service ? String(service.price_per_hour) : '');
  const [description, setDescription] = useState(service?.description ?? '');
  const [saving, setSaving] = useState(false);

  const priceNumber = Number(price.replace(',', '.'));
  const priceValid = price.trim() !== '' && Number.isFinite(priceNumber) && priceNumber >= 0 && priceNumber <= 500;
  const dirty =
    active !== (service?.active ?? false) ||
    (service ? priceNumber !== Number(service.price_per_hour) : price.trim() !== '') ||
    description !== (service?.description ?? '');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (active && !priceValid) return;
    setSaving(true);
    const fields = {
      price_per_hour: priceValid ? Math.round(priceNumber * 100) / 100 : 0,
      description: description.trim(),
      active,
    };
    const res = service
      ? await supabase.from('provider_services').update(fields).eq('id', service.id).select(SERVICE_COLUMNS).maybeSingle()
      : await supabase
          .from('provider_services')
          .insert({ ...fields, organization_id: orgId, category_id: category.id })
          .select(SERVICE_COLUMNS)
          .maybeSingle();
    setSaving(false);
    if (res.error || !res.data) {
      console.error('service save failed', res.error);
      toast.error('Die Leistung konnte nicht gespeichert werden.');
      return;
    }
    onSaved(res.data as ProviderService);
    toast.success(active ? `${category.name} wird angeboten.` : `${category.name} ist ausgeblendet.`);
  };

  return (
    <form
      onSubmit={save}
      className={cn('rounded-3xl border-2 bg-white p-6 transition-colors', active ? 'border-primary/40' : 'border-border')}
    >
      <div className="flex items-start gap-4">
        <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-colors', active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
          <ServiceIcon name={category.icon} className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">{category.name}</h2>
          <p className="text-sm text-muted-foreground">{category.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor={`active-${category.id}`} className="text-sm font-bold">{active ? 'Aktiv' : 'Aus'}</Label>
          <Switch id={`active-${category.id}`} checked={active} onCheckedChange={setActive} />
        </div>
      </div>

      {active && (
        <div className="mt-5 space-y-4 animate-fade-up">
          <div className="space-y-2">
            <Label htmlFor={`price-${category.id}`} className="font-bold">Preis pro Stunde (EUR)</Label>
            <Input
              id={`price-${category.id}`}
              inputMode="decimal"
              placeholder="z. B. 34,50"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="max-w-[12rem]"
              aria-invalid={!priceValid}
            />
            {!priceValid && price.trim() !== '' && <p className="text-sm font-bold text-red-700">Bitte einen Preis zwischen 0 und 500 Euro eingeben.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor={`desc-${category.id}`} className="font-bold">Was ist enthalten? (optional)</Label>
            <Textarea
              id={`desc-${category.id}`}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="z. B. Staubsaugen, Bad reinigen, Wäsche waschen. Abrechnung über den Entlastungsbetrag möglich."
            />
          </div>
        </div>
      )}

      {dirty && (
        <Button type="submit" className="mt-5" disabled={saving || (active && !priceValid)}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Speichern
        </Button>
      )}
    </form>
  );
}
