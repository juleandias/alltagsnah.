'use client';

import { useEffect, useState } from 'react';
import { FutureCareInterestView } from '@/components/site/future-care-interest-view';
import {
  type FutureCareAvailability,
  type FutureCareCategory,
  type FutureCareFieldErrors,
  type FutureCareInterestValues,
  validateFutureCareInterest,
} from '@/lib/future-care-interest';

const INITIAL_VALUES: FutureCareInterestValues = {
  postalCode: '',
  category: '',
  desiredStartDate: '',
  contactPreference: 'email',
  contactDetail: '',
  careLevel: '',
  callbackRequested: false,
  privacyConsent: false,
  careLevelConsent: false,
  honeypot: '',
};

const DATABASE_CATEGORY: Record<FutureCareCategory, string> = {
  'ambulante-pflege': 'ambulante_pflege',
  tagespflege: 'tagespflege',
  kurzzeitpflege: 'kurzzeitpflege',
  'vollstationaere-pflege': 'vollstationaere_pflege',
  'betreutes-wohnen': 'betreutes_wohnen',
};

export function FutureCareInterestForm() {
  const [availability, setAvailability] = useState<FutureCareAvailability>('checking');
  const [values, setValues] = useState<FutureCareInterestValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<FutureCareFieldErrors>({});

  useEffect(() => {
    let active = true;
    const hasSupabaseConfig = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );

    if (!hasSupabaseConfig) {
      setAvailability('disabled');
      return () => {
        active = false;
      };
    }

    void import('@/lib/supabase')
      .then(async ({ supabase }) => {
        const { data, error } = await supabase
          .from('feature_flags')
          .select('enabled, maturity')
          .eq('key', 'future_care_interest')
          .maybeSingle();
        if (error) throw error;
        if (active) {
          setAvailability(data?.enabled === true && data.maturity !== 'planned' ? 'enabled' : 'disabled');
        }
      })
      .catch(() => {
        if (active) setAvailability('error');
      });

    return () => {
      active = false;
    };
  }, []);

  const updateField = <K extends keyof FutureCareInterestValues>(
    field: K,
    value: FutureCareInterestValues[K]
  ) => {
    setValues((current) => ({
      ...current,
      [field]: value,
      ...(field === 'callbackRequested' && value ? { contactPreference: 'phone' as const } : {}),
      ...(field === 'contactPreference' && value === 'email' ? { callbackRequested: false } : {}),
      ...(field === 'careLevel' && value === '' ? { careLevelConsent: false } : {}),
    }));
    setErrors((current) => {
      const next = { ...current, [field]: undefined, form: undefined };
      if (field === 'careLevel' && value === '') next.careLevelConsent = undefined;
      if (field === 'contactPreference') next.callbackRequested = undefined;
      return next;
    });
  };

  const submit = async () => {
    if (availability !== 'enabled') return;

    const nextErrors = validateFutureCareInterest(values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    if (!values.category) return;

    setErrors({});
    setAvailability('submitting');
    try {
      const { supabase } = await import('@/lib/supabase');
      const { error } = await supabase.rpc('submit_future_care_interest', {
        p_postal_code: values.postalCode.trim(),
        p_service_category: DATABASE_CATEGORY[values.category],
        p_desired_start_date: values.desiredStartDate,
        p_contact_preference: values.contactPreference,
        p_contact_email: values.contactPreference === 'email' ? values.contactDetail.trim() : null,
        p_contact_phone: values.contactPreference === 'phone' ? values.contactDetail.trim() : null,
        p_care_level: values.careLevel ? Number(values.careLevel) : null,
        p_callback_requested: values.callbackRequested,
        p_privacy_consent: values.privacyConsent,
        p_care_level_consent: values.careLevelConsent,
        p_honeypot: values.honeypot,
      });

      if (error) {
        if (error.message.includes('feature_disabled')) {
          setAvailability('disabled');
          setErrors({ form: 'Diese Möglichkeit ist derzeit nicht geöffnet. Ihre Angaben wurden nicht übermittelt.' });
        } else if (error.message.includes('duplicate_submission')) {
          setAvailability('enabled');
          setErrors({ form: 'Für diese Kontaktangabe wurde kürzlich bereits eine Interessensbekundung gesendet.' });
        } else {
          setAvailability('enabled');
          setErrors({ form: 'Ihre Interessensbekundung konnte gerade nicht gesendet werden. Bitte versuchen Sie es später erneut.' });
        }
        return;
      }

      setAvailability('submitted');
    } catch {
      setAvailability('enabled');
      setErrors({ form: 'Ihre Interessensbekundung konnte gerade nicht gesendet werden. Bitte versuchen Sie es später erneut.' });
    }
  };

  return (
    <FutureCareInterestView
      availability={availability}
      values={values}
      onUpdate={updateField}
      errors={errors}
      onSubmit={() => void submit()}
    />
  );
}
