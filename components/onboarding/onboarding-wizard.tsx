'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  HandHeart,
  HandHelping,
  Loader2,
  MapPin,
  Save,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Stepper } from '@/components/family/wizard-parts';
import { EMPTY_ONBOARDING_VALUES, type OnboardingRole, type OnboardingValues } from '@/lib/onboarding';
import { cn } from '@/lib/utils';
import { HelperOnboardingWizard } from '@/components/onboarding/helper-onboarding-wizard';

export type { OnboardingRole, OnboardingValues } from '@/lib/onboarding';

export type OnboardingWizardProps = {
  role: OnboardingRole;
  initialValues: OnboardingValues;
  savedStep: number;
  saving: boolean;
  onSave: (values: OnboardingValues, step: number) => Promise<void>;
  onComplete: (values: OnboardingValues) => Promise<void>;
  onContinue: () => void;
};

const ROLE_COPY: Record<OnboardingRole, { title: string; intro: string; icon: typeof HandHeart }> = {
  senior: {
    title: 'Hilfe für mich organisieren',
    intro: 'Mit ein paar Angaben können passende Alltagshilfen in Ihrer Nähe gefunden werden.',
    icon: HandHeart,
  },
  family: {
    title: 'Hilfe für Angehörige organisieren',
    intro: 'Wir richten Ihren Zugang ein. Angaben zur Person, für die Sie Hilfe suchen, sind freiwillig.',
    icon: Users,
  },
  helper: {
    title: 'Als Helfer oder Helferin starten',
    intro: 'Wir richten Ihr Profil ein. Wenn Sie zu einem Anbieterteam gehören, können Sie dessen Code ergänzen.',
    icon: HandHelping,
  },
  provider: {
    title: 'Anbieterprofil vorbereiten',
    intro: 'Erfassen Sie Ihre Kontaktdaten und die wichtigsten Informationen zu Ihrem Dienst.',
    icon: Building2,
  },
};

const roleSteps: Record<OnboardingRole, string[]> = {
  senior: ['Kontakt', 'Einsatzort', 'Überblick'],
  family: ['Kontakt', 'Für wen?', 'Überblick'],
  helper: ['Kontakt', 'Team-Code', 'Überblick'],
  provider: ['Kontakt', 'Dienstprofil', 'Überblick'],
};

function FieldFrame({
  id,
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={id} className="text-base font-bold">
        {label}
        {required && <span className="ml-1 text-primary" aria-hidden="true">*</span>}
        {required && <span className="sr-only"> (Pflichtfeld)</span>}
      </Label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-sm leading-relaxed text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm font-semibold text-destructive" role="alert">{error}</p>}
    </div>
  );
}

function StandardOnboardingWizard({
  role,
  initialValues,
  savedStep,
  saving,
  onSave,
  onComplete,
  onContinue,
}: OnboardingWizardProps) {
  const steps = roleSteps[role];
  const copy = ROLE_COPY[role];
  const RoleIcon = copy.icon;
  const [values, setValues] = useState<OnboardingValues>(() => ({ ...EMPTY_ONBOARDING_VALUES, ...initialValues }));
  const [stepOverride, setStepOverride] = useState<number | null>(null);
  const step = stepOverride ?? Math.min(2, Math.max(0, savedStep));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveBusy, setSaveBusy] = useState(false);
  const [completeBusy, setCompleteBusy] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [callbackError, setCallbackError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [joinCodeSkipped, setJoinCodeSkipped] = useState(false);

  const busy = saving || saveBusy || completeBusy;
  const progress = useMemo(() => Math.round(((step + 1) / steps.length) * 100), [step, steps.length]);

  const update = (key: keyof OnboardingValues, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setSaveNotice('');
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    if (key === 'joinCode' && value.trim()) setJoinCodeSkipped(false);
  };

  const validateStep = () => {
    const nextErrors: Record<string, string> = {};
    if (step === 0) {
      if (values.fullName.trim().length < 2) nextErrors.fullName = 'Bitte geben Sie Ihren Namen ein.';
      if (values.phone.replace(/\D/g, '').length < 6) nextErrors.phone = 'Bitte prüfen Sie Ihre Telefonnummer.';
    }
    if (step === 1 && role === 'senior') {
      if (!values.postalCode.trim()) nextErrors.postalCode = 'Bitte geben Sie Ihre Postleitzahl ein.';
      else if (!/^\d{5}$/.test(values.postalCode.trim())) nextErrors.postalCode = 'Eine deutsche Postleitzahl hat fünf Ziffern.';
      if (!values.city.trim()) nextErrors.city = 'Bitte geben Sie Ihren Wohnort ein.';
    }
    if (step === 1 && role === 'family' && Boolean(values.recipientName.trim()) !== Boolean(values.recipientCity.trim())) {
      if (!values.recipientName.trim()) nextErrors.recipientName = 'Bitte ergänzen Sie den Namen oder löschen Sie den Ort.';
      if (!values.recipientCity.trim()) nextErrors.recipientCity = 'Bitte ergänzen Sie den Ort oder löschen Sie den Namen.';
    }
    if (step === 1 && role === 'helper' && values.joinCode.trim() && !/^[a-z0-9-]{4,20}$/i.test(values.joinCode.trim())) {
      nextErrors.joinCode = 'Der Team-Code muss 4 bis 20 Buchstaben, Ziffern oder Bindestriche enthalten.';
    }
    if (step === 1 && role === 'provider') {
      if (values.providerName.trim().length < 2) nextErrors.providerName = 'Bitte geben Sie den Namen Ihres Dienstes ein.';
      if (!values.providerCity.trim()) nextErrors.providerCity = 'Bitte geben Sie den Ort Ihres Dienstes ein.';
      if (values.providerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.providerEmail.trim())) {
        nextErrors.providerEmail = 'Bitte prüfen Sie die E-Mail-Adresse.';
      }
      if (values.providerPostalCode.trim() && !/^\d{5}$/.test(values.providerPostalCode.trim())) {
        nextErrors.providerPostalCode = 'Eine deutsche Postleitzahl hat fünf Ziffern.';
      }
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const goForward = async () => {
    if (!validateStep()) return;
    setCallbackError('');
    setSaveNotice('');
    const nextStep = Math.min(2, step + 1);
    setSaveBusy(true);
    try {
      await onSave(values, nextStep);
      setStepOverride(nextStep);
    } catch {
      setCallbackError('Speichern war gerade nicht möglich. Bitte versuchen Sie es erneut.');
    } finally {
      setSaveBusy(false);
    }
  };

  const saveAndResume = async () => {
    setCallbackError('');
    setSaveNotice('');
    setSaveBusy(true);
    try {
      await onSave(values, step);
      setSaveNotice('Zwischenstand gespeichert. Bei Ihrer nächsten Anmeldung können Sie hier fortfahren.');
    } catch {
      setCallbackError('Speichern war gerade nicht möglich. Bitte versuchen Sie es erneut.');
    } finally {
      setSaveBusy(false);
    }
  };

  const skipJoinCode = async () => {
    update('joinCode', '');
    setJoinCodeSkipped(true);
    setErrors({});
    setCallbackError('');
    setSaveBusy(true);
    try {
      await onSave({ ...values, joinCode: '' }, 2);
      setStepOverride(2);
    } catch {
      setCallbackError('Speichern war gerade nicht möglich. Bitte versuchen Sie es erneut.');
    } finally {
      setSaveBusy(false);
    }
  };

  const finish = async () => {
    setCallbackError('');
    setCompleteBusy(true);
    try {
      await onComplete(values);
      setCompleted(true);
    } catch {
      setCallbackError('Wir konnten die Einrichtung noch nicht abschließen. Bitte versuchen Sie es erneut.');
    } finally {
      setCompleteBusy(false);
    }
  };

  const renderInput = (
    id: keyof OnboardingValues,
    label: string,
    options: {
      required?: boolean;
      type?: string;
      autoComplete?: string;
      placeholder?: string;
      hint?: string;
      maxLength?: number;
      className?: string;
    } = {},
  ) => (
    <FieldFrame
      id={id}
      label={label}
      hint={options.hint}
      error={errors[id]}
      required={options.required}
      className={options.className}
    >
      <Input
        id={id}
        name={id}
        type={options.type ?? 'text'}
        autoComplete={options.autoComplete}
        placeholder={options.placeholder}
        maxLength={options.maxLength ?? 160}
        value={values[id]}
        onChange={(event) => update(id, event.target.value)}
        aria-describedby={[options.hint ? `${id}-hint` : '', errors[id] ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}
        aria-invalid={Boolean(errors[id])}
        required={options.required}
      />
    </FieldFrame>
  );

  const reviewRows = useMemo(() => {
    const rows: { label: string; value: string }[] = [
      { label: 'Name', value: values.fullName },
      { label: 'Telefon', value: values.phone },
    ];
    if (role === 'senior') {
      rows.push({ label: 'Einsatzort', value: [values.street, values.postalCode, values.city].filter(Boolean).join(', ') });
    } else if (role === 'family') {
      rows.push({ label: 'Person, für die Sie Hilfe organisieren', value: [values.recipientName, values.recipientCity].filter(Boolean).join(' · ') });
    } else if (role === 'helper') {
      rows.push({ label: 'Team-Code', value: joinCodeSkipped ? 'Ohne Team-Code' : values.joinCode || 'Nicht angegeben' });
    } else {
      rows.push(
        { label: 'Dienst', value: values.providerName },
        { label: 'Ort', value: [values.providerPostalCode, values.providerCity].filter(Boolean).join(' ') },
        { label: 'Einsatzgebiet', value: values.providerServiceArea },
        { label: 'Telefon des Dienstes', value: values.providerPhone },
        { label: 'E-Mail für Anfragen', value: values.providerEmail },
        { label: 'Kurzbeschreibung', value: values.providerDescription },
      );
    }
    return rows;
  }, [joinCodeSkipped, role, values]);

  if (completed) {
    return (
      <section className="mx-auto w-full max-w-3xl rounded-[2rem] border border-border bg-card p-6 shadow-sm sm:p-10" aria-live="polite">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-primary">
          <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
        </div>
        <p className="mt-7 text-sm font-bold uppercase tracking-[0.14em] text-primary">Einrichtung abgeschlossen</p>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl">Gut, das ist erledigt.</h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground">
          Ihre Angaben wurden übermittelt. Sie können nun mit Alltagsnah weitermachen.
        </p>
        {role === 'provider' && (
          <div className="mt-7 flex gap-4 rounded-2xl border border-primary/20 bg-accent/70 p-5">
            <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
            <p className="leading-relaxed">
              Ihr Anbieterprofil enthält selbst gemachte Angaben und wartet noch auf die Prüfung durch das Alltagsnah-Plattformteam.
            </p>
          </div>
        )}
        <Button type="button" onClick={onContinue} size="lg" className="mt-8 w-full sm:w-auto">
          Zu meinem Bereich
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-3xl overflow-hidden rounded-[2rem] border border-border bg-card shadow-sm">
      <header className="border-b border-border bg-secondary/70 px-5 py-7 sm:px-9 sm:py-9">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-primary sm:h-14 sm:w-14">
            <RoleIcon className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.14em] text-primary">Alltagsnah · Einrichtung</p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl">{copy.title}</h1>
            <p className="mt-2 max-w-xl leading-relaxed text-muted-foreground">{copy.intro}</p>
          </div>
        </div>
        <div className="mt-7" aria-label="Fortschritt der Einrichtung">
          <Stepper steps={steps} current={step} />
          <div
            className="sr-only"
            role="progressbar"
            aria-label="Fortschritt"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-valuetext={`${progress} Prozent`}
          >
            {progress} %
          </div>
        </div>
      </header>

      <div className="px-5 py-7 sm:px-9 sm:py-9">
        {step === 0 && (
          <div className="animate-fade-up">
            <div className="mb-6">
              <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">Schritt 1 von 3</p>
              <h2 className="mt-2 font-display text-2xl">Wie erreichen wir Sie?</h2>
              <p className="mt-2 text-muted-foreground">Diese Angaben gehören zu Ihrem eigenen Zugang.</p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              {renderInput('fullName', 'Vor- und Nachname', { required: true, autoComplete: 'name', placeholder: 'Ihr Name', maxLength: 120 })}
              {renderInput('phone', 'Telefonnummer', { required: true, type: 'tel', autoComplete: 'tel', placeholder: 'Zum Beispiel 0151 23456789', hint: 'Am besten eine Nummer, unter der wir Sie gut erreichen.', maxLength: 40 })}
            </div>
          </div>
        )}

        {step === 1 && role === 'senior' && (
          <div className="animate-fade-up">
            <div className="mb-6 flex gap-3">
              <MapPin className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">Schritt 2 von 3</p>
                <h2 className="mt-1 font-display text-2xl">Wo suchen Sie Unterstützung?</h2>
                <p className="mt-2 text-muted-foreground">So können wir nach Alltagshilfen in Ihrer Nähe suchen.</p>
              </div>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              {renderInput('street', 'Straße und Hausnummer', { autoComplete: 'street-address', placeholder: 'Zum Beispiel Lindenweg 12', className: 'sm:col-span-2', maxLength: 160 })}
              {renderInput('postalCode', 'Postleitzahl', { required: true, autoComplete: 'postal-code', placeholder: '48431', maxLength: 5 })}
              {renderInput('city', 'Ort', { required: true, autoComplete: 'address-level2', placeholder: 'Rheine', maxLength: 80 })}
            </div>
          </div>
        )}

        {step === 1 && role === 'family' && (
          <div className="animate-fade-up">
            <div className="mb-6">
              <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">Schritt 2 von 3 · freiwillig</p>
              <h2 className="mt-2 font-display text-2xl">Für wen organisieren Sie Hilfe?</h2>
              <p className="mt-2 max-w-xl leading-relaxed text-muted-foreground">
                Sie können diese Angaben jetzt machen oder später ergänzen. Ihr eigener Zugang bleibt davon unabhängig.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              {renderInput('recipientName', 'Name der Person', { autoComplete: 'off', placeholder: 'Optional', maxLength: 120 })}
              {renderInput('recipientCity', 'Ort der Person', { autoComplete: 'off', placeholder: 'Optional', maxLength: 80 })}
            </div>
          </div>
        )}

        {step === 1 && role === 'helper' && (
          <div className="animate-fade-up">
            <div className="mb-6">
              <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">Schritt 2 von 3 · freiwillig</p>
              <h2 className="mt-2 font-display text-2xl">Gehören Sie zu einem Anbieterteam?</h2>
              <p className="mt-2 max-w-xl leading-relaxed text-muted-foreground">
                Mit einem Team-Code können Sie die Zugehörigkeit angeben. Sie können auch ohne Code fortfahren.
              </p>
            </div>
            <div className="max-w-lg">
              {renderInput('joinCode', 'Team-Code', { placeholder: 'Code eingeben', hint: 'Wenn Sie keinen Code haben, lassen Sie das Feld einfach leer.', maxLength: 20 })}
              <button
                type="button"
                onClick={skipJoinCode}
                disabled={busy}
                className="mt-5 inline-flex min-h-14 items-center rounded-lg px-1 font-bold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Ich habe keinen Team-Code
              </button>
            </div>
          </div>
        )}

        {step === 1 && role === 'provider' && (
          <div className="animate-fade-up">
            <div className="mb-6">
              <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">Schritt 2 von 3</p>
              <h2 className="mt-2 font-display text-2xl">Was sollten Familien über Ihren Dienst wissen?</h2>
              <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">
                Die Angaben sind selbst gemacht und werden vom Alltagsnah-Plattformteam geprüft, bevor Ihr Profil öffentlich erscheint.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              {renderInput('providerName', 'Name des Dienstes', { required: true, placeholder: 'Zum Beispiel Alltagshilfe Sonnenschein', className: 'sm:col-span-2', maxLength: 120 })}
              {renderInput('providerPostalCode', 'Postleitzahl', { autoComplete: 'postal-code', placeholder: '48431', maxLength: 5 })}
              {renderInput('providerCity', 'Ort', { required: true, autoComplete: 'address-level2', placeholder: 'Rheine', maxLength: 80 })}
              {renderInput('providerServiceArea', 'Einsatzgebiet', { placeholder: 'Zum Beispiel Rheine und Umgebung', className: 'sm:col-span-2', maxLength: 300 })}
              {renderInput('providerPhone', 'Telefon des Dienstes', { type: 'tel', autoComplete: 'tel', placeholder: 'Optional', maxLength: 40 })}
              {renderInput('providerEmail', 'E-Mail für Anfragen', { type: 'email', autoComplete: 'email', placeholder: 'Optional', maxLength: 200 })}
              <FieldFrame id="providerDescription" label="Kurzbeschreibung" hint="Was bieten Sie an? Bitte nennen Sie nur Informationen, die Familien bei der Orientierung helfen." className="sm:col-span-2">
                <Textarea
                  id="providerDescription"
                  name="providerDescription"
                  maxLength={1200}
                  rows={4}
                  placeholder="Beschreiben Sie Ihren Dienst in wenigen Sätzen."
                  value={values.providerDescription}
                  onChange={(event) => update('providerDescription', event.target.value)}
                  aria-describedby="providerDescription-hint"
                  aria-invalid={false}
                />
              </FieldFrame>
            </div>
            <div className="mt-6 flex gap-3 rounded-2xl border border-primary/20 bg-accent/60 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <p className="text-sm leading-relaxed">
                Anbieterangaben sind zunächst selbst gemeldet und warten noch auf die Prüfung durch das Plattformteam. Bitte geben Sie hier keine Steuer-, Bank- oder Ausweisnummern ein. Falls Nachweise benötigt werden, werden sie getrennt und nach rechtlicher Prüfung angefragt.
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="animate-fade-up">
            <div className="mb-6">
              <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">Schritt 3 von 3</p>
              <h2 className="mt-2 font-display text-2xl">Bitte prüfen Sie Ihre Angaben</h2>
              <p className="mt-2 text-muted-foreground">Sie können über „Zurück“ noch etwas ändern.</p>
            </div>
            <dl className="divide-y divide-border rounded-2xl border border-border bg-background px-5">
              {reviewRows.map((row) => (
                <div key={row.label} className="grid gap-1 py-4 sm:grid-cols-[minmax(11rem,0.8fr)_1.2fr] sm:gap-5">
                  <dt className="text-sm font-bold text-muted-foreground">{row.label}</dt>
                  <dd className={cn('break-words font-medium', row.value ? 'text-foreground' : 'text-muted-foreground')}>
                    {row.value || 'Noch nicht angegeben'}
                  </dd>
                </div>
              ))}
            </dl>
            {role === 'provider' && (
              <div className="mt-5 flex gap-3 rounded-2xl border border-primary/20 bg-accent/60 p-4">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-sm leading-relaxed">
                  Ihr Anbieterprofil basiert auf Ihren Angaben und wartet nach dem Absenden noch auf die Prüfung durch das Plattformteam. Diese Einrichtung verlangt keine Steuer-, Bank- oder Ausweisnummer.
                </p>
              </div>
            )}
          </div>
        )}

        {callbackError && (
          <p className="mt-6 rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 font-medium text-destructive" role="alert">
            {callbackError}
          </p>
        )}
        {saveNotice && <p className="mt-5 text-sm font-medium text-primary" role="status">{saveNotice}</p>}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            {step > 0 && (
              <Button type="button" variant="outline" onClick={() => { setCallbackError(''); setSaveNotice(''); setStepOverride((current) => Math.max(0, (current ?? step) - 1)); }} disabled={busy} className="min-h-14">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Zurück
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={saveAndResume} disabled={busy} aria-label="Zwischenstand speichern und später fortfahren" className="min-h-14">
              {saveBusy || (saving && !completeBusy) ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
              Zwischenstand speichern
            </Button>
          </div>
          {step < 2 ? (
            <Button type="button" onClick={goForward} disabled={busy} size="lg" className="min-h-14 w-full sm:w-auto">
              Weiter
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button type="button" onClick={finish} disabled={busy} size="lg" className="min-h-14 w-full sm:w-auto">
              {completeBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
              Einrichtung abschließen
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

export function OnboardingWizard(props: OnboardingWizardProps) {
  if (props.role === 'helper') return <HelperOnboardingWizard {...props} />;
  return <StandardOnboardingWizard {...props} />;
}

export default OnboardingWizard;
