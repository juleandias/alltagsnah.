export type AccountType = 'family' | 'senior' | 'provider' | 'helper';

export type Profile = {
  id: string;
  full_name: string;
  phone: string;
  account_type: AccountType;
  avatar_path: string | null;
};

export type OrgStatus = 'pending' | 'active' | 'suspended';

export type Membership = {
  organization_id: string;
  role: 'owner' | 'staff' | 'helper';
  organizations: { id: string; name: string; slug: string; status: OrgStatus } | null;
};

export type ServiceCategory = {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  sort_order: number;
};

export type Organization = {
  id: string;
  name: string;
  slug: string;
  description: string;
  street: string;
  postal_code: string;
  city: string;
  service_area: string;
  phone: string;
  email: string;
  status: string;
};

export const ORG_PUBLIC_COLUMNS =
  'id, name, slug, description, street, postal_code, city, service_area, phone, email, status';

export type ProviderService = {
  id: string;
  organization_id: string;
  category_id: string;
  price_per_hour: number;
  description: string;
  active: boolean;
};

export type CareRecipient = {
  id: string;
  full_name: string;
  birth_year: number | null;
  street: string;
  postal_code: string;
  city: string;
  phone: string;
  care_level: string;
  notes: string;
  created_by: string | null;
  self_user_id?: string | null;
};

export type BookingStatus = 'requested' | 'confirmed' | 'rejected' | 'completed' | 'cancelled';
export type Frequency = 'once' | 'weekly' | 'biweekly' | 'monthly';

export type Booking = {
  id: string;
  recipient_id: string;
  organization_id: string;
  category_id: string;
  requested_by: string | null;
  frequency: Frequency;
  preferred_date: string;
  time_from: string;
  time_to: string;
  duration_minutes: number;
  notes: string;
  status: BookingStatus;
  provider_note: string;
  created_at: string;
};

export type AppointmentStatus = 'scheduled' | 'assigned' | 'done' | 'cancelled';

export type Appointment = {
  id: string;
  booking_id: string;
  organization_id: string;
  helper_id: string | null;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
};

export type RecordStatus = 'submitted' | 'returned' | 'released';

export type ServiceRecord = {
  id: string;
  appointment_id: string;
  organization_id: string;
  helper_id: string | null;
  started_at: string;
  ended_at: string;
  tasks: string[];
  notes: string;
  status: RecordStatus;
  provider_comment: string;
  submitted_at: string;
  released_at: string | null;
};

export type BookingEvent = {
  id: string;
  booking_id: string;
  event: string;
  detail: string;
  created_at: string;
};

export type ConfirmationStatus = 'pending' | 'confirmed' | 'declined';
export type MatchingStatus = 'unmatched' | 'offered' | 'accepted' | 'no_match' | 'cancelled';
export type RequestSource = 'web' | 'family_portal' | 'senior_portal' | 'voice' | 'api';

export type CareRequest = {
  id: string;
  recipient_id: string | null;
  category_id: string | null;
  description: string;
  requirements: string[];
  preferred_date: string | null;
  time_from: string | null;
  time_to: string | null;
  duration_minutes: number | null;
  frequency: Frequency;
  postal_code: string;
  city: string;
  source: RequestSource;
  confirmation_status: ConfirmationStatus;
  matching_status: MatchingStatus;
  organization_id: string | null;
  booking_id: string | null;
  created_at: string;
};

export type OfferStatus = 'offered' | 'accepted' | 'declined' | 'withdrawn';

export type CareRequestOffer = {
  id: string;
  request_id: string;
  organization_id: string;
  status: OfferStatus;
  offer_version: number;
  note: string;
  created_at: string;
  responded_at: string | null;
};
