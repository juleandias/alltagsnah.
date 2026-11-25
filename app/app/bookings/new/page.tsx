'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, Loader as Loader2, MapPin, Plus, Send, Sparkles, Store } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { RECIPIENT_COLUMNS, RecipientForm } from '@/components/family/recipient-form';
import { ChoiceCard, Stepper } from '@/components/family/wizard-parts';
import { ServiceIcon } from '@/components/service-icon';
import { FREQUENCY_LABELS, formatDate, formatDuration, formatPrice, initials } from '@/lib/format';
import { fetchCategories, fetchProviders, type ProviderWithServices } from '@/lib/queries';
import { supabase } from '@/lib/supabase';
import type { CareRecipient, Frequency, ServiceCategory } from '@/lib/types';

const STEPS = ['Für wen?', 'Welche Hilfe?', 'Wann?', 'Wo?', 'Anbieter', 'Prüfen'];
const DURATIONS = [60, 90, 120, 150, 180, 240, 300, 360, 480];
const TIMES = Array.from({ length: 27 }, (_, i) => {
  const m = 7 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${m % 60 === 0 ? '00' : '30'}`;
});

function tomorrow() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function prefillFromParams(params: URLSearchParams) {
  const freq = params.get('haeufigkeit');
  const datum = params.get('datum');
  const von = params.get('von');
  const bis = params.get('bis');
  const validRange = !!von && !!bis && TIMES.includes(von) && TIMES.includes(bis) && bis > von;
  return {
    leistung: params.get('leistung'),
    frequency: freq && freq in FREQUENCY_LABELS ? (freq as Frequency) : 'once',
    date: datum && /^\d{4}-\d{2}-\d{2}$/.test(datum) && datum >= tomorrow() ? datum : tomorrow(),
    timeFrom: validRange ? von! : '09:00',
    timeTo: validRange ? bis! : '12:00',
    notes: (params.get('notiz') ?? '').slice(0, 1000),
  };
}

function Wizard() {
  const router = useRouter();
  const params = useSearchParams();
  const [prefill] = useState(() => prefillFromParams(params));
  const { session } = useAuth();
  const [step, setStep] = useState(0);
  const [recipients, setRecipients] = useState<CareRecipient[] | null>(null);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [providers, setProviders] = useState<ProviderWithServices[]>([]);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [recipientId, setRecipientId] = useState<string | null>(params.get('person'));
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<Frequency>(prefill.frequency);
  const [date, setDate] = useState(prefill.date);
  const [timeFrom, setTimeFrom] = useState(prefill.timeFrom);
  const [timeTo, setTimeTo] = useState(prefill.timeTo);
  const [duration, setDuration] = useState(120);
  const [notes, setNotes] = useState(prefill.notes);
  const [providerId, setProviderId] = useState<string | null>(params.get('anbieter'));
  const [autoMatch, setAutoMatch] = useState(false);

  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    (async () => {
      try {
        const [r, a, c, p] = await Promise.all([
          supabase.from('care_recipients').select(RECIPIENT_COLUMNS).order('created_at'),
          supabase.from('recipient_access').select('recipient_id, permission').eq('user_id', uid),
          fetchCategories(),
          fetchProviders(),
        ]);
        if (r.error || a.error) throw r.error ?? a.error;
        const managed = new Set((a.data ?? []).filter((x) => x.permission === 'manage').map((x) => x.recipient_id));
        setRecipients(((r.data ?? []) as CareRecipient[]).filter((x) => x.created_by === uid || managed.has(x.id)));
        setCategories(c);
        setProviders(p);
        const pre = prefill.leistung && c.find((x) => x.slug === prefill.leistung);
        if (pre) setCategoryId((cur) => cur ?? pre.id);
      } catch (e) {
        console.error('wizard load failed', e);
        setFailed(true);
      }
    })();
  }, [session?.user.id, prefill.leistung]);

  const recipient = recipients?.find((r) => r.id === recipientId);
  const category = categories.find((c) => c.id === categoryId);
  const matching = useMemo(
    () => providers.filter((p) => p.provider_services.some((s) => s.category_id === categoryId)),
    [providers, categoryId]
  );
  const provider = matching.find((p) => p.id === providerId);
  const service = provider?.provider_services.find((s) => s.category_id === categoryId);

  const canContinue = [
    !!recipient,
    !!category,
    !!date && timeTo > timeFrom && date >= new Date().toISOString().slice(0, 10),
    !!recipient,
    autoMatch || !!provider,
    true,
  ][step];

  const submitCareRequest = async () => {
    if (!recipient || !category) return;
    setSubmitting(true);
    const { data, error } = await supabase.rpc('create_care_request', {
      p_recipient: recipient.id,
      p_category: category.id,
      p_description: notes.trim(),
      p_preferred_date: date,
      p_time_from: timeFrom,
      p_time_to: timeTo,
      p_duration: duration,
      p_frequency: frequency,
      p_requirements: [],
      p_source: 'family_portal',
    });
    if (error || typeof data !== 'string') {
      console.error('care request failed', error);
      toast.error('Die Anfrage konnte nicht gesendet werden. Bitte versuchen Sie es erneut.');
      setSubmitting(false);
      return;
    }
    toast.success('Ihre Anfrage wurde an passende Anbieter gesendet.');
    router.replace(`/app/requests/${data}`);
  };

  const submit = async () => {
    if (autoMatch) return submitCareRequest();
    if (!recipient || !category || !provider) return;
    setSubmitting(true);
    const { data, error } = await supabase
      .from('bookings')
      .insert({
        recipient_id: recipient.id,
        organization_id: provider.id,
        category_id: category.id,
        frequency,
        preferred_date: date,
        time_from: timeFrom,
        time_to: timeTo,
        duration_minutes: duration,
        notes: notes.trim(),
      })
      .select('id')
      .maybeSingle();
    if (error || !data) {
      console.error('booking failed', error);
      toast.error('Die Anfrage konnte nicht gesendet werden. Bitte versuchen Sie es erneut.');
      setSubmitting(false);
      return;
    }
    toast.success('Ihre Anfrage wurde gesendet.');
    router.replace(`/app/bookings/${data.id}`);
  };

  if (failed) return <ErrorNotice text="Die Daten für Ihre Anfrage konnten nicht geladen werden." />;
  if (recipients === null) return <LoadingBlock rows={3} />;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/app/bookings" className="inline-flex items-center gap-2 font-bold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Abbrechen
      </Link>
      <h1 className="mt-4 font-display text-3xl sm:text-4xl">Neue Anfrage</h1>
      <div className="mt-6"><Stepper steps={STEPS} current={step} /></div>

      <div key={step} className="mt-10 animate-fade-up">
        <h2 className="mb-6 font-display text-2xl">{['Für wen wird Hilfe benötigt?', 'Welche Unterstützung wird gebraucht?', 'Wann und wie oft?', 'Wo findet der Einsatz statt?', 'Welcher Anbieter soll helfen?', 'Alles richtig?'][step]}</h2>

        {step === 0 && (
          <div className="space-y-3">
            {recipients.map((r) => (
              <ChoiceCard key={r.id} selected={recipientId === r.id} onClick={() => setRecipientId(r.id)}>
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary font-bold text-primary">{initials(r.full_name)}</span>
                <span>
                  <span className="block text-lg font-bold">{r.full_name}</span>
                  <span className="text-muted-foreground">{r.postal_code} {r.city}</span>
                </span>
              </ChoiceCard>
            ))}
            {creating ? (
              <div className="rounded-2xl border bg-white p-5">
                <RecipientForm
                  submitLabel="Person anlegen"
                  onSaved={(r) => {
                    setRecipients((l) => [...(l ?? []), r]);
                    setRecipientId(r.id);
                    setCreating(false);
                  }}
                />
              </div>
            ) : (
              <button onClick={() => setCreating(true)} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 font-bold text-primary transition-colors hover:bg-accent">
                <Plus className="h-5 w-5" /> Neue Person anlegen
              </button>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {categories.map((c) => (
              <ChoiceCard key={c.id} selected={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><ServiceIcon name={c.icon} className="h-6 w-6" /></span>
                <span>
                  <span className="block font-bold">{c.name}</span>
                  <span className="text-sm text-muted-foreground">{c.description}</span>
                </span>
              </ChoiceCard>
            ))}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div>
              <Label className="text-base font-bold">Wie oft?</Label>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {(Object.keys(FREQUENCY_LABELS) as Frequency[]).map((f) => (
                  <ChoiceCard key={f} selected={frequency === f} onClick={() => setFrequency(f)} className="p-4">
                    <span className="font-bold">{FREQUENCY_LABELS[f]}</span>
                  </ChoiceCard>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="date" className="text-base font-bold">{frequency === 'once' ? 'Wunschtermin' : 'Erster Termin ab'}</Label>
                <Input id="date" type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label className="text-base font-bold">Dauer pro Einsatz</Label>
                <Select value={String(duration)} onValueChange={(v) => setDuration(Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{DURATIONS.map((d) => <SelectItem key={d} value={String(d)}>{formatDuration(d)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-base font-bold">Zeitfenster von</Label>
                <Select value={timeFrom} onValueChange={setTimeFrom}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{TIMES.map((t) => <SelectItem key={t} value={t}>{t} Uhr</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-base font-bold">bis</Label>
                <Select value={timeTo} onValueChange={setTimeTo}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{TIMES.filter((t) => t > timeFrom).map((t) => <SelectItem key={t} value={t}>{t} Uhr</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </div>
        )}

        {step === 3 && recipient && (
          <div className="space-y-5">
            <div className="flex items-start gap-4 rounded-2xl border bg-white p-5">
              <MapPin className="mt-1 h-6 w-6 text-primary" />
              <div className="flex-1">
                <p className="text-lg font-bold">{recipient.full_name}</p>
                <p className="text-lg">{recipient.street}, {recipient.postal_code} {recipient.city}</p>
                <p className="mt-2 text-sm text-muted-foreground">Die Adresse sieht nur der Anbieter, an den Sie die Anfrage senden.</p>
              </div>
              <Link href={`/app/family/${recipient.id}`} className="font-bold text-primary hover:underline">Ändern</Link>
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes" className="text-base font-bold">Was sollte der Anbieter noch wissen? (optional)</Label>
              <Textarea id="notes" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="z. B. Bitte Fenster putzen und Betten beziehen. Schlüssel liegt bei der Nachbarin." />
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <ChoiceCard selected={autoMatch} onClick={() => { setAutoMatch(true); setProviderId(null); }}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Sparkles className="h-6 w-6" /></span>
              <span className="min-w-0">
                <span className="block text-lg font-bold">Passenden Anbieter für mich finden</span>
                <span className="block text-muted-foreground">Wir senden Ihre Anfrage an bis zu 5 geprüfte Anbieter in Ihrer Nähe. Der erste, der zusagt, übernimmt. Name und Adresse sieht nur dieser Anbieter.</span>
              </span>
            </ChoiceCard>
            {matching.length === 0 ? (
              <EmptyState icon={Store} title="Noch kein Anbieter direkt wählbar" text="Für diese Leistung ist gerade kein Anbieter direkt buchbar. Lassen Sie uns einen passenden Anbieter für Sie suchen." />
            ) : (
              <>
                <p className="pt-3 font-bold text-muted-foreground">Oder selbst einen Anbieter wählen</p>
                {matching.map((p) => {
                  const s = p.provider_services.find((x) => x.category_id === categoryId);
                  return (
                    <ChoiceCard key={p.id} selected={!autoMatch && providerId === p.id} onClick={() => { setAutoMatch(false); setProviderId(p.id); }}>
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-secondary font-display text-xl text-primary">{p.name[0]}</span>
                      <span className="min-w-0">
                        <span className="block text-lg font-bold">{p.name}</span>
                        <span className="block text-muted-foreground">{p.city}{p.service_area && ` · ${p.service_area}`}</span>
                        {s && <span className="mt-1 block font-bold text-primary">{formatPrice(Number(s.price_per_hour))} pro Stunde</span>}
                      </span>
                    </ChoiceCard>
                  );
                })}
              </>
            )}
          </div>
        )}

        {step === 5 && recipient && category && (autoMatch || provider) && (
          <dl className="divide-y rounded-3xl border bg-white">
            {[
              ['Für', recipient.full_name],
              ['Leistung', category.name],
              ['Häufigkeit', FREQUENCY_LABELS[frequency]],
              ['Termin', `${formatDate(date)}, zwischen ${timeFrom} und ${timeTo} Uhr`],
              ['Dauer', formatDuration(duration)],
              ['Ort', `${recipient.street}, ${recipient.postal_code} ${recipient.city}`],
              ['Anbieter', autoMatch || !provider ? 'Wird für Sie gesucht' : provider.name],
              ['Preis', service ? `${formatPrice(Number(service.price_per_hour))} / Std. · ca. ${formatPrice((Number(service.price_per_hour) * duration) / 60)} pro Einsatz` : 'Nennt Ihnen der Anbieter bei Zusage'],
              ...(notes.trim() ? [['Hinweise', notes.trim()]] : []),
            ].map(([k, v]) => (
              <div key={k} className="grid gap-1 px-6 py-4 sm:grid-cols-[10rem_1fr]">
                <dt className="font-bold text-muted-foreground">{k}</dt>
                <dd className="whitespace-pre-line text-lg">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="sticky bottom-24 mt-10 flex justify-between gap-3 rounded-2xl border bg-background/95 p-3 backdrop-blur lg:bottom-4">
        <Button variant="ghost" size="lg" onClick={() => setStep((s) => s - 1)} disabled={step === 0}>
          <ArrowLeft className="h-5 w-5" /> Zurück
        </Button>
        {step < STEPS.length - 1 ? (
          <Button size="lg" onClick={() => setStep((s) => s + 1)} disabled={!canContinue}>
            Weiter <ArrowRight className="h-5 w-5" />
          </Button>
        ) : (
          <Button size="lg" onClick={submit} disabled={submitting}>
            {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} Anfrage senden
          </Button>
        )}
      </div>
    </div>
  );
}

export default function NewBookingPage() {
  return (
    <Suspense>
      <Wizard />
    </Suspense>
  );
}
