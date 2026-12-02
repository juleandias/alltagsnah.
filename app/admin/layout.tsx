'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardList, FileCheck2, Gauge, HandHeart, History, KeyRound, Radio, Store, Timer, ToggleRight } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell, type NavItem } from '@/components/app-shell';
import { AREA_DENIED_MESSAGE } from '@/components/area-guard';
import { useAuth } from '@/components/auth-provider';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { homePathFor, settingsPathFor } from '@/lib/access';
import { supabase } from '@/lib/supabase';

const NAV: NavItem[] = [
  { href: '/admin', label: 'Übersicht', icon: Gauge, mobile: true },
  { href: '/admin/providers', label: 'Anbieter prüfen', icon: Store, mobile: true },
  { href: '/admin/helper-documents', label: 'Helfer prüfen', icon: FileCheck2, mobile: true },
  { href: '/admin/requests', label: 'Vermittlung', icon: ClipboardList, mobile: true },
  { href: '/admin/neighborhood-assistance', label: 'Nachbarschaftshilfe', icon: HandHeart },
  { href: '/admin/audit', label: 'Protokoll', icon: History, mobile: true },
  { href: '/admin/retention', label: 'Aufbewahrung', icon: Timer },
  { href: '/admin/flags', label: 'Funktionen', icon: ToggleRight },
  { href: '/admin/events', label: 'Systemereignisse', icon: Radio },
];

type AdminStatus = { is_admin: boolean; mfa_ok: boolean };

function AdminGate({ children }: { children: React.ReactNode }) {
  const { session, profile } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const token = session?.access_token;

  useEffect(() => {
    if (!token) return;
    (async () => {
      setFailed(false);
      const { data, error } = await supabase.rpc('my_admin_status');
      if (error || !data || typeof data !== 'object') {
        console.error('admin check failed', error);
        setFailed(true);
        return;
      }
      setStatus(data as AdminStatus);
    })();
  }, [token]);

  useEffect(() => {
    if (status && !status.is_admin) {
      toast.error(AREA_DENIED_MESSAGE, { id: 'area-denied' });
      router.replace(homePathFor(profile?.account_type));
    }
  }, [status, profile?.account_type, router]);

  if (failed) return <ErrorNotice text="Die Berechtigung konnte nicht geprüft werden. Bitte laden Sie die Seite neu." />;
  if (!status || !status.is_admin) return <LoadingBlock rows={3} />;
  if (!status.mfa_ok) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border bg-white p-8">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"><KeyRound className="h-7 w-7" /></span>
        <h1 className="mt-5 font-display text-3xl">Zwei-Faktor-Anmeldung erforderlich</h1>
        <p className="mt-3 text-lg leading-relaxed text-muted-foreground">
          Die Plattform-Verwaltung ist nur mit einer Authenticator-App zugänglich. Richten Sie sie in Ihren Kontoeinstellungen ein und melden Sie sich anschließend erneut an.
        </p>
        <Button asChild size="lg" className="mt-6">
          <Link href={`${settingsPathFor(profile?.account_type)}#sicherheit`}>Zu den Sicherheitseinstellungen</Link>
        </Button>
      </div>
    );
  }
  return <>{children}</>;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="admin" nav={NAV} areaLabel="Plattform-Verwaltung" homeHref="/admin">
      <AdminGate>{children}</AdminGate>
    </AppShell>
  );
}
