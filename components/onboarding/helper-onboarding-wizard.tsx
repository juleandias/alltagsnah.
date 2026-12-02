'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, Check, CheckCircle2, HandHelping, Loader2, MapPin, Save, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Stepper } from '@/components/family/wizard-parts';
import { HelperDocumentChecklist } from '@/components/helper/helper-document-checklist';
import {
  HELPER_ONBOARDING_STEPS,
  HELPER_STATUS_OPTIONS,
  WEEK_DAYS,
  helperMissingFields,
  helperStepErrors,
  helperStatusLabel,
  selectedHelperCategories,
  selectedHelperDays,
} from '@/lib/helper-onboarding';
import { EMPTY_ONBOARDING_VALUES, type OnboardingValues } from '@/lib/onboarding';
import type { OnboardingWizardProps } from '@/components/onboarding/onboarding-wizard';
import type { ServiceCategory } from '@/lib/types';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

export function HelperOnboardingWizard({
  initialValues,
  savedStep,
  saving,
  onSave,
  onComplete,
  onContinue,
}: OnboardingWizardProps) {
  const [values, setValues] = useState<OnboardingValues>(() => ({ ...EMPTY_ONBOARDING_VALUES, ...initialValues }));
  const [categories, setCategories] = useState<ServiceCategory[] | null>(null);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [stepOverride, setStepOverride] = useState<number | null>(null);
  const step = stepOverride ?? Math.min(10, Math.max(0, savedStep));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveBusy, setSaveBusy] = useState(false);
  const [completeBusy, setCompleteBusy] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [callbackError, setCallbackError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const busy = saving || saveBusy || completeBusy;
  const progress = Math.round(((step + 1) / HELPER_ONBOARDING_STEPS.length) * 100);
  const selectedCategories = selectedHelperCategories(values.serviceCategoryIds);
  const selectedDays = selectedHelperDays(values.availabilityDays);

  useEffect(() => {
    if (step !== 3 || categories !== null) return;
    let active = true;
    void supabase
      .from('service_categories')
      .select('id, slug, name, description, icon, sort_order')
      .order('sort_order')
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error('helper service categories load failed', error);
          setCategoriesFailed(true);
          setCategories([]);
          return;
        }
        setCategories((data ?? []) as ServiceCategory[]);
      });
    return () => { active = false; };
  }, [step, categories]);

  const update = (key: keyof OnboardingValues, value: string) => {
    setValues((current) => ({
      ...current,
      [key]: value,
      ...(key === 'professionalStatus' && value !== 'provider_employee' ? { joinCode: '' } : {}),
    }));
    setSaveNotice('');
    setCallbackError('');
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const toggleListValue = (key: 'serviceCategoryIds' | 'availabilityDays', value: string) => {
    const current = key === 'serviceCategoryIds' ? selectedCategories : selectedDays;
    const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
    update(key, next.join(','));
  };

  const validateStep = () => {
    const nextErrors = helperStepErrors(values, step);
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const goForward = async () => {
    if (!validateStep()) return;
    setCallbackError('');
    setSaveNotice('');
    const nextStep = Math.min(10, step + 1);
    setSaveBusy(true);
    try {
      await onSave(values, nextStep);
      setStepOverride(nextStep);
    } catch (error) {
      console.error('helper onboarding save failed', error);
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
    } catch (error) {
      console.error('helper onboarding draft save failed', error);
      setCallbackError('Speichern war gerade nicht möglich. Bitte prüfen Sie Ihre Eingaben.');
    } finally {
      setSaveBusy(false);
    }
  };

  const finish = async () => {
    const missing = helperMissingFields(values);
    if (missing.length > 0) {
      const allErrors = [0, 1, 2, 3, 6, 7, 8].reduce(
        (result, index) => ({ ...result, ...helperStepErrors(values, index) }),
        {} as Record<string, string>,
      );
      setErrors(allErrors);
      const firstInvalid = [0, 1, 2, 3, 6, 7, 8].find((index) => Object.keys(helperStepErrors(values, index)).length > 0);
      setStepOverride(firstInvalid ?? 0);
      setCallbackError('Bitte ergänzen Sie zuerst die fehlenden Angaben.');
      return;
    }
    setCallbackError('');
    setCompleteBusy(true);
    try {
      await onComplete(values);
      setCompleted(true);
    } catch (error) {
      console.error('helper onboarding completion failed', error);
      setCallbackError('Wir konnten Ihre Angaben noch nicht absenden. Bitte prüfen Sie die Pflichtfelder und versuchen Sie es erneut.');
    } finally {
      setCompleteBusy(false);
    }
  };

  const renderInput = (
    id: keyof OnboardingValues,
    label: string,
    options: { required?: boolean; type?: string; placeholder?: string; hint?: string; maxLength?: number; min?: string; max?: string; step?: string } = {},
  ) => (
    <Field id={id} label={label} required={options.required} error={errors[id]} hint={options.hint}>
      <Input
        id={id}
        name={id}
        type={options.type ?? 'text'}
        placeholder={options.placeholder}
        maxLength={options.maxLength ?? 160}
        min={options.min}
        max={options.max}
        step={options.step}
        value={values[id]}
        onChange={(event) => update(id, event.target.value)}
        aria-invalid={Boolean(errors[id])}
        required={options.required}
      />
    </Field>
  );

  const profileRows = [
    { label: 'Name', value: values.fullName || 'Noch nicht angegeben' },
    { label: 'Berufsstatus', value: helperStatusLabel(values.professionalStatus) },
    { label: 'Betrieb oder Tätigkeit', value: businessSummary(values) },
    { label: 'Leistungen', value: categories?.filter((item) => selectedCategories.includes(item.id)).map((item) => item.name).join(', ') || 'Noch nicht ausgewählt' },
    { label: 'Einsatzgebiet', value: [values.serviceCity, values.servicePostalCode].filter(Boolean).join(' · ') || 'Noch nicht angegeben' },
    { label: 'Verfügbarkeit', value: WEEK_DAYS.filter((day) => selectedDays.includes(day.value)).map((day) => day.label).join(', ') || 'Noch nicht angegeben' },
    { label: 'Preis', value: values.professionalStatus === 'volunteer' ? 'Ehrenamtlich' : values.hourlyRate ? `${values.hourlyRate} €/Stunde` : 'Noch nicht angegeben' },
  ];

  if (completed) {
    return (
      <section className="mx-auto w-full max-w-3xl rounded-[2rem] border bg-card p-6 shadow-sm sm:p-10" aria-live="polite">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800">
          <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
        </span>
        <p className="mt-7 text-sm font-bold uppercase tracking-[0.14em] text-primary">Angaben übermittelt</p>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl">Ihr Profil wartet auf die Prüfung.</h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground">
          Ihr Profil wird erst nach der Prüfung durch das Plattformteam öffentlich angezeigt. Nicht bestätigte Qualifikationen oder Versicherungsangaben werden nicht als geprüft dargestellt.
        </p>
        <Button type="button" onClick={onContinue} size="lg" className="mt-8 min-h-14">
          Zu meinem Bereich <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-4xl overflow-hidden rounded-[2rem] border border-border bg-card shadow-sm">
      <header className="border-b border-border bg-secondary/70 px-5 py-7 sm:px-9 sm:py-9">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-primary sm:h-14 sm:w-14">
            <HandHelping className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.14em] text-primary">Alltagsnah · Helferprofil</p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl">Als Helfer oder Helferin starten</h1>
            <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">
              In elf Schritten erfassen Sie Ihr Profil. Sie können jederzeit speichern und später fortfahren.
            </p>
          </div>
        </div>
        <div className="mt-7" aria-label="Fortschritt der Einrichtung">
          <Stepper steps={[...HELPER_ONBOARDING_STEPS]} current={step} />
          <div className="sr-only" role="progressbar" aria-label="Fortschritt" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-valuetext={`${progress} Prozent`}>
            {progress} %
          </div>
        </div>
      </header>

      <div className="px-5 py-7 sm:px-9 sm:py-9">
        <div className="mb-6">
          <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">Schritt {step + 1} von 11</p>
          <h2 className="mt-2 font-display text-2xl">{HELPER_ONBOARDING_STEPS[step]}</h2>
        </div>

        {step === 0 && (
          <div className="animate-fade-up">
            <p className="mb-5 text-muted-foreground">Diese Angaben gehören zu Ihrem persönlichen Zugang.</p>
            <div className="grid gap-5 sm:grid-cols-2">
              {renderInput('fullName', 'Vor- und Nachname', { required: true, placeholder: 'Ihr Name', maxLength: 120 })}
              {renderInput('phone', 'Telefonnummer', { required: true, type: 'tel', placeholder: 'Zum Beispiel 0151 23456789', hint: 'Eine Nummer, unter der wir Sie erreichen können.', maxLength: 40 })}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-3 animate-fade-up">
            <p className="mb-5 text-muted-foreground">* Pflichtfeld · Wählen Sie die Beschreibung, die Ihrer aktuellen Tätigkeit am nächsten kommt.</p>
            {HELPER_STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => update('professionalStatus', option.value)}
                aria-pressed={values.professionalStatus === option.value}
                className={cn(
                  'flex min-h-14 w-full items-center justify-between rounded-2xl border-2 px-4 py-4 text-left font-bold transition-colors',
                  values.professionalStatus === option.value ? 'border-primary bg-accent' : 'border-border bg-white hover:border-primary/40',
                )}
              >
                {option.label}
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border">
                  {values.professionalStatus === option.value && <Check className="h-4 w-4 text-primary" />}
                </span>
              </button>
            ))}
            {errors.professionalStatus && <p className="text-sm font-semibold text-destructive" role="alert">{errors.professionalStatus}</p>}
          </div>
        )}

        {step === 2 && (
          <div className="animate-fade-up">
            <p className="mb-5 text-muted-foreground">Wir fragen nur Angaben ab, die zu Ihrem gewählten Status passen.</p>
            {['self_employed', 'sole_trader', 'freelancer'].includes(values.professionalStatus) && (
              <div className="grid gap-5">
                {renderInput('businessName', 'Name des Betriebs oder der Tätigkeit', {
                  required: values.professionalStatus === 'sole_trader',
                  placeholder: 'Optional, außer bei eingetragenem Unternehmen',
                  hint: 'Eine eingetragene Geschäftsadresse oder Gewerbeanmeldung wird hier nicht vorausgesetzt.',
                  maxLength: 120,
                })}
              </div>
            )}
            {values.professionalStatus === 'provider_employee' && (
              <div className="max-w-xl space-y-4">
                <p className="rounded-2xl border bg-muted/40 p-4 leading-relaxed">
                  Als angestellte Person müssen Sie hier keine eigenen Unternehmensdaten angeben. Falls Ihr Anbieterteam Alltagsnah nutzt, können Sie den Team-Code ergänzen.
                </p>
                {renderInput('joinCode', 'Team-Code', { placeholder: 'Optional', hint: 'Sie können ohne Team-Code fortfahren.', maxLength: 20 })}
              </div>
            )}
            {values.professionalStatus === 'volunteer' && (
              <p className="rounded-2xl border bg-muted/40 p-4 leading-relaxed">
                Für ehrenamtliche Nachbarschaftshilfe fragen wir keine Unternehmens- oder Registrierungsdaten ab.
              </p>
            )}
            {values.professionalStatus === 'other' && (
              <div className="max-w-xl">
                <Field id="otherStatusExplanation" label="Wie beschreiben Sie Ihre Tätigkeit?" required error={errors.otherStatusExplanation}>
                  <Textarea
                    id="otherStatusExplanation"
                    value={values.otherStatusExplanation}
                    onChange={(event) => update('otherStatusExplanation', event.target.value)}
                    maxLength={400}
                    rows={3}
                    required
                    aria-invalid={Boolean(errors.otherStatusExplanation)}
                  />
                </Field>
              </div>
            )}
            <div className="mt-6 flex gap-3 rounded-2xl border border-primary/20 bg-accent/50 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <p className="text-sm leading-relaxed">
                Wir fragen hier nicht nach Ihrer persönlichen Steuer-ID, Ihrer Steuernummer oder Ihrer Umsatzsteuer-Identifikationsnummer (USt-IdNr.). Das sind unterschiedliche Nummern; wir erheben sie nicht. Wir setzen keine Gewerbeanmeldung voraus und geben keine Steuer- oder Rechtsberatung. Für Ihren Einzelfall wenden Sie sich bitte an zuständige Behörden oder eine Beratung.
              </p>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="animate-fade-up">
            <p className="mb-5 text-muted-foreground">* Mindestens eine Leistung ist erforderlich. Fähigkeiten können Sie freiwillig ergänzen.</p>
            {categoriesFailed ? (
              <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-destructive">
                Die Leistungen konnten nicht geladen werden. Bitte gehen Sie später erneut zu diesem Schritt.
              </p>
            ) : categories === null ? (
              <div className="flex items-center gap-3 py-6 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /> Leistungen werden geladen …</div>
            ) : categories.length === 0 ? (
              <p className="rounded-xl border bg-muted/50 p-4 text-muted-foreground">Es sind derzeit keine Leistungen verfügbar.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {categories.map((category) => {
                  const selected = selectedCategories.includes(category.id);
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => toggleListValue('serviceCategoryIds', category.id)}
                      aria-pressed={selected}
                      className={cn('min-h-14 rounded-2xl border-2 p-4 text-left font-bold transition-colors', selected ? 'border-primary bg-accent' : 'border-border bg-white hover:border-primary/40')}
                    >
                      <span className="flex items-center justify-between gap-3">
                        {category.name}
                        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border">
                          {selected && <Check className="h-4 w-4 text-primary" />}
                        </span>
                      </span>
                      {category.description && <span className="mt-2 block text-sm font-normal leading-relaxed text-muted-foreground">{category.description}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {errors.serviceCategoryIds && <p className="mt-3 text-sm font-semibold text-destructive" role="alert">{errors.serviceCategoryIds}</p>}
            <div className="mt-6 max-w-2xl">
              <Field id="skills" label="Fähigkeiten und Erfahrung" hint="Optional. Nennen Sie nur sachliche Angaben, die Familien bei der Orientierung helfen.">
                <Textarea id="skills" value={values.skills} onChange={(event) => update('skills', event.target.value)} rows={4} maxLength={1200} />
              </Field>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="animate-fade-up">
            <p className="mb-5 max-w-2xl leading-relaxed text-muted-foreground">
              Beschreiben Sie freiwillig passende Kurse, Ausbildungen oder Qualifikationen. Angaben erscheinen nicht öffentlich als geprüft, solange das Plattformteam sie nicht bestätigt hat.
            </p>
            <Field id="qualifications" label="Kurse und Qualifikationen" hint="Optional · keine Steuer-, Bank- oder Ausweisnummern eintragen.">
              <Textarea id="qualifications" value={values.qualifications} onChange={(event) => update('qualifications', event.target.value)} rows={5} maxLength={1200} placeholder="Zum Beispiel: Erste-Hilfe-Kurs, Jahr (optional)" />
            </Field>
          </div>
        )}

        {step === 5 && (
          <div className="animate-fade-up">
            <p className="mb-5 max-w-2xl leading-relaxed text-muted-foreground">
              Die Liste passt sich Ihrem Berufsstatus und Ihren Leistungen an. Nachweise sind derzeit freiwillig; keine bestimmte Gewerbeanmeldung wird vorausgesetzt.
            </p>
            <HelperDocumentChecklist />
          </div>
        )}

        {step === 6 && (
          <div className="animate-fade-up">
            <p className="mb-5 text-muted-foreground">Geben Sie nur Postleitzahl, Ort und ungefähren Radius an – keine Privatadresse.</p>
            <div className="grid gap-5 sm:grid-cols-2">
              {renderInput('servicePostalCode', 'Postleitzahl', { required: true, placeholder: '48431', maxLength: 5 })}
              {renderInput('serviceCity', 'Ort', { required: true, placeholder: 'Rheine', maxLength: 80 })}
              {renderInput('serviceRadiusKm', 'Einsatzradius in Kilometern', { required: true, type: 'number', min: '1', max: '200', step: '1', placeholder: '15', hint: 'Zwischen 1 und 200 km.' })}
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="animate-fade-up">
            <p className="mb-5 text-muted-foreground">* Wählen Sie mindestens einen Tag. Das ist keine feste Terminbuchung.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {WEEK_DAYS.map((day) => {
                const selected = selectedDays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    onClick={() => toggleListValue('availabilityDays', day.value)}
                    aria-pressed={selected}
                    className={cn('flex min-h-14 items-center justify-between rounded-2xl border-2 px-4 font-bold', selected ? 'border-primary bg-accent' : 'border-border bg-white hover:border-primary/40')}
                  >
                    {day.label}
                    {selected && <Check className="h-5 w-5 text-primary" />}
                  </button>
                );
              })}
            </div>
            {errors.availabilityDays && <p className="mt-3 text-sm font-semibold text-destructive" role="alert">{errors.availabilityDays}</p>}
            <div className="mt-6 max-w-2xl">
              <Field id="availabilityNotes" label="Hinweise zur Verfügbarkeit" hint="Optional, zum Beispiel bevorzugte Tageszeiten.">
                <Textarea id="availabilityNotes" value={values.availabilityNotes} onChange={(event) => update('availabilityNotes', event.target.value)} rows={3} maxLength={1200} />
              </Field>
            </div>
          </div>
        )}

        {step === 8 && (
          <div className="animate-fade-up">
            {values.professionalStatus === 'volunteer' ? (
              <p className="rounded-2xl border bg-muted/40 p-5 leading-relaxed">
                Für ehrenamtliche Nachbarschaftshilfe wird kein Stundenpreis erfasst.
              </p>
            ) : (
              <div className="max-w-md">
                {renderInput('hourlyRate', 'Stundenpreis in Euro', { required: true, type: 'number', min: '0.01', max: '500', step: '0.01', placeholder: '25,00', hint: 'Zwischen 0,01 € und 500 € pro Stunde.' })}
              </div>
            )}
            <div className="mt-5 max-w-2xl">
              <Field id="pricingNotes" label="Hinweise zum Preis" hint="Optional, zum Beispiel Mindestdauer oder Anfahrt.">
                <Textarea id="pricingNotes" value={values.pricingNotes} onChange={(event) => update('pricingNotes', event.target.value)} rows={3} maxLength={1200} />
              </Field>
            </div>
          </div>
        )}

        {step === 9 && (
          <div className="animate-fade-up">
            <p className="mb-5 max-w-2xl leading-relaxed text-muted-foreground">So sieht die Zusammenfassung Ihres Profils aus. Sie ist noch nicht öffentlich.</p>
            <div className="rounded-3xl border bg-white p-5 sm:p-7">
              <div className="flex items-start gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-secondary text-primary"><HandHelping className="h-7 w-7" /></span>
                <div className="min-w-0">
                  <h3 className="font-display text-2xl">{values.fullName || 'Ihr Name'}</h3>
                  <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                    <MapPin className="h-4 w-4" />{values.serviceCity || 'Ort des Einsatzgebiets'}
                    {values.serviceRadiusKm && ` · ${values.serviceRadiusKm} km`}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">{helperStatusLabel(values.professionalStatus)}</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                {categories?.filter((item) => selectedCategories.includes(item.id)).map((item) => (
                  <span key={item.id} className="rounded-full border px-3 py-1 text-sm font-medium">{item.name}</span>
                ))}
              </div>
              <dl className="mt-5 grid gap-4 border-t pt-5 sm:grid-cols-2">
                <div><dt className="text-sm font-bold text-muted-foreground">Verfügbarkeit</dt><dd className="mt-1">{profileRows.find((row) => row.label === 'Verfügbarkeit')?.value}</dd></div>
                <div><dt className="text-sm font-bold text-muted-foreground">Preis</dt><dd className="mt-1">{profileRows.find((row) => row.label === 'Preis')?.value}</dd></div>
              </dl>
            </div>
            <div className="mt-5 flex gap-3 rounded-2xl border border-primary/20 bg-accent/50 p-4">
              <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <p className="text-sm leading-relaxed">
                Vor der Freigabe bleibt das Profil privat. Öffentlich erscheinen nur freigegebene Profile; Qualifikations- und Versicherungsmerkmale werden nur nach einer bestätigten Prüfung angezeigt.
              </p>
            </div>
          </div>
        )}

        {step === 10 && (
          <div className="animate-fade-up">
            <p className="mb-5 leading-relaxed text-muted-foreground">Prüfen Sie Ihre Pflichtangaben. Sie können über „Zurück“ jeden Schritt ändern.</p>
            {helperMissingFields(values).length > 0 && (
              <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4" role="status">
                <p className="font-bold">Noch fehlende Angaben</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {helperMissingFields(values).map((item) => <li key={item}>{item}</li>)}
                </ul>
              </div>
            )}
            <dl className="divide-y rounded-2xl border bg-background px-5">
              {profileRows.map((row) => (
                <div key={row.label} className="grid gap-1 py-4 sm:grid-cols-[minmax(11rem,0.8fr)_1.2fr] sm:gap-5">
                  <dt className="text-sm font-bold text-muted-foreground">{row.label}</dt>
                  <dd className="break-words font-medium">{row.value}</dd>
                </div>
              ))}
              <div className="grid gap-1 py-4 sm:grid-cols-[minmax(11rem,0.8fr)_1.2fr] sm:gap-5">
                <dt className="text-sm font-bold text-muted-foreground">Team-Code</dt>
                <dd className="break-words font-medium">{values.joinCode.trim() || 'Nicht angegeben'}</dd>
              </div>
            </dl>
            <p className="mt-5 rounded-2xl border border-primary/20 bg-accent/50 p-4 text-sm leading-relaxed">
              Durch das Absenden wird Ihr Profil zur Plattformprüfung eingereicht. Es wird nicht automatisch freigegeben. Dieses Formular erfasst keine persönliche Steuer-ID, Steuernummer, USt-IdNr., Bank- oder Ausweisnummer.
            </p>
          </div>
        )}

        {callbackError && <p className="mt-6 rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 font-medium text-destructive" role="alert">{callbackError}</p>}
        {saveNotice && <p className="mt-5 text-sm font-medium text-primary" role="status">{saveNotice}</p>}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            {step > 0 && (
              <Button type="button" variant="outline" onClick={() => { setCallbackError(''); setSaveNotice(''); setStepOverride((current) => Math.max(0, (current ?? step) - 1)); }} disabled={busy} className="min-h-14">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Zurück
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={saveAndResume} disabled={busy} aria-label="Zwischenstand speichern und später fortfahren" className="min-h-14">
              {saveBusy || (saving && !completeBusy) ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
              Zwischenstand speichern
            </Button>
          </div>
          {step < 10 ? (
            <Button type="button" onClick={goForward} disabled={busy} size="lg" className="min-h-14 w-full sm:w-auto">
              Weiter <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button type="button" onClick={finish} disabled={busy || helperMissingFields(values).length > 0} size="lg" className="min-h-14 w-full sm:w-auto">
              {completeBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
              Absenden & prüfen lassen
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-base font-bold">
        {label}
        {required
          ? <><span className="ml-1 text-primary" aria-hidden="true">*</span><span className="sr-only"> (Pflichtfeld)</span></>
          : <span className="ml-2 text-xs font-medium text-muted-foreground">(optional)</span>}
      </Label>
      {children}
      {hint && <p className="text-sm leading-relaxed text-muted-foreground">{hint}</p>}
      {error && <p className="text-sm font-semibold text-destructive" role="alert">{error}</p>}
    </div>
  );
}

function businessSummary(values: OnboardingValues) {
  if (['self_employed', 'sole_trader', 'freelancer'].includes(values.professionalStatus)) {
    return values.businessName || 'Kein Betriebsname angegeben';
  }
  if (values.professionalStatus === 'provider_employee') return 'Angestellt; Team-Code optional';
  if (values.professionalStatus === 'volunteer') return 'Ehrenamtlich';
  if (values.professionalStatus === 'other') return values.otherStatusExplanation || 'Noch nicht beschrieben';
  return 'Noch nicht angegeben';
}
