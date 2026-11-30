export type OnboardingRole = 'senior' | 'family' | 'helper' | 'provider';

export type OnboardingValues = {
  fullName: string;
  phone: string;
  street: string;
  postalCode: string;
  city: string;
  recipientName: string;
  recipientCity: string;
  providerName: string;
  providerStreet: string;
  providerPostalCode: string;
  providerCity: string;
  providerServiceArea: string;
  providerPhone: string;
  providerEmail: string;
  providerDescription: string;
  joinCode: string;
};

const COMMON_FIELDS = ['fullName', 'phone'] as const;

const ROLE_FIELDS: Record<OnboardingRole, readonly (keyof OnboardingValues)[]> = {
  senior: [...COMMON_FIELDS, 'street', 'postalCode', 'city'],
  family: [...COMMON_FIELDS, 'recipientName', 'recipientCity'],
  helper: [...COMMON_FIELDS],
  provider: [
    ...COMMON_FIELDS,
    'providerName',
    'providerStreet',
    'providerPostalCode',
    'providerCity',
    'providerServiceArea',
    'providerPhone',
    'providerEmail',
    'providerDescription',
  ],
};

export const EMPTY_ONBOARDING_VALUES: OnboardingValues = {
  fullName: '',
  phone: '',
  street: '',
  postalCode: '',
  city: '',
  recipientName: '',
  recipientCity: '',
  providerName: '',
  providerStreet: '',
  providerPostalCode: '',
  providerCity: '',
  providerServiceArea: '',
  providerPhone: '',
  providerEmail: '',
  providerDescription: '',
  joinCode: '',
};

export function persistableOnboardingData(role: OnboardingRole, values: OnboardingValues) {
  return Object.fromEntries(
    ROLE_FIELDS[role].map((field) => [field, values[field].trim()])
  );
}
