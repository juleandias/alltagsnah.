'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Bell, Mail, MessageCircle, Send, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/components/auth-provider';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import { loadNotificationChannels, loadNotificationPreferences, saveNotificationPreferences } from '@/lib/notification-api';
import { NOTIFICATION_PATHS, type NotificationArea, type NotificationChannel, type NotificationPreferences as PreferenceValue } from '@/lib/notifications';

export function NotificationPreferences({
  area,
  showInboxLink = true,
}: {
  area: NotificationArea;
  showInboxLink?: boolean;
}) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [value, setValue] = useState<PreferenceValue | null>(null);
  const [channels, setChannels] = useState<NotificationChannel[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    if (!userId) {
      setValue(null);
      setChannels(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [preferences, channelStatus] = await Promise.all([
        loadNotificationPreferences(),
        loadNotificationChannels(),
      ]);
      setValue(preferences);
      setChannels(channelStatus);
    } catch {
      setError('Ihre Kanaleinstellungen konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setValue(null);
    setChannels(null);
    void load();
  }, [load]);

  const emailActive = channels?.some((channel) => channel.channel === 'email' && channel.active) ?? false;
  const update = (key: keyof PreferenceValue, checked: boolean) => {
    setValue((current) => current ? { ...current, [key]: checked } : current);
  };

  const save = async () => {
    if (!value) return;
    setSaving(true);
    setError('');
    try {
      await saveNotificationPreferences(value);
      await load();
    } catch {
      setError('Die Einstellungen konnten nicht gespeichert werden. Prüfen Sie den E-Mail-Kanal und versuchen Sie es erneut.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-3xl border bg-white p-5 sm:p-7" data-testid="notification-preferences">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-primary">
            <Settings2 className="h-4 w-4" /> Mitteilungen
          </p>
          <h2 className="mt-2 font-display text-2xl">Ihre Kanaleinstellungen</h2>
          <p className="mt-1 max-w-2xl text-muted-foreground">
            E-Mails erhalten Sie nur nach Ihrer ausdrücklichen Zustimmung und an eine bestätigte Konto-Adresse.
          </p>
        </div>
        {showInboxLink && (
          <Button asChild variant="outline">
            <Link href={NOTIFICATION_PATHS[area]}>Postfach öffnen</Link>
          </Button>
        )}
      </div>

      {error && <div className="mt-5"><ErrorNotice text={error} onRetry={load} /></div>}
      {loading || !value || !channels ? (
        <div className="mt-5"><LoadingBlock rows={2} /></div>
      ) : (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-2xl border p-4">
              <div className="flex items-start gap-3">
                <Bell className="mt-1 h-5 w-5 text-primary" />
                <div>
                  <p className="font-bold">In-App-Mitteilungen</p>
                  <p className="text-sm text-muted-foreground">Im geschützten Postfach der App</p>
                </div>
              </div>
              <Switch
                checked={value.in_app_enabled}
                onCheckedChange={(checked) => update('in_app_enabled', checked)}
                aria-label="In-App-Mitteilungen aktivieren"
                data-testid="switch-notification-in-app"
              />
            </div>
            <div className="flex items-center justify-between gap-4 rounded-2xl border p-4">
              <div className="flex items-start gap-3">
                <Mail className={`mt-1 h-5 w-5 ${emailActive ? 'text-primary' : 'text-muted-foreground'}`} />
                <div>
                  <p className="font-bold">E-Mail</p>
                  <p className="text-sm text-muted-foreground">
                    {emailActive ? 'Nur an Ihre bestätigte Konto-Adresse' : 'Der E-Mail-Kanal ist nicht eingerichtet'}
                  </p>
                </div>
              </div>
              <Switch
                checked={value.email_enabled}
                disabled={!emailActive && !value.email_enabled}
                onCheckedChange={(checked) => update('email_enabled', checked)}
                aria-label="E-Mail-Mitteilungen aktivieren"
                data-testid="switch-notification-email"
              />
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-2xl bg-muted/70 p-4 text-sm text-muted-foreground" data-testid="channel-whatsapp-disabled">
              <MessageCircle className="h-5 w-5 shrink-0" />
              <span><strong className="text-foreground">WhatsApp Business:</strong> derzeit nicht verfügbar</span>
            </div>
            <div className="flex items-center gap-3 rounded-2xl bg-muted/70 p-4 text-sm text-muted-foreground" data-testid="channel-telegram-disabled">
              <Send className="h-5 w-5 shrink-0" />
              <span><strong className="text-foreground">Telegram:</strong> derzeit nicht verfügbar</span>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={() => void save()} disabled={saving} data-testid="button-save-notification-preferences">
              {saving ? 'Wird gespeichert …' : 'Einstellungen speichern'}
            </Button>
            <p className="text-sm text-muted-foreground">
              Sie können Ihre Zustimmung zu E-Mail-Mitteilungen jederzeit widerrufen.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
