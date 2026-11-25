'use client';

import { createContext, useContext } from 'react';
import type { CareRecipient } from '@/lib/types';

export const SUPPORT_PHONE = '05971 000000';
export const SUPPORT_PHONE_HREF = 'tel:+495971000000';
export const SUPPORT_EMAIL = 'hallo@alltagsnah.de';

type SeniorContextValue = { self: CareRecipient; reload: () => Promise<void> };

export const SeniorContext = createContext<SeniorContextValue | null>(null);

export function useSenior() {
  const ctx = useContext(SeniorContext);
  if (!ctx) throw new Error('useSenior must be used inside the senior layout');
  return ctx;
}
