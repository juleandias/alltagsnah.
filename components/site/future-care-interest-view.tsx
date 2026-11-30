'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, CheckCircle2, Info, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export type FutureCareCategory =
  | 'ambulante-pflege'
  | 'tagespflege'
  | 'kurzzeitpflege'
  | 'vollstationaere-pflege'
  | 'betreutes-wohnen';

export type FutureCareInterestValues = {
  postalCode: string;
  category: FutureCareCategory | '';
  desiredStartDate: string;
  contactPreference: 'email' | 'phone';
  contactDetail: string;
  careLevel: '' | '1' | '2' | '3' | '4' | '5';
  callbackRequested: boolean;
  privacyConsent: boolean;
  careLevelConsent: boolean;
  honeypot: string;
};

export type FutureCareInterestField = keyof FutureCareInterestValues;
export type FutureCareInterestErrors = Partial<Record<FutureCareInterestField | 'form', string>>;

export type FutureCareInterestViewProps = {
  availability: 'checking' | 'disabled' | 'enabled' | 'submitting' | 'error' | 'submitted';
  values: FutureCareInterestValues;
  onUpdate: <K extends FutureCareInterestField>(
    field: K,
    value: FutureCareInterestValues[K],
  ) => void;
  errors: FutureCareInterestErrors;
  onSubmit: () => void;
};

const categories: { value: FutureCareCategory; label: string }[] = [
  { value: 'ambulante-pflege', label: 'Ambulante Pflege' },
  { value: 'tagespflege', label: 'Tagespflege' },
  { value: 'kurzzeitpflege', label: 'Kurzzeitpflege' },
  { value: 'vollstationaere-pflege', label: 'Vollstationäre Pflege' },
  { value: 'betreutes-wohnen', label: 'Betreutes Wohnen' },
];

export function FutureCareInterestView({
  availability,
  values,
  onUpdate,
  errors,
  onSubmit,
}: FutureCareInterestViewProps) {
  const unavailable = availability !== 'enabled';
  const contactLabel = values.contactPreference === 'email' ? 'E-Mail-Adresse' : 'Telefonnummer';
  const contactType = values.contactPreference === 'email' ? 'email' : 'tel';

  const fieldError = (field: FutureCareInterestField) =>
    errors[field] ? (
      <p id={`${field}-error`} role="alert" className="mt-1.5 text-sm font-medium text-red-800">
        {errors[field]}
      </p>
    ) : null;

  const inputClass = 'mt-2 bg-[#fffefa]';

  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:py-16">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
        <header className="lg:sticky lg:top-8 lg:self-start">
          <p className="inline-flex items-center gap-2 rounded-full border border-[#c9d8cf] bg-[#edf4ef] px-3.5 py-1.5 text-sm font-semibold text-[#285845]">
            <span className="h-2 w-2 rounded-full bg-[#518269]" aria-hidden="true" />
            Für später vorsorgen
          </p>
          <h1 className="mt-6 max-w-xl font-display text-4xl leading-[1.08] tracking-[-0.035em] text-[#183b31] sm:text-5xl">
            Was könnte im Alltag einmal helfen?
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#4c6259]">
            Teilen Sie mit uns, welche Unterstützung für Sie oder einen nahestehenden Menschen
            künftig interessant sein könnte. Das ist eine unverbindliche Interessensbekundung.
          </p>

          <div className="mt-8 rounded-2xl border border-[#d5dace] bg-[#f3f3e9] p-5 sm:p-6">
            <div className="flex gap-3">
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#496a56]" aria-hidden="true" />
              <div>
                <h2 className="font-semibold text-[#294338]">Eine wichtige Einordnung</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#52635a]">
                  Die Themen sind mögliche Interessen für die Zukunft – keine geprüften
                  Dienstleistungen oder Anbieter-Einträge. Es gibt keine bestätigten Treffer,
                  Vermittlung, Buchung oder Aussage zur Verfügbarkeit.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-7 flex items-start gap-3 text-sm leading-relaxed text-[#587064]">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>Ihre Angaben werden nur für diese Interessensbekundung verwendet.</p>
          </div>
        </header>

        <div className="overflow-hidden rounded-[1.75rem] border border-[#d9ddd3] bg-[#fffefa] shadow-[0_14px_45px_-32px_rgba(27,61,47,0.35)]">
          {availability === 'submitted' ? (
            <div className="px-6 py-12 sm:px-10 sm:py-16" role="status" aria-live="polite">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e9f1e9] text-[#3c7355]">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </span>
              <h2 className="mt-6 font-display text-3xl text-[#183b31]">Danke, wir haben Ihre Angabe erhalten.</h2>
              <p className="mt-3 max-w-lg leading-relaxed text-[#52635a]">
                Ihre Interessensbekundung ist eingegangen. Sie bestätigt weder einen Pflegeplatz
                noch einen Anbieter oder eine verfügbare Leistung.
              </p>
            </div>
          ) : (
            <>
              <div className="border-b border-[#e5e7df] px-6 py-6 sm:px-10">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#6a7d70]">
                  Interessensbekundung
                </p>
                <h2 className="mt-2 font-display text-2xl text-[#183b31]">Ein paar Angaben für den Anfang</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#617168]">
                  Felder mit <span className="font-semibold text-[#345d49]">＊</span> sind erforderlich.
                </p>
              </div>

              {unavailable && (
                <div
                  role={availability === 'error' ? 'alert' : 'status'}
                  className="mx-6 mt-6 rounded-xl border border-[#ddcda9] bg-[#fbf5e7] px-4 py-3.5 text-sm leading-relaxed text-[#604c25] sm:mx-10"
                >
                  {availability === 'checking' &&
                    'Wir prüfen gerade, ob Interessensbekundungen angenommen werden. Währenddessen werden keine Angaben übermittelt.'}
                  {availability === 'disabled' &&
                    'Diese Möglichkeit ist derzeit nicht geöffnet. Es werden aktuell keine Interessensbekundungen angenommen.'}
                  {availability === 'submitting' &&
                    'Ihre Angaben werden gerade sicher übermittelt. Bitte schließen Sie diese Seite nicht.'}
                  {availability === 'error' &&
                    'Die Annahme kann gerade nicht geprüft werden. Es werden derzeit keine Interessensbekundungen angenommen. Bitte versuchen Sie es später erneut.'}
                </div>
              )}

              <form
                className="space-y-7 px-6 py-7 sm:px-10 sm:py-9"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!unavailable) onSubmit();
                }}
                noValidate
              >
                {errors.form && (
                  <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
                    {errors.form}
                  </p>
                )}

                <div className="grid gap-6 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="postalCode" className="text-[#294338]">
                      Postleitzahl <span aria-hidden="true" className="text-[#55735f]">＊</span>
                    </Label>
                    <Input
                      id="postalCode"
                      autoComplete="postal-code"
                      inputMode="numeric"
                      maxLength={5}
                      value={values.postalCode}
                      onChange={(event) => onUpdate('postalCode', event.target.value)}
                      disabled={unavailable}
                      aria-invalid={Boolean(errors.postalCode)}
                      aria-describedby={errors.postalCode ? 'postalCode-error' : undefined}
                      placeholder="z. B. 48429"
                      className={inputClass}
                    />
                    {fieldError('postalCode')}
                  </div>

                  <div>
                    <Label htmlFor="category" className="text-[#294338]">
                      Interessiert an <span aria-hidden="true" className="text-[#55735f]">＊</span>
                    </Label>
                    <Select
                      value={values.category}
                      onValueChange={(value) => onUpdate('category', value as FutureCareCategory)}
                      disabled={unavailable}
                    >
                      <SelectTrigger
                        id="category"
                        className={`mt-2 bg-[#fffefa] ${errors.category ? 'border-red-700' : ''}`}
                        aria-invalid={Boolean(errors.category)}
                        aria-describedby={errors.category ? 'category-error' : undefined}
                      >
                        <SelectValue placeholder="Thema auswählen" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((category) => (
                          <SelectItem key={category.value} value={category.value}>
                            {category.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {fieldError('category')}
                  </div>
                </div>

                <div>
                  <Label htmlFor="desiredStartDate" className="text-[#294338]">
                    Wann könnte Unterstützung wichtig werden? <span aria-hidden="true" className="text-[#55735f]">＊</span>
                  </Label>
                  <Input
                    id="desiredStartDate"
                    type="date"
                    value={values.desiredStartDate}
                    onChange={(event) => onUpdate('desiredStartDate', event.target.value)}
                    disabled={unavailable}
                    aria-invalid={Boolean(errors.desiredStartDate)}
                    aria-describedby={errors.desiredStartDate ? 'desiredStartDate-error' : undefined}
                    className={inputClass}
                  />
                  <p className="mt-1.5 text-xs text-[#728077]">Eine grobe zeitliche Orientierung genügt.</p>
                  {fieldError('desiredStartDate')}
                </div>

                <fieldset>
                  <legend className="text-sm font-semibold text-[#294338]">
                    Wie dürfen wir Sie kontaktieren? <span aria-hidden="true" className="text-[#55735f]">＊</span>
                  </legend>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {(['email', 'phone'] as const).map((preference) => {
                      const selected = values.contactPreference === preference;
                      return (
                        <label
                          key={preference}
                          className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 text-sm font-semibold transition-colors ${
                            selected
                              ? 'border-[#4e7860] bg-[#edf4ef] text-[#294f3c]'
                              : 'border-[#d9ddd3] bg-[#fffefa] text-[#58685f]'
                          } ${unavailable ? 'cursor-not-allowed opacity-60' : ''}`}
                        >
                          <input
                            type="radio"
                            name="contactPreference"
                            value={preference}
                            checked={selected}
                            onChange={() => onUpdate('contactPreference', preference)}
                            disabled={unavailable}
                            className="h-4 w-4 accent-[#37684d]"
                          />
                          {preference === 'email' ? 'E-Mail' : 'Telefon'}
                        </label>
                      );
                    })}
                  </div>
                  {fieldError('contactPreference')}
                </fieldset>

                <div>
                  <Label htmlFor="contactDetail" className="text-[#294338]">
                    {contactLabel} <span aria-hidden="true" className="text-[#55735f]">＊</span>
                  </Label>
                  <Input
                    id="contactDetail"
                    type={contactType}
                    autoComplete={values.contactPreference === 'email' ? 'email' : 'tel'}
                    value={values.contactDetail}
                    onChange={(event) => onUpdate('contactDetail', event.target.value)}
                    disabled={unavailable}
                    aria-invalid={Boolean(errors.contactDetail)}
                    aria-describedby={errors.contactDetail ? 'contactDetail-error' : undefined}
                    placeholder={values.contactPreference === 'email' ? 'name@beispiel.de' : 'Ihre Telefonnummer'}
                    className={inputClass}
                  />
                  {fieldError('contactDetail')}
                </div>

                <div className="border-t border-[#e5e7df] pt-6">
                  <Label htmlFor="careLevel" className="text-[#294338]">
                    Pflegegrad, falls bereits bekannt
                  </Label>
                  <Select
                    value={values.careLevel}
                    onValueChange={(value) =>
                      onUpdate('careLevel', value as FutureCareInterestValues['careLevel'])
                    }
                    disabled={unavailable}
                  >
                    <SelectTrigger
                      id="careLevel"
                      className={`mt-2 bg-[#fffefa] ${errors.careLevel ? 'border-red-700' : ''}`}
                      aria-invalid={Boolean(errors.careLevel)}
                      aria-describedby={errors.careLevel ? 'careLevel-error' : 'careLevel-note'}
                    >
                      <SelectValue placeholder="Noch nicht bekannt / keine Angabe" />
                    </SelectTrigger>
                    <SelectContent>
                      {[1, 2, 3, 4, 5].map((level) => (
                        <SelectItem key={level} value={String(level)}>
                          Pflegegrad {level}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p id="careLevel-note" className="mt-1.5 text-xs leading-relaxed text-[#728077]">
                    Die Angabe ist freiwillig.
                  </p>
                  {fieldError('careLevel')}

                  {values.careLevel && (
                    <div className="mt-4 rounded-xl bg-[#f5f5ed] p-4">
                      <ConsentCheckbox
                        id="careLevelConsent"
                        checked={values.careLevelConsent}
                        disabled={unavailable}
                        invalid={Boolean(errors.careLevelConsent)}
                        describedBy={errors.careLevelConsent ? 'careLevelConsent-error' : undefined}
                        onCheckedChange={(checked) => onUpdate('careLevelConsent', checked)}
                        label="Ich willige ausdrücklich ein, dass mein Pflegegrad für diese Interessensbekundung verarbeitet wird."
                      />
                      {fieldError('careLevelConsent')}
                    </div>
                  )}
                </div>

                <ConsentCheckbox
                  id="callbackRequested"
                  checked={values.callbackRequested}
                  disabled={unavailable}
                  onCheckedChange={(checked) => onUpdate('callbackRequested', checked)}
                  label="Ich wünsche einen Rückruf."
                />
                {fieldError('callbackRequested')}

                <div>
                  <ConsentCheckbox
                    id="privacyConsent"
                    checked={values.privacyConsent}
                    disabled={unavailable}
                    invalid={Boolean(errors.privacyConsent)}
                    describedBy={errors.privacyConsent ? 'privacyConsent-error' : undefined}
                    onCheckedChange={(checked) => onUpdate('privacyConsent', checked)}
                    label={
                      <>
                        Ich habe die{' '}
                        <Link href="/datenschutz" className="font-semibold underline underline-offset-2">
                          Datenschutzhinweise
                        </Link>{' '}
                        gelesen und willige in die Verarbeitung meiner Angaben für diese Interessensbekundung ein.{' '}
                        <span className="text-[#55735f]">＊</span>
                      </>
                    }
                  />
                  {fieldError('privacyConsent')}
                </div>

                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="futureCareWebsite">Website</label>
                  <input
                    id="futureCareWebsite"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    disabled={unavailable}
                    value={values.honeypot}
                    onChange={(event) => onUpdate('honeypot', event.target.value)}
                  />
                </div>

                <div className="border-t border-[#e5e7df] pt-6">
                  <Button type="submit" size="lg" disabled={unavailable} className="w-full sm:w-auto">
                    Interessensbekundung senden
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-[#728077]">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    Das Absenden ist keine Buchung und begründet keinen Anspruch auf eine Leistung.
                  </p>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function ConsentCheckbox({
  id,
  checked,
  disabled,
  invalid,
  describedBy,
  onCheckedChange,
  label,
}: {
  id: string;
  checked: boolean;
  disabled: boolean;
  invalid?: boolean;
  describedBy?: string;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className="mt-0.5 h-5 w-5 border-[#8b9c8e] data-[state=checked]:bg-[#37684d]"
      />
      <Label htmlFor={id} className="cursor-pointer text-sm leading-relaxed text-[#4c6259]">
        {label}
      </Label>
    </div>
  );
}
