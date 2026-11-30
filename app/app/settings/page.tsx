'use client';

import { PageHeader } from '@/components/feedback';
import { ProfileSettings } from '@/components/profile-settings';
import { NotificationPreferences } from '@/components/notifications/notification-preferences';

export default function SettingsPage() {
  return (
    <div>
      <PageHeader title="Einstellungen" text="Ihre Kontaktdaten, damit Anbieter Sie bei Rückfragen erreichen." />
      <ProfileSettings />
      <div className="mt-10">
        <NotificationPreferences area="family" />
      </div>
    </div>
  );
}
