'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Booking } from '@/lib/types';

export type TeamMember = { user_id: string; role: 'owner' | 'staff' | 'helper'; created_at: string; profiles: { full_name: string; phone: string } | null };

export function useTeam(orgId: string) {
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('organization_members')
      .select('user_id, role, created_at, profiles(full_name, phone)')
      .eq('organization_id', orgId)
      .order('created_at');
    if (error) {
      console.error('team load failed', error);
      setFailed(true);
      return;
    }
    setTeam((data ?? []) as unknown as TeamMember[]);
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  return { team, failed, reload: load };
}

export type ProviderBooking = Booking & {
  care_recipients: { full_name: string; street: string; postal_code: string; city: string; phone: string; care_level: string } | null;
  service_categories: { name: string; icon: string } | null;
  profiles: { full_name: string; phone: string } | null;
};

export const PROVIDER_BOOKING_SELECT =
  '*, care_recipients(full_name, street, postal_code, city, phone, care_level), service_categories(name, icon), profiles(full_name, phone)';
