'use client';

import { useEffect, useState } from 'react';
import { addDays, format } from 'date-fns';
import { CalendarDays, Check, CircleCheck as CheckCircle2, ClipboardList, MessageSquareText, Repeat, Sun, Sunset } from 'lucide-react';
import { AssistantBox } from '@/components/assistant/assistant-box';
import { ServiceIcon } from '@/components/service-icon';
import { useSenior } from '@/components/senior/senior-context';
import { SeniorButton, SeniorCard, SeniorError, SeniorLinkButton, SeniorLoading, SeniorPageTitle, seniorInput } from '@/components/senior/senior-ui';
import { useFeatureFlags } from '@/lib/feature-flags';
import { formatDate } from '@/lib/format';
import { fetchCategories } from '@/lib/queries';
import { supabase } from '@/lib/supabase';
import type { ServiceCategory } from '@/lib/types';
import { cn } from '@/lib/utils';

type Step = 'what' | 'when' | 'time' | 'often' | 'note' | 'check' | 'done';
type Slot = { key: string; label: string; from: string; to: string; icon: typeof Sun };

const SLOTS: Slot[] = [
  { key: 'am', label: 'Vormittags (9 bis 12 Uhr)', from: '09:00', to: '12:00', icon: Sun },
  { key: 'pm', label: 'Nachmittags (14 bis 17 Uhr)', from: '14:00', to: '17:00', icon: Sunset },
];

const iso = (d: Date) => format(d, 'yyyy-MM-dd');

function Choice({ selected, onClick, icon: Icon, children }: { selected: boolean; onClick: () => void; icon?: typeof Sun; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'flex min-h-[80px] w-full items-center gap-4 rounded-3xl border-[3px] px-6 py-4 text-left text-2xl font-bold transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40',
        selected ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/20 bg-white hover:border-primary'
      )}
    >
      {Icon && <Icon className="h-8 w-8 shrink-0" />}
      <span className="flex-1">{children}</span>
      {selected && <Check className="h-8 w-8 shrink-0" />}
    </button>
  );
}

export default function SeniorHelpPage() {
  const { self } = useSenior();
  const { isOn } = useFeatureFlags();
  const [categories, setCategories] = useState<ServiceCategory[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [step, setStep] = useState<Step>('what');
  const [freeText, setFreeText] = useState(false);
  const [category, setCategory] = useState<ServiceCategory | null>(null);
  const [date, setDate] = useState('');
  const [customDate, setCustomDate] = useState(false);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [weekly, setWeekly] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadCategories = () => {
    setFailed(false);
    fetchCategories()
      .then(setCategories)
      .catch((err) => {
        console.error('categories load failed', err);
        setFailed(true);
      });
  };

  useEffect(loadCategories, []);

  const today = new Date();
  const DAY_OPTIONS = [
    { label: 'Morgen', value: iso(addDays(today, 1)) },
    { label: 'In den nächsten Tagen', value: iso(addDays(today, 3)) },
    { label: 'Nächste Woche', value: iso(addDays(today, 7)) },
  ];

  const submit = async () => {
    if (!category || !date || !slot || weekly === null) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('create_care_request', {
      p_recipient: self.id,
      p_category: category.id,
      p_description: note.trim(),
      p_preferred_date: date,
      p_time_from: slot.from,
      p_time_to: slot.to,
      p_duration: 120,
      p_frequency: weekly ? 'weekly' : 'once',
      p_requirements: [],
      p_source: 'senior_portal',
    });
    setBusy(false);
    if (err) {
      console.error('senior request failed', err);
      setError(
        err.message === 'Rate limit'
          ? 'Sie haben heute schon sehr viele Anfragen gestellt. Bitte rufen Sie uns an.'
          : 'Die Anfrage konnte leider nicht gesendet werden. Bitte versuchen Sie es noch einmal.'
      );
      return;
    }
    setStep('done');
  };

  const restart = () => {
    setStep('what');
    setCategory(null);
    setDate('');
    setCustomDate(false);
    setSlot(null);
    setWeekly(null);
    setNote('');
    setFreeText(false);
  };

  if (failed) return <SeniorError text="Die Auswahl konnte nicht geladen werden." onRetry={loadCategories} />;
  if (!categories) return <SeniorLoading />;

  const back = (to: Step) => (
    <SeniorButton variant="outline" onClick={() => setStep(to)} className="w-full sm:w-auto">Zurück</SeniorButton>
  );

  if (step === 'done') {
    return (
      <div className="space-y-6 text-center">
        <CheckCircle2 className="mx-auto h-24 w-24 text-emerald-700" />
        <SeniorPageTitle title="Ihre Anfrage ist angekommen" text="Wir suchen jetzt einen passenden Helferdienst. Sobald jemand gefunden ist, sehen Sie das unter „Meine Anfragen“. Der Helferdienst ruft Sie wegen des Termins an." />
        <div className="grid gap-4 sm:grid-cols-2">
          <SeniorLinkButton href="/senior/anfragen" icon={ClipboardList}>Meine Anfragen</SeniorLinkButton>
          <SeniorButton variant="outline" onClick={restart}>Noch etwas anfragen</SeniorButton>
        </div>
      </div>
    );
  }

  const stepNo = ['what', 'when', 'time', 'often', 'note', 'check'].indexOf(step) + 1;

  return (
    <div>
      <p className="mb-2 text-lg font-bold text-foreground/70">Schritt {stepNo} von 6</p>
      <div className="mb-8 h-3 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${(stepNo / 6) * 100}%` }} />
      </div>

      {step === 'what' && (
        <div className="space-y-4">
          <SeniorPageTitle title="Wobei brauchen Sie Hilfe?" text="Tippen Sie auf eine Auswahl." />
          {categories.map((c) => (
            <Choice key={c.id} selected={category?.id === c.id} onClick={() => { setCategory(c); setStep('when'); }}>
              <span className="flex items-center gap-4">
                <ServiceIcon name={c.icon} className="h-8 w-8 shrink-0" /> {c.name}
              </span>
            </Choice>
          ))}
          {isOn('personal_assistant') && (
            <div className="pt-4">
              {freeText ? (
                <SeniorCard>
                  <AssistantBox
                    large
                    renderActions={(r) => {
                      const match = categories.find((c) => c.slug === r.category_slug);
                      if (r.intent !== 'request' || !match) {
                        return <p>Bitte wählen Sie oben eine Auswahl aus oder beschreiben Sie es etwas anders.</p>;
                      }
                      return (
                        <SeniorButton
                          className="w-full"
                          onClick={() => {
                            setCategory(match);
                            const minDate = iso(addDays(new Date(), 1));
                            if (r.preferred_date && r.preferred_date >= minDate) {
                              setDate(r.preferred_date);
                              setCustomDate(!DAY_OPTIONS.some((d) => d.value === r.preferred_date));
                            }
                            if (r.time_of_day) setSlot(r.time_of_day.from < '13:00' ? SLOTS[0] : SLOTS[1]);
                            if (r.frequency !== 'once') setWeekly(true);
                            setStep('when');
                          }}
                        >
                          Ja, „{match.name}“ – weiter
                        </SeniorButton>
                      );
                    }}
                  />
                </SeniorCard>
              ) : (
                <SeniorButton variant="outline" icon={MessageSquareText} className="w-full" onClick={() => setFreeText(true)}>
                  In eigenen Worten beschreiben
                </SeniorButton>
              )}
            </div>
          )}
        </div>
      )}

      {step === 'when' && (
        <div className="space-y-4">
          <SeniorPageTitle title="Wann soll die Hilfe kommen?" />
          {DAY_OPTIONS.map((d) => (
            <Choice key={d.label} icon={CalendarDays} selected={!customDate && date === d.value} onClick={() => { setCustomDate(false); setDate(d.value); setStep('time'); }}>
              {d.label}
              <span className="block text-lg font-normal opacity-80">ab {formatDate(d.value, 'EEEE, d. MMMM')}</span>
            </Choice>
          ))}
          <Choice icon={CalendarDays} selected={customDate} onClick={() => setCustomDate(true)}>Anderer Tag</Choice>
          {customDate && (
            <SeniorCard className="space-y-4">
              <label htmlFor="custom-date" className="block text-xl font-bold">Datum wählen</label>
              <input id="custom-date" type="date" className={seniorInput} min={iso(addDays(today, 1))} max={iso(addDays(today, 365))} value={date} onChange={(e) => setDate(e.target.value)} />
              <SeniorButton className="w-full" disabled={!date || date < iso(addDays(today, 1))} onClick={() => setStep('time')}>Weiter</SeniorButton>
            </SeniorCard>
          )}
          <div className="pt-2">{back('what')}</div>
        </div>
      )}

      {step === 'time' && (
        <div className="space-y-4">
          <SeniorPageTitle title="Zu welcher Tageszeit?" />
          {SLOTS.map((s) => (
            <Choice key={s.key} icon={s.icon} selected={slot?.key === s.key} onClick={() => { setSlot(s); setStep('often'); }}>{s.label}</Choice>
          ))}
          <div className="pt-2">{back('when')}</div>
        </div>
      )}

      {step === 'often' && (
        <div className="space-y-4">
          <SeniorPageTitle title="Wie oft?" />
          <Choice icon={Check} selected={weekly === false} onClick={() => { setWeekly(false); setStep('note'); }}>Nur einmal</Choice>
          <Choice icon={Repeat} selected={weekly === true} onClick={() => { setWeekly(true); setStep('note'); }}>Jede Woche</Choice>
          <div className="pt-2">{back('time')}</div>
        </div>
      )}

      {step === 'note' && (
        <div className="space-y-4">
          <SeniorPageTitle title="Möchten Sie noch etwas sagen?" text="Das ist freiwillig. Zum Beispiel: „Bitte zweimal klingeln.“" />
          <textarea rows={4} maxLength={1000} className={seniorInput} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Ihre Nachricht" />
          <p className="text-lg text-foreground/70">Bitte schreiben Sie hier keine Angaben zu Krankheiten oder Medikamenten.</p>
          <div className="flex flex-col-reverse gap-4 sm:flex-row">
            {back('often')}
            <SeniorButton className="flex-1" onClick={() => setStep('check')}>{note.trim() ? 'Weiter' : 'Weiter ohne Nachricht'}</SeniorButton>
          </div>
        </div>
      )}

      {step === 'check' && category && slot && (
        <div className="space-y-6">
          <SeniorPageTitle title="Ist alles richtig?" />
          <SeniorCard className="space-y-4 text-xl">
            <p><span className="font-bold">Hilfe:</span> {category.name}</p>
            <p><span className="font-bold">Ab:</span> {formatDate(date, 'EEEE, d. MMMM yyyy')}</p>
            <p><span className="font-bold">Zeit:</span> {slot.label}</p>
            <p><span className="font-bold">Wie oft:</span> {weekly ? 'Jede Woche' : 'Nur einmal'}</p>
            {note.trim() && <p><span className="font-bold">Nachricht:</span> {note.trim()}</p>}
            <p><span className="font-bold">Adresse:</span> {self.street}, {self.postal_code} {self.city}</p>
          </SeniorCard>
          {error && <SeniorError text={error} />}
          <div className="flex flex-col-reverse gap-4 sm:flex-row">
            {back('note')}
            <SeniorButton className="flex-1" busy={busy} icon={Check} onClick={submit}>Ja, Anfrage senden</SeniorButton>
          </div>
        </div>
      )}
    </div>
  );
}
