export const FUTURE_CARE_CATEGORIES = [
  { value: 'ambulante-pflege', label: 'Ambulante Pflege' },
  { value: 'tagespflege', label: 'Tagespflege' },
  { value: 'kurzzeitpflege', label: 'Kurzzeitpflege' },
  { value: 'vollstationaere-pflege', label: 'Vollstationäre Pflege' },
  { value: 'betreutes-wohnen', label: 'Betreutes Wohnen' },
] as const;

export type FutureCareCategory = (typeof FUTURE_CARE_CATEGORIES)[number]['value'];
export type FutureCareContactPreference = 'email' | 'phone';
export type FutureCareAvailability = 'checking' | 'disabled' | 'enabled' | 'submitting' | 'error' | 'submitted';

export type FutureCareInterestValues = {
  postalCode: string;
  category: FutureCareCategory | '';
  desiredStartDate: string;
  contactPreference: FutureCareContactPreference;
  contactDetail: string;
  careLevel: '' | '1' | '2' | '3' | '4' | '5';
  callbackRequested: boolean;
  privacyConsent: boolean;
  careLevelConsent: boolean;
  honeypot: string;
};

export type FutureCareFieldErrors = Partial<Record<keyof FutureCareInterestValues | 'form', string>>;

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function validateFutureCareInterest(
  values: FutureCareInterestValues,
  today = localDateString(new Date())
): FutureCareFieldErrors {
  const errors: FutureCareFieldErrors = {};

  if (!/^[0-9]{5}$/.test(values.postalCode.trim())) {
    errors.postalCode = 'Bitte geben Sie eine fünfstellige Postleitzahl ein.';
  }
  if (!FUTURE_CARE_CATEGORIES.some((category) => category.value === values.category)) {
    errors.category = 'Bitte wählen Sie ein Interessengebiet aus.';
  }
  if (!values.desiredStartDate) {
    errors.desiredStartDate = 'Bitte geben Sie einen gewünschten Zeitraum an.';
  } else if (values.desiredStartDate < today) {
    errors.desiredStartDate = 'Der gewünschte Beginn darf nicht in der Vergangenheit liegen.';
  }
  if (values.contactPreference === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.contactDetail.trim())) {
      errors.contactDetail = 'Bitte geben Sie eine gültige E-Mail-Adresse ein.';
    }
  } else if (!/^\+?[0-9][0-9 ()./-]{6,29}$/.test(values.contactDetail.trim())) {
    errors.contactDetail = 'Bitte geben Sie eine gültige Telefonnummer ein.';
  }
  if (values.callbackRequested && values.contactPreference !== 'phone') {
    errors.callbackRequested = 'Für einen Rückruf wählen Sie bitte Telefon als Kontaktweg.';
  }
  if (values.careLevel && !values.careLevelConsent) {
    errors.careLevelConsent = 'Für die Angabe des Pflegegrads ist eine gesonderte Einwilligung erforderlich.';
  }
  if (!values.privacyConsent) {
    errors.privacyConsent = 'Bitte stimmen Sie der Verarbeitung Ihrer Angaben für diese Interessenbekundung zu.';
  }
  if (values.honeypot.trim()) {
    errors.form = 'Die Angabe konnte nicht verarbeitet werden.';
  }

  return errors;
}
