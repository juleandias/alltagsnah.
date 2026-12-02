'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, BadgeCheck, CheckCircle2, Clock3, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import { HELPER_STATUS_OPTIONS } from '@/lib/helper-onboarding';
import { supabase } from '@/lib/supabase';

type HelperProfile = {
  full_name: string;
  professional_status: string;
  service_city: string;
  profile_status: 'pending' | 'approved' | 'changes_requested' | 'rejected';
  profile_complete: boolean;
  qualification_verified: boolean;
  insurance_reviewed: boolean;
  platform_approved: boolean;
  review_note: string;
  hourly_rate: number | null;
};

const STATUS_LABELS: Record<HelperProfile['profile_status'], string> = {
  pending: 'Wartet auf Plattformprüfung',
  approved: 'Vom Plattformteam freigegeben',
  changes_requested: 'Änderungen angefragt',
  rejected: 'Nicht freigegeben',
};

export function HelperProfessionalProfile() {
  const router = useRouter();
  const [profile, setProfile] = useState<HelperProfile | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.rpc('get_my_helper_professional_profile');
    if (error) {
      console.error('helper professional profile load failed', error);
      setFailed(true);
      return;
    }
    setProfile(data as HelperProfile | null);
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.rpc('get_my_helper_professional_profile').then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.error('helper professional profile load failed', error);
        setFailed(true);
        return;
      }
      setProfile(data as HelperProfile | null);
    });
    return () => { active = false; };
  }, []);

  const startProfessionalOnboarding = async () => {
    setStarting(true);
    setStartError('');
    const { error } = await supabase.rpc('restart_my_helper_professional_onboarding');
    setStarting(false);
    if (error) {
      console.error('helper professional onboarding start failed', error);
      setStartError('Die Einrichtung konnte nicht gestartet werden. Bitte versuchen Sie es erneut.');
      return;
    }
    router.push('/onboarding');
  };

  if (failed) return <ErrorNotice text="Ihr Helferprofil konnte nicht geladen werden." onRetry={load} />;
  if (profile === undefined) return <LoadingBlock rows={2} />;
  if (!profile) {
    return (
      <section className="rounded-3xl border bg-white p-5 sm:p-7">
        <h2 className="font-display text-2xl">Professionelles Helferprofil</h2>
        <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">
          Ergänzen Sie Leistungen, Einsatzgebiet und Verfügbarkeit. Das Profil bleibt bis zur Plattformprüfung privat.
        </p>
        <Button type="button" onClick={startProfessionalOnboarding} disabled={starting} className="mt-5 min-h-12">
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Profil einrichten <ArrowRight className="h-4 w-4" />
        </Button>
        {startError && <p className="mt-3 text-sm font-semibold text-destructive" role="alert">{startError}</p>}
      </section>
    );
  }

  const statusLabel = HELPER_STATUS_OPTIONS.find((item) => item.value === profile.professional_status)?.label ?? profile.professional_status;
  const indicators = [
    { visible: profile.profile_complete, label: 'Profil vollständig', icon: CheckCircle2 },
    { visible: profile.qualification_verified, label: 'Qualifikation geprüft', icon: BadgeCheck },
    { visible: profile.insurance_reviewed, label: 'Versicherungsnachweis geprüft', icon: ShieldCheck },
    { visible: profile.platform_approved, label: 'Plattformfreigabe', icon: BadgeCheck },
  ].filter((item) => item.visible);
  const canRevise = profile.profile_status === 'changes_requested' || profile.profile_status === 'rejected';

  return (
    <section className="rounded-3xl border bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl">Professionelles Helferprofil</h2>
          <p className="mt-2 text-muted-foreground">Berufsstatus: {statusLabel} · {profile.service_city}</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-950">
          <Clock3 className="h-4 w-4" aria-hidden="true" />
          {STATUS_LABELS[profile.profile_status]}
        </span>
      </div>
      {canRevise && (
        <Button type="button" onClick={startProfessionalOnboarding} disabled={starting} className="mt-5 min-h-12">
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Profil bearbeiten und erneut einreichen <ArrowRight className="h-4 w-4" />
        </Button>
      )}
      {startError && <p className="mt-3 text-sm font-semibold text-destructive" role="alert">{startError}</p>}
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Bestätigungsmerkmale erscheinen nur, wenn die Plattform den jeweiligen Status gespeichert hat. Ein Upload allein gilt nicht als Prüfung.
      </p>
      {indicators.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Bestätigte Profilmerkmale">
          {indicators.map((item) => (
            <li key={item.label} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-900">
              <item.icon className="h-4 w-4" aria-hidden="true" />{item.label}
            </li>
          ))}
        </ul>
      )}
      {profile.review_note && (
        <p className="mt-4 rounded-2xl border bg-muted/40 p-4 text-sm leading-relaxed">
          <strong>Rückmeldung des Plattformteams:</strong> {profile.review_note}
        </p>
      )}
    </section>
  );
}
