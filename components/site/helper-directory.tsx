'use client';

import { useEffect, useState } from 'react';
import { Award, BadgeCheck, CalendarDays, MapPin, ShieldCheck } from 'lucide-react';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { HELPER_STATUS_OPTIONS, WEEK_DAYS } from '@/lib/helper-onboarding';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';

type PublicHelperProfile = {
  display_name: string;
  professional_status: string;
  service_city: string;
  service_radius_km: number;
  service_categories: string[];
  available_days: string[];
  hourly_rate: number | null;
  profile_complete: boolean;
  qualification_verified: boolean;
  insurance_reviewed: boolean;
  platform_approved: boolean;
};

const ICONS = {
  profile_complete: Award,
  qualification_verified: BadgeCheck,
  insurance_reviewed: ShieldCheck,
  platform_approved: BadgeCheck,
} as const;

const DAY_LABELS = Object.fromEntries(WEEK_DAYS.map((day) => [day.value, day.label])) as Record<string, string>;

export function HelperDirectory() {
  const [profiles, setProfiles] = useState<PublicHelperProfile[] | null>(supabaseConfigured ? null : []);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    if (!supabaseConfigured) {
      setProfiles([]);
      return;
    }
    void supabase.rpc('get_public_helper_profiles').then(({ data, error }) => {
      if (error) {
        console.error('public helper profiles load failed', error);
        setFailed(true);
        return;
      }
      setProfiles((data ?? []) as PublicHelperProfile[]);
    });
  };

  useEffect(() => {
    if (!supabaseConfigured) return;
    let active = true;
    void supabase.rpc('get_public_helper_profiles').then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.error('public helper profiles load failed', error);
        setFailed(true);
        return;
      }
      setProfiles((data ?? []) as PublicHelperProfile[]);
    });
    return () => { active = false; };
  }, []);

  if (failed) return <ErrorNotice text="Die Helferprofile konnten nicht geladen werden." onRetry={load} />;
  if (profiles === null) return <div className="grid gap-5 md:grid-cols-2"><LoadingBlock rows={1} /><LoadingBlock rows={1} /></div>;
  if (profiles.length === 0) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="Noch keine freigegebenen Helferprofile"
        text="Profile werden erst nach der Plattformprüfung angezeigt. Eingereichte, unvollständige und nicht freigegebene Profile bleiben privat."
      />
    );
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {profiles.map((profile, index) => {
        const status = HELPER_STATUS_OPTIONS.find((item) => item.value === profile.professional_status)?.label ?? 'Helfer/in';
        const indicators = [
          { key: 'profile_complete' as const, label: 'Profil vollständig' },
          { key: 'qualification_verified' as const, label: 'Qualifikation geprüft' },
          { key: 'insurance_reviewed' as const, label: 'Versicherungsnachweis geprüft' },
          { key: 'platform_approved' as const, label: 'Plattformfreigabe' },
        ].filter((item) => profile[item.key]);
        return (
          <article key={`${profile.display_name}-${profile.service_city}-${index}`} className="flex flex-col rounded-3xl border bg-white p-6 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary font-display text-2xl text-primary">
                {profile.display_name.slice(0, 1)}
              </div>
              {profile.platform_approved && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900">
                  <BadgeCheck className="h-4 w-4" aria-hidden="true" /> Freigegeben
                </span>
              )}
            </div>
            <h2 className="mt-5 font-display text-2xl">{profile.display_name}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{status}</p>
            <p className="mt-3 flex items-center gap-1.5 text-muted-foreground">
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              {profile.service_city} · bis zu {profile.service_radius_km} km
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {profile.service_categories.map((category) => (
                <span key={category} className="rounded-full border px-3 py-1 text-sm">{category}</span>
              ))}
            </div>
            <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              {profile.available_days.map((day) => DAY_LABELS[day] ?? day).join(', ')}
            </div>
            <p className="mt-4 font-bold">
              {profile.hourly_rate === null ? 'Ehrenamtlich' : `${formatPrice(profile.hourly_rate)} / Stunde`}
            </p>
            {indicators.length > 0 && (
              <ul className="mt-5 flex flex-wrap gap-2 border-t pt-4" aria-label="Bestätigte Profilmerkmale">
                {indicators.map((item) => {
                  const Icon = ICONS[item.key];
                  return (
                    <li key={item.key} className={cn('inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900')}>
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />{item.label}
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        );
      })}
    </div>
  );
}
