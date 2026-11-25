'use client';

import { createContext, useContext, useState } from 'react';
import { Building2, Loader as Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/components/auth-provider';
import { supabase } from '@/lib/supabase';
import type { OrgStatus } from '@/lib/types';

type OrgContextValue = { orgId: string; orgName: string; orgSlug: string; orgStatus: OrgStatus; role: 'owner' | 'staff' };

const OrgContext = createContext<OrgContextValue | null>(null);

export function useOrg() {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used inside ProviderGate');
  return ctx;
}

export function ProviderGate({ children }: { children: React.ReactNode }) {
  const { memberships } = useAuth();
  const admin = memberships.find((m) => m.role === 'owner' || m.role === 'staff');
  if (!admin) return <Onboarding />;
  const status = admin.organizations?.status ?? 'pending';
  return (
    <OrgContext.Provider
      value={{
        orgId: admin.organization_id,
        orgName: admin.organizations?.name ?? '',
        orgSlug: admin.organizations?.slug ?? '',
        orgStatus: status,
        role: admin.role as 'owner' | 'staff',
      }}
    >
      <VerificationBanner status={status} />
      {children}
    </OrgContext.Provider>
  );
}

function VerificationBanner({ status }: { status: OrgStatus }) {
  if (status === 'active') return null;
  const suspended = status === 'suspended';
  const Icon = suspended ? ShieldAlert : ShieldCheck;
  return (
    <div
      role="status"
      className={`mb-8 flex gap-4 rounded-2xl border p-5 ${suspended ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}
    >
      <Icon className="mt-0.5 h-6 w-6 shrink-0" />
      <div>
        <p className="font-bold">{suspended ? 'Ihr Anbieterprofil ist gesperrt' : 'Ihr Anbieterprofil wird geprüft'}</p>
        <p className="mt-1 leading-relaxed">
          {suspended
            ? 'Ihr Dienst ist derzeit nicht öffentlich sichtbar und kann keine neuen Anfragen erhalten. Bitte wenden Sie sich an das Plattform-Team.'
            : 'Bis zur Freigabe durch das Plattform-Team ist Ihr Dienst noch nicht öffentlich sichtbar und kann keine Anfragen erhalten. Sie können bereits Leistungen, Preise und Ihr Helfer-Team einrichten.'}
        </p>
      </div>
    </div>
  );
}

const FIELDS = [
  { key: 'name', label: 'Name Ihres Dienstes', required: true, placeholder: 'z. B. Alltagshilfe Sonnenschein' },
  { key: 'street', label: 'Straße und Hausnummer' },
  { key: 'postal_code', label: 'PLZ' },
  { key: 'city', label: 'Ort', placeholder: 'Rheine' },
  { key: 'service_area', label: 'Einsatzgebiet', placeholder: 'Rheine, Neuenkirchen, Mesum' },
  { key: 'phone', label: 'Telefon' },
  { key: 'email', label: 'E-Mail für Anfragen' },
] as const;

function Onboarding() {
  const { refresh } = useAuth();
  const [values, setValues] = useState<Record<string, string>>({ city: 'Rheine' });
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const v = (k: string) => (values[k] ?? '').trim();
    const { error } = await supabase.rpc('create_organization', {
      p_name: v('name'),
      p_description: v('description'),
      p_street: v('street'),
      p_postal_code: v('postal_code'),
      p_city: v('city'),
      p_service_area: v('service_area'),
      p_phone: v('phone'),
      p_email: v('email'),
    });
    if (error) {
      console.error('create organization failed', error);
      toast.error('Ihr Anbieterprofil konnte nicht angelegt werden.');
      setSaving(false);
      return;
    }
    await refresh();
    toast.success('Ihr Anbieterprofil ist angelegt und wird nun geprüft.');
  };

  return (
    <div className="mx-auto max-w-2xl">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"><Building2 className="h-7 w-7" /></span>
      <h1 className="mt-5 font-display text-3xl sm:text-4xl">Anbieterprofil anlegen</h1>
      <p className="mt-2 text-lg text-muted-foreground">
        Diese Angaben sehen Familien in der Anbieterliste. Nach dem Anlegen prüft das Plattform-Team Ihren Dienst, bevor er öffentlich sichtbar wird.
      </p>
      <form onSubmit={submit} className="mt-8 grid gap-5 rounded-3xl border bg-white p-6 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className={`space-y-2 ${f.key === 'name' || f.key === 'service_area' ? 'sm:col-span-2' : ''}`}>
            <Label htmlFor={f.key} className="text-base font-bold">{f.label}</Label>
            <Input
              id={f.key}
              required={'required' in f}
              minLength={f.key === 'name' ? 2 : undefined}
              maxLength={f.key === 'postal_code' ? 10 : 200}
              type={f.key === 'email' ? 'email' : f.key === 'phone' ? 'tel' : 'text'}
              placeholder={'placeholder' in f ? f.placeholder : undefined}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((s) => ({ ...s, [f.key]: e.target.value }))}
            />
          </div>
        ))}
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="description" className="text-base font-bold">Kurzbeschreibung</Label>
          <Textarea id="description" maxLength={2000} placeholder="Was zeichnet Ihren Dienst aus?" value={values.description ?? ''} onChange={(e) => setValues((s) => ({ ...s, description: e.target.value }))} />
        </div>
        <Button type="submit" size="lg" disabled={saving} className="sm:col-span-2">
          {saving && <Loader2 className="h-5 w-5 animate-spin" />} Profil anlegen
        </Button>
      </form>
    </div>
  );
}
