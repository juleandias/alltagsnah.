'use client';

import { useState } from 'react';
import { Loader as Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CARE_LEVELS } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { CareRecipient } from '@/lib/types';

export const RECIPIENT_COLUMNS = 'id, full_name, birth_year, street, postal_code, city, phone, care_level, notes, created_by';

type Values = Omit<CareRecipient, 'id' | 'created_by' | 'birth_year'> & { birth_year: string };

export function RecipientForm({
  recipient,
  onSaved,
  submitLabel = 'Speichern',
}: {
  recipient?: CareRecipient;
  onSaved: (r: CareRecipient) => void;
  submitLabel?: string;
}) {
  const [values, setValues] = useState<Values>({
    full_name: recipient?.full_name ?? '',
    birth_year: recipient?.birth_year?.toString() ?? '',
    street: recipient?.street ?? '',
    postal_code: recipient?.postal_code ?? '',
    city: recipient?.city ?? 'Rheine',
    phone: recipient?.phone ?? '',
    care_level: recipient?.care_level ?? 'none',
    notes: recipient?.notes ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const year = values.birth_year ? Number(values.birth_year) : null;
    if (year !== null && (Number.isNaN(year) || year < 1900 || year > 2030)) {
      setError('Bitte ein gültiges Geburtsjahr angeben.');
      return;
    }
    setBusy(true);
    setError('');
    const payload = {
      full_name: values.full_name.trim(),
      birth_year: year,
      street: values.street.trim(),
      postal_code: values.postal_code.trim(),
      city: values.city.trim() || 'Rheine',
      phone: values.phone.trim(),
      care_level: values.care_level,
      notes: values.notes.trim(),
    };
    const query = recipient
      ? supabase.from('care_recipients').update(payload).eq('id', recipient.id)
      : supabase.from('care_recipients').insert(payload);
    const { data, error: err } = await query.select(RECIPIENT_COLUMNS).maybeSingle();
    setBusy(false);
    if (err || !data) {
      console.error('recipient save failed', err);
      setError('Speichern nicht möglich. Bitte versuchen Sie es erneut.');
      return;
    }
    onSaved(data as CareRecipient);
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <Field label="Vollständiger Name" id="full_name">
          <Input id="full_name" required maxLength={120} value={values.full_name} onChange={set('full_name')} placeholder="z. B. Hildegard Becker" />
        </Field>
        <Field label="Geburtsjahr" id="birth_year">
          <Input id="birth_year" inputMode="numeric" maxLength={4} value={values.birth_year} onChange={set('birth_year')} placeholder="1942" />
        </Field>
      </div>
      <Field label="Straße und Hausnummer" id="street">
        <Input id="street" required maxLength={200} value={values.street} onChange={set('street')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
        <Field label="PLZ" id="postal_code">
          <Input id="postal_code" required inputMode="numeric" maxLength={5} value={values.postal_code} onChange={set('postal_code')} placeholder="48429" />
        </Field>
        <Field label="Ort" id="city">
          <Input id="city" required maxLength={80} value={values.city} onChange={set('city')} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Telefon (optional)" id="phone">
          <Input id="phone" type="tel" maxLength={40} value={values.phone} onChange={set('phone')} />
        </Field>
        <Field label="Pflegegrad" id="care_level">
          <Select value={values.care_level} onValueChange={(v) => setValues((s) => ({ ...s, care_level: v }))}>
            <SelectTrigger id="care_level"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(CARE_LEVELS).map(([k, l]) => (
                <SelectItem key={k} value={k}>{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field label="Hinweise für den Anbieter (optional)" id="notes">
        <Textarea id="notes" maxLength={2000} value={values.notes} onChange={set('notes')} placeholder="z. B. Klingel defekt, bitte anrufen. Hört schlecht auf dem linken Ohr." />
      </Field>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy && <Loader2 className="h-5 w-5 animate-spin" />} {submitLabel}
      </Button>
    </form>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-base font-bold">{label}</Label>
      {children}
    </div>
  );
}
