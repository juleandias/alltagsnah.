'use client';

import { PageHeader } from '@/components/feedback';
import { ProfileSettings } from '@/components/profile-settings';

export default function SettingsPage() {
  return (
    <div>
      <PageHeader title="Einstellungen" text="Ihre Kontaktdaten, damit Anbieter Sie bei Rückfragen erreichen." />
      <ProfileSettings />
    </div>
  );
}
