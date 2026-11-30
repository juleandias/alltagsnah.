'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

export type FeatureKey =
  | 'senior_portal'
  | 'personal_assistant'
  | 'family_assistant'
  | 'recurring_tasks'
  | 'advanced_matching'
  | 'document_assistant'
  | 'voice_assistant'
  | 'n8n_automation'
  | 'future_care_interest';

export type Maturity = 'live' | 'beta' | 'demo' | 'planned';

export type FeatureFlag = {
  key: FeatureKey;
  enabled: boolean;
  maturity: Maturity;
  label: string;
  description: string;
  updated_at: string;
};

export async function fetchFeatureFlags(): Promise<FeatureFlag[]> {
  const { data, error } = await supabase
    .from('feature_flags')
    .select('key, enabled, maturity, label, description, updated_at')
    .order('key');
  if (error) throw error;
  return (data ?? []) as FeatureFlag[];
}

export function useFeatureFlags() {
  const [flags, setFlags] = useState<Partial<Record<FeatureKey, FeatureFlag>> | null>(null);

  useEffect(() => {
    let active = true;
    fetchFeatureFlags()
      .then((rows) => active && setFlags(Object.fromEntries(rows.map((f) => [f.key, f]))))
      .catch((err) => {
        console.error('feature flags load failed', err);
        if (active) setFlags({});
      });
    return () => {
      active = false;
    };
  }, []);

  const isOn = useCallback((key: FeatureKey) => flags?.[key]?.enabled === true, [flags]);
  return { flags, loading: flags === null, isOn };
}
