import type { OnboardingValues } from './onboarding';

export const HELPER_ONBOARDING_STEPS = [
  'Persönliches Profil',
  'Berufsstatus',
  'Betrieb',
  'Leistungen',
  'Qualifikationen',
  'Nachweise',
  'Einsatzgebiet',
  'Verfügbarkeit',
  'Preise',
  'Profilvorschau',
  'Prüfen & absenden',
] as const;

export const HELPER_STATUS_OPTIONS = [
  { value: 'self_employed', label: 'Selbstständige Einzelperson' },
  { value: 'sole_trader', label: 'Einzelunternehmen / eingetragenes Unternehmen' },
  { value: 'freelancer', label: 'Freiberuflich tätig' },
  { value: 'provider_employee', label: 'Angestellt bei einem Anbieter' },
  { value: 'volunteer', label: 'Ehrenamtliche Nachbarschaftshilfe' },
  { value: 'other', label: 'Andere Tätigkeit' },
] as const;

export const WEEK_DAYS = [
  { value: 'mon', label: 'Montag' },
  { value: 'tue', label: 'Dienstag' },
  { value: 'wed', label: 'Mittwoch' },
  { value: 'thu', label: 'Donnerstag' },
  { value: 'fri', label: 'Freitag' },
  { value: 'sat', label: 'Samstag' },
  { value: 'sun', label: 'Sonntag' },
] as const;

export type HelperDocumentStatus =
  | 'required'
  | 'missing'
  | 'uploaded'
  | 'under_review'
  | 'verified'
  | 'rejected'
  | 'expired'
  | 'replacement_required';

export type HelperDocumentRequirement = {
  requirement_id: string;
  requirement_key: string;
  title: string;
  explanation: string;
  is_required: boolean;
  requires_expiry_date: boolean;
  status: HelperDocumentStatus;
  document_id: string | null;
  storage_path: string | null;
  file_status: 'quarantined' | 'available' | 'rejected' | null;
  malware_scan_status: string | null;
  expires_on: string | null;
  review_note: string;
};

export function selectedHelperCategories(value: string) {
  return value ? value.split(',').filter(Boolean) : [];
}

export function selectedHelperDays(value: string) {
  return value ? value.split(',').filter(Boolean) : [];
}

export function helperStatusLabel(value: string) {
  return HELPER_STATUS_OPTIONS.find((option) => option.value === value)?.label ?? 'Nicht ausgewählt';
}

export function helperStepErrors(values: OnboardingValues, step: number) {
  const errors: Record<string, string> = {};
  if (step === 0) {
    if (values.fullName.trim().length < 2) errors.fullName = 'Bitte geben Sie Ihren Namen ein.';
    if (values.phone.replace(/\D/g, '').length < 6) errors.phone = 'Bitte prüfen Sie Ihre Telefonnummer.';
  }
  if (step === 1 && !HELPER_STATUS_OPTIONS.some((option) => option.value === values.professionalStatus)) {
    errors.professionalStatus = 'Bitte wählen Sie Ihren Berufsstatus.';
  }
  if (step === 2) {
    if (values.professionalStatus === 'sole_trader' && values.businessName.trim().length < 2) {
      errors.businessName = 'Bitte geben Sie den Namen Ihres Unternehmens ein.';
    }
    if (values.professionalStatus === 'other' && values.otherStatusExplanation.trim().length < 2) {
      errors.otherStatusExplanation = 'Bitte beschreiben Sie Ihre Tätigkeit.';
    }
    if (values.joinCode.trim() && !/^[a-z0-9-]{4,20}$/i.test(values.joinCode.trim())) {
      errors.joinCode = 'Der Team-Code muss 4 bis 20 Buchstaben, Ziffern oder Bindestriche enthalten.';
    }
  }
  if (step === 3 && selectedHelperCategories(values.serviceCategoryIds).length === 0) {
    errors.serviceCategoryIds = 'Bitte wählen Sie mindestens eine Leistung.';
  }
  if (step === 6) {
    if (!/^\d{5}$/.test(values.servicePostalCode.trim())) errors.servicePostalCode = 'Bitte geben Sie eine fünfstellige Postleitzahl ein.';
    if (values.serviceCity.trim().length < 2) errors.serviceCity = 'Bitte geben Sie einen Ort ein.';
    const radius = Number(values.serviceRadiusKm);
    if (!Number.isInteger(radius) || radius < 1 || radius > 200) errors.serviceRadiusKm = 'Der Radius muss zwischen 1 und 200 km liegen.';
  }
  if (step === 7 && selectedHelperDays(values.availabilityDays).length === 0) {
    errors.availabilityDays = 'Bitte wählen Sie mindestens einen Tag.';
  }
  if (step === 8 && values.professionalStatus !== 'volunteer') {
    const price = Number(values.hourlyRate);
    if (!Number.isFinite(price) || price <= 0 || price > 500) errors.hourlyRate = 'Bitte geben Sie einen Stundenpreis zwischen 0,01 € und 500 € ein.';
  }
  return errors;
}

export function helperMissingFields(values: OnboardingValues) {
  const missing: string[] = [];
  const addErrors = (step: number) => {
    const errors = helperStepErrors(values, step);
    for (const key of Object.keys(errors)) {
      const labelByKey: Record<string, string> = {
        fullName: 'Vor- und Nachname',
        phone: 'Telefonnummer',
        professionalStatus: 'Berufsstatus',
        businessName: 'Unternehmensname',
        otherStatusExplanation: 'Beschreibung der Tätigkeit',
        joinCode: 'Team-Code prüfen',
        serviceCategoryIds: 'Mindestens eine Leistung',
        servicePostalCode: 'Postleitzahl des Einsatzgebiets',
        serviceCity: 'Ort des Einsatzgebiets',
        serviceRadiusKm: 'Einsatzradius',
        availabilityDays: 'Mindestens ein verfügbarer Tag',
        hourlyRate: 'Stundenpreis',
      };
      const label = labelByKey[key];
      if (label && !missing.includes(label)) missing.push(label);
    }
  };
  for (const step of [0, 1, 2, 3, 6, 7, 8]) addErrors(step);
  return missing;
}

export const HELPER_DOCUMENT_STATUS_LABELS: Record<HelperDocumentStatus, string> = {
  required: 'Pflichtnachweis',
  missing: 'Noch nicht hochgeladen',
  uploaded: 'Hochgeladen',
  under_review: 'In Prüfung',
  verified: 'Geprüft',
  rejected: 'Abgelehnt',
  expired: 'Abgelaufen',
  replacement_required: 'Ersatz erforderlich',
};
