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
  providerPostalCode: string;
  providerCity: string;
  providerServiceArea: string;
  providerPhone: string;
  providerEmail: string;
  providerDescription: string;
  joinCode: string;
  professionalStatus: string;
  businessName: string;
  otherStatusExplanation: string;
  serviceCategoryIds: string;
  skills: string;
  qualifications: string;
  servicePostalCode: string;
  serviceCity: string;
  serviceRadiusKm: string;
  availabilityDays: string;
  availabilityNotes: string;
  hourlyRate: string;
  pricingNotes: string;
};

const COMMON_FIELDS = ['fullName', 'phone'] as const;

const ROLE_FIELDS: Record<OnboardingRole, readonly (keyof OnboardingValues)[]> = {
  senior: [...COMMON_FIELDS, 'street', 'postalCode', 'city'],
  family: [...COMMON_FIELDS, 'recipientName', 'recipientCity'],
  helper: [
    ...COMMON_FIELDS,
    'professionalStatus',
    'businessName',
    'otherStatusExplanation',
    'serviceCategoryIds',
    'skills',
    'qualifications',
    'servicePostalCode',
    'serviceCity',
    'serviceRadiusKm',
    'availabilityDays',
    'availabilityNotes',
    'hourlyRate',
    'pricingNotes',
  ],
  provider: [
    ...COMMON_FIELDS,
    'providerName',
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
  providerPostalCode: '',
  providerCity: '',
  providerServiceArea: '',
  providerPhone: '',
  providerEmail: '',
  providerDescription: '',
  joinCode: '',
  professionalStatus: '',
  businessName: '',
  otherStatusExplanation: '',
  serviceCategoryIds: '',
  skills: '',
  qualifications: '',
  servicePostalCode: '',
  serviceCity: '',
  serviceRadiusKm: '',
  availabilityDays: '',
  availabilityNotes: '',
  hourlyRate: '',
  pricingNotes: '',
};

export function persistableOnboardingData(role: OnboardingRole, values: OnboardingValues) {
  return Object.fromEntries(
    ROLE_FIELDS[role].map((field) => [field, values[field].trim()])
  );
}
