'use client';

import { useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';

type InitialValues = {
  requester_relationship?: string | null;
  requester_name?: string | null;
  requester_phone?: string | null;
  recipient_name?: string | null;
  birth_year?: number | null;
  street?: string | null;
  recipient_postal_code?: string | null;
  recipient_city?: string | null;
  recipient_phone?: string | null;
  care_level?: string | null;
  recipient_notes?: string | null;
  description?: string | null;
  preferred_date?: string | null;
  time_from?: string | null;
  time_to?: string | null;
  duration_minutes?: number | null;
  frequency?: string | null;
};

type Props = {
  requestId: string;
  initialValues: InitialValues;
  onSaved: () => void;
};

export function AIRequestCompletionForm({
  requestId,
  initialValues,
  onSaved,
}: Props) {
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    relationship: initialValues.requester_relationship || 'self',
    requesterName: initialValues.requester_name || '',
    requesterPhone: initialValues.requester_phone || '',
    recipientName: initialValues.recipient_name || '',
    birthYear: initialValues.birth_year?.toString() || '',
    street: initialValues.street || '',
    postalCode: initialValues.recipient_postal_code || '',
    city: initialValues.recipient_city || '',
    recipientPhone: initialValues.recipient_phone || '',
    careLevel: initialValues.care_level || 'none',
    recipientNotes: initialValues.recipient_notes || '',
    description: initialValues.description || '',
    preferredDate: initialValues.preferred_date || '',
    timeFrom: initialValues.time_from?.slice(0, 5) || '',
    timeTo: initialValues.time_to?.slice(0, 5) || '',
    duration: initialValues.duration_minutes?.toString() || '60',
    frequency: initialValues.frequency || 'once',
  });

  const update = (field: keyof typeof form, value: string) => {
    setForm((previous) => ({ ...previous, [field]: value }));
  };

  const fieldClass = 'space-y-1.5';
  const labelClass = 'block text-sm font-semibold';

  const today = new Date();
  const minDate = new Date(
    today.getTime() - today.getTimezoneOffset() * 60000
  ).toISOString().slice(0, 10);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (form.relationship !== 'self' && form.relationship !== 'someone_else') {
      toast.error('Bitte das Verhältnis zur hilfeempfangenden Person auswählen.');
      return;
    }

    const birthYear = form.birthYear.trim() ? Number(form.birthYear) : null;
    const duration = Number(form.duration);

    if (birthYear !== null && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > 2030)) {
      toast.error('Bitte ein gültiges Geburtsjahr eingeben.');
      return;
    }

    if (!Number.isInteger(duration) || duration < 30 || duration > 600) {
      toast.error('Die Dauer muss zwischen 30 und 600 Minuten liegen.');
      return;
    }

    if (!form.timeFrom || !form.timeTo || form.timeTo <= form.timeFrom) {
      toast.error('Die Endzeit muss nach der Anfangszeit liegen.');
      return;
    }

    setSaving(true);

    const { error } = await supabase.rpc('admin_complete_ai_care_request', {
      p_request: requestId,
      p_relationship: form.relationship,
      p_requester_name: form.requesterName.trim(),
      p_requester_phone: form.requesterPhone.trim(),
      p_recipient_name: form.recipientName.trim(),
      p_birth_year: birthYear,
      p_street: form.street.trim(),
      p_postal_code: form.postalCode.trim(),
      p_city: form.city.trim(),
      p_recipient_phone: form.recipientPhone.trim(),
      p_care_level: form.careLevel,
      p_recipient_notes: form.recipientNotes.trim(),
      p_description: form.description.trim(),
      p_preferred_date: form.preferredDate,
      p_time_from: form.timeFrom,
      p_time_to: form.timeTo,
      p_duration: duration,
      p_frequency: form.frequency,
    });

    setSaving(false);

    if (error) {
      console.error('AI request completion failed', error);
      toast.error(`Angaben konnten nicht gespeichert werden: ${error.message}`);
      return;
    }

    toast.success('Angaben gespeichert. Die Anfrage ist noch nicht freigegeben.');
    onSaved();
  };

  return (
    <form onSubmit={save} className="space-y-6 rounded-xl border bg-muted/20 p-4">
      <div>
        <h3 className="text-lg font-bold">Angaben vervollständigen</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Bitte prüfe die KI-Angaben und ergänze die Kontaktdaten sowie den gewünschten Termin.
          Das Speichern startet noch kein Anbietermatching.
        </p>
      </div>

      <div className="space-y-3">
        <h4 className="font-semibold">Verhältnis und Kontakt der anfragenden Person</h4>

        <div className={fieldClass}>
          <label className={labelClass} htmlFor={`relationship-${requestId}`}>
            Für wen wird Hilfe gesucht? *
          </label>
          <select
            id={`relationship-${requestId}`}
            required
            value={form.relationship}
            onChange={(event) => update('relationship', event.target.value)}
            className="h-12 w-full rounded-xl border border-input bg-white px-4 text-base"
          >
            <option value="self">Ich selbst</option>
            <option value="someone_else">Andere Person</option>
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`requester-name-${requestId}`}>
              Name der anfragenden Person *
            </label>
            <Input
              id={`requester-name-${requestId}`}
              required
              autoComplete="name"
              value={form.requesterName}
              onChange={(event) => update('requesterName', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`requester-phone-${requestId}`}>
              Telefon der anfragenden Person *
            </label>
            <Input
              id={`requester-phone-${requestId}`}
              type="tel"
              required
              autoComplete="tel"
              value={form.requesterPhone}
              onChange={(event) => update('requesterPhone', event.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="space-y-3 border-t pt-4">
        <h4 className="font-semibold">Hilfeempfangende Person</h4>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`recipient-name-${requestId}`}>
              Vollständiger Name *
            </label>
            <Input
              id={`recipient-name-${requestId}`}
              required
              value={form.recipientName}
              onChange={(event) => update('recipientName', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`recipient-phone-${requestId}`}>
              Telefon der hilfeempfangenden Person *
            </label>
            <Input
              id={`recipient-phone-${requestId}`}
              type="tel"
              required
              value={form.recipientPhone}
              onChange={(event) => update('recipientPhone', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`birth-year-${requestId}`}>
              Geburtsjahr (optional)
            </label>
            <Input
              id={`birth-year-${requestId}`}
              type="number"
              min="1900"
              max="2030"
              value={form.birthYear}
              onChange={(event) => update('birthYear', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`care-level-${requestId}`}>
              Pflegegrad
            </label>
            <select
              id={`care-level-${requestId}`}
              value={form.careLevel}
              onChange={(event) => update('careLevel', event.target.value)}
              className="h-12 w-full rounded-xl border border-input bg-white px-4 text-base"
            >
              <option value="none">Kein Pflegegrad / nicht bekannt</option>
              <option value="1">Pflegegrad 1</option>
              <option value="2">Pflegegrad 2</option>
              <option value="3">Pflegegrad 3</option>
              <option value="4">Pflegegrad 4</option>
              <option value="5">Pflegegrad 5</option>
            </select>
          </div>
        </div>

        <div className={fieldClass}>
          <label className={labelClass} htmlFor={`street-${requestId}`}>
            Straße und Hausnummer *
          </label>
          <Input
            id={`street-${requestId}`}
            required
            autoComplete="street-address"
            value={form.street}
            onChange={(event) => update('street', event.target.value)}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`postal-${requestId}`}>
              Postleitzahl *
            </label>
            <Input
              id={`postal-${requestId}`}
              required
              autoComplete="postal-code"
              value={form.postalCode}
              onChange={(event) => update('postalCode', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`city-${requestId}`}>
              Ort *
            </label>
            <Input
              id={`city-${requestId}`}
              required
              autoComplete="address-level2"
              value={form.city}
              onChange={(event) => update('city', event.target.value)}
            />
          </div>
        </div>

        <div className={fieldClass}>
          <label className={labelClass} htmlFor={`recipient-notes-${requestId}`}>
            Weitere Informationen zur Person (optional)
          </label>
          <Textarea
            id={`recipient-notes-${requestId}`}
            value={form.recipientNotes}
            onChange={(event) => update('recipientNotes', event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-3 border-t pt-4">
        <h4 className="font-semibold">Gewünschte Hilfe und Termin</h4>

        <div className={fieldClass}>
          <label className={labelClass} htmlFor={`description-${requestId}`}>
            Beschreibung der gewünschten Hilfe *
          </label>
          <Textarea
            id={`description-${requestId}`}
            required
            maxLength={2000}
            value={form.description}
            onChange={(event) => update('description', event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Maximal 2.000 Zeichen.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`date-${requestId}`}>
              Gewünschtes Datum *
            </label>
            <Input
              id={`date-${requestId}`}
              type="date"
              required
              min={minDate}
              value={form.preferredDate}
              onChange={(event) => update('preferredDate', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`frequency-${requestId}`}>
              Häufigkeit *
            </label>
            <select
              id={`frequency-${requestId}`}
              required
              value={form.frequency}
              onChange={(event) => update('frequency', event.target.value)}
              className="h-12 w-full rounded-xl border border-input bg-white px-4 text-base"
            >
              <option value="once">Einmalig</option>
              <option value="weekly">Wöchentlich</option>
              <option value="biweekly">Alle zwei Wochen</option>
              <option value="monthly">Monatlich</option>
            </select>
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`time-from-${requestId}`}>
              Beginn *
            </label>
            <Input
              id={`time-from-${requestId}`}
              type="time"
              required
              value={form.timeFrom}
              onChange={(event) => update('timeFrom', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`time-to-${requestId}`}>
              Ende *
            </label>
            <Input
              id={`time-to-${requestId}`}
              type="time"
              required
              value={form.timeTo}
              onChange={(event) => update('timeTo', event.target.value)}
            />
          </div>

          <div className={fieldClass}>
            <label className={labelClass} htmlFor={`duration-${requestId}`}>
              Dauer in Minuten *
            </label>
            <Input
              id={`duration-${requestId}`}
              type="number"
              required
              min="30"
              max="600"
              step="15"
              value={form.duration}
              onChange={(event) => update('duration', event.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p className="text-xs text-muted-foreground">
          Pflichtfelder sind mit * markiert. Das Speichern löst kein Matching aus.
        </p>
        <Button type="submit" disabled={saving}>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Angaben speichern
        </Button>
      </div>
    </form>
  );
}
