'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/components/auth-provider';
import { ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { ProfileSettings } from '@/components/profile-settings';
import { useOrg } from '@/components/provider/org-context';
import { supabase } from '@/lib/supabase';
import { ORG_PUBLIC_COLUMNS, type Organization } from '@/lib/types';
import { ProviderNotificationSettings } from '@/components/notifications/provider-notification-settings';

const FIELDS = [
  { key: 'name', label: 'Name Ihres Dienstes', max: 120, wide: true },
  { key: 'street', label: 'Straße und Hausnummer', max: 200 },
  { key: 'postal_code', label: 'PLZ', max: 10 },
  { key: 'city', label: 'Ort', max: 100 },
  { key: 'phone', label: 'Telefon', max: 40, type: 'tel' },
  { key: 'email', label: 'E-Mail für Anfragen', max: 200, type: 'email', wide: true },
  { key: 'service_area', label: 'Einsatzgebiet', max: 300, wide: true, placeholder: 'Rheine, Neuenkirchen, Mesum' },
] as const;

type EditableKey = (typeof FIELDS)[number]['key'] | 'description';

export default function ProviderSettingsPage() {
  const { orgId } = useOrg();
  const { refresh } = useAuth();
  const [org, setOrg] = useState<Organization | null | undefined>(undefined);
  const [values, setValues] = useState<Record<EditableKey, string>>({} as Record<EditableKey, string>);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.from('organizations').select(ORG_PUBLIC_COLUMNS).eq('id', orgId).maybeSingle();
    if (error || !data) {
      console.error('organization load failed', error);
      setFailed(true);
      return;
    }
    const o = data as Organization;
    setOrg(o);
    setValues({
      name: o.name,
      street: o.street,
      postal_code: o.postal_code,
      city: o.city,
      phone: o.phone,
      email: o.email,
      service_area: o.service_area,
      description: o.description,
    });
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, (v ?? '').trim()])) as Record<EditableKey, string>;
    if (trimmed.name.length < 2) {
      toast.error('Bitte geben Sie einen Namen mit mindestens 2 Zeichen ein.');
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.from('organizations').update(trimmed).eq('id', orgId).select(ORG_PUBLIC_COLUMNS).maybeSingle();
    setSaving(false);
    if (error || !data) {
      console.error('organization update failed', error);
      toast.error('Die Angaben konnten nicht gespeichert werden.');
      return;
    }
    setOrg(data as Organization);
    await refresh();
    toast.success('Anbieterprofil gespeichert.');
  };

  return (
    <div>
      <PageHeader
        title="Einstellungen"
        text="So erscheint Ihr Dienst in der Anbietersuche."
        action={
          org?.slug ? (
            <Button asChild variant="outline" size="lg">
              <Link href={`/anbieter/${org.slug}`} target="_blank">
                <ExternalLink className="h-5 w-5" /> Öffentliches Profil ansehen
              </Link>
            </Button>
          ) : undefined
        }
      />
      {failed ? (
        <ErrorNotice text="Ihr Anbieterprofil konnte nicht geladen werden." onRetry={load} />
      ) : org === undefined ? (
        <LoadingBlock rows={3} />
      ) : (
        <div className="space-y-12">
          <form onSubmit={save} className="grid gap-5 rounded-3xl border bg-white p-6 sm:grid-cols-2">
            <h2 className="text-xl font-bold sm:col-span-2">Anbieterprofil</h2>
            {FIELDS.map((f) => (
              <div key={f.key} className={`space-y-2 ${'wide' in f && f.wide ? 'sm:col-span-2' : ''}`}>
                <Label htmlFor={`org-${f.key}`} className="text-base font-bold">{f.label}</Label>
                <Input
                  id={`org-${f.key}`}
                  type={'type' in f ? f.type : 'text'}
                  maxLength={f.max}
                  required={f.key === 'name'}
                  placeholder={'placeholder' in f ? f.placeholder : undefined}
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((s) => ({ ...s, [f.key]: e.target.value }))}
                />
              </div>
            ))}
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="org-description" className="text-base font-bold">Beschreibung</Label>
              <Textarea
                id="org-description"
                maxLength={2000}
                className="min-h-[140px]"
                value={values.description ?? ''}
                onChange={(e) => setValues((s) => ({ ...s, description: e.target.value }))}
                placeholder="Was zeichnet Ihren Dienst aus? Seit wann gibt es Sie? Sind Sie nach § 45a SGB XI anerkannt?"
              />
            </div>
            <Button type="submit" size="lg" disabled={saving} className="sm:col-span-2 sm:justify-self-start">
              {saving && <Loader2 className="h-5 w-5 animate-spin" />} Profil speichern
            </Button>
          </form>

          <section>
            <h2 className="mb-4 text-xl font-bold">Ihr persönliches Konto</h2>
            <ProfileSettings />
          </section>
          <ProviderNotificationSettings />
        </div>
      )}
    </div>
  );
}
