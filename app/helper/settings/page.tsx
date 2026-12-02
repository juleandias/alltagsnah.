'use client';

import { Building2 } from 'lucide-react';
import { PageHeader } from '@/components/feedback';
import { ProfileSettings } from '@/components/profile-settings';
import { JoinTeamForm } from '@/components/helper/helper-gate';
import { useAuth } from '@/components/auth-provider';
import { NotificationPreferences } from '@/components/notifications/notification-preferences';
import { HelperProfessionalProfile } from '@/components/helper/helper-professional-profile';
import { HelperDocumentChecklist } from '@/components/helper/helper-document-checklist';

export default function HelperSettings() {
  const { memberships } = useAuth();
  const teams = memberships.filter((m) => m.role === 'helper');

  return (
    <div className="space-y-10">
      <PageHeader title="Profil" text="Ihre Kontaktdaten und Ihre Teams." />
      <ProfileSettings />
      <NotificationPreferences area="helper" />
      <HelperProfessionalProfile />
      <section>
        <h2 className="mb-4 font-display text-2xl">Nachweise und Prüfstatus</h2>
        <HelperDocumentChecklist />
      </section>
      <section>
        <h2 className="font-display text-2xl">Meine Teams</h2>
        <ul className="mt-4 space-y-3">
          {teams.map((t) => (
            <li key={t.organization_id} className="flex items-center gap-3 rounded-2xl border bg-white p-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-primary"><Building2 className="h-5 w-5" /></span>
              <span className="text-lg font-bold">{t.organizations?.name ?? 'Team'}</span>
            </li>
          ))}
        </ul>
        <h3 className="mt-8 text-lg font-bold">Weiterem Team beitreten</h3>
        <JoinTeamForm className="mt-3 max-w-md" />
      </section>
    </div>
  );
}
