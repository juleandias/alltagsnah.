'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Mail, MessageCircle, Send, Settings2, Unplug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/components/auth-provider';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import {
  confirmWhatsAppVerification,
  createTelegramLink,
  disconnectNotificationChannel,
  loadNotificationChannels,
  loadNotificationConnections,
  loadNotificationPreferences,
  requestWhatsAppVerification,
  saveNotificationPreferences,
} from '@/lib/notification-api';
import {
  NOTIFICATION_PATHS,
  type NotificationArea,
  type NotificationChannel,
  type NotificationConnection,
  type NotificationPreferences as PreferenceValue,
} from '@/lib/notifications';

const TOPICS: { key: keyof PreferenceValue; label: string; description: string }[] = [
  { key: 'topic_appointment_reminders', label: 'Terminerinnerungen', description: 'Erinnerungen an anstehende Termine' },
  { key: 'topic_new_requests', label: 'Neue Anfragen', description: 'Neue Anfragen und Vertretungsbitten' },
  { key: 'topic_document_expiry', label: 'Dokumente und Nachweise', description: 'Ablaufende Qualifikationen und fehlende Nachweise' },
  { key: 'topic_booking_changes', label: 'Terminänderungen', description: 'Neue, geänderte oder abgesagte Termine' },
  { key: 'topic_billing', label: 'Abrechnung', description: 'Abrechnungsmitteilungen, sobald verfügbar' },
];

const DEFAULTS: PreferenceValue = {
  in_app_enabled: true,
  email_enabled: false,
  whatsapp_enabled: false,
  telegram_enabled: false,
  topic_appointment_reminders: true,
  topic_new_requests: true,
  topic_document_expiry: true,
  topic_booking_changes: true,
  topic_billing: true,
};

const STATUS_LABELS: Record<NotificationConnection['status'], string> = {
  not_connected: 'Nicht verbunden',
  pending: 'Verifizierung ausstehend',
  connected: 'Verbunden',
  disconnected: 'Getrennt',
  error: 'Fehler',
};

function channelLabel(channel: NotificationChannel | undefined) {
  if (channel?.has_error) return 'Kanal momentan fehlerhaft';
  if (!channel || !channel.active) return 'Kanal nicht konfiguriert – derzeit inaktiv';
  return 'Kanal verfügbar';
}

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
  const [connections, setConnections] = useState<NotificationConnection[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState('');
  const [telegramUrl, setTelegramUrl] = useState('');

  const load = useCallback(async () => {
    setError('');
    if (!userId) {
      setValue(null);
      setChannels(null);
      setConnections(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [preferences, channelStatus, linkedChannels] = await Promise.all([
        loadNotificationPreferences(),
        loadNotificationChannels(),
        loadNotificationConnections(),
      ]);
      setValue({ ...DEFAULTS, ...preferences });
      setChannels(channelStatus);
      setConnections(linkedChannels);
    } catch {
      setError('Ihre Kanaleinstellungen konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setValue(null);
      setChannels(null);
      setConnections(null);
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const findChannel = (name: NotificationChannel['channel']) => channels?.find((item) => item.channel === name);
  const findConnection = (name: NotificationConnection['channel']) => connections?.find((item) => item.channel === name);
  const update = (key: keyof PreferenceValue, checked: boolean) => {
    setValue((current) => current ? { ...current, [key]: checked } : null);
  };

  const save = async () => {
    if (!value) return;
    setSaving(true);
    setError('');
    setStatusMessage('');
    try {
      await saveNotificationPreferences(value);
      await load();
      setStatusMessage('Ihre Einstellungen wurden gespeichert.');
    } catch {
      setError('Die Einstellungen konnten nicht gespeichert werden. Externe Kanäle benötigen eine aktive Verbindung und Ihre Zustimmung.');
    } finally {
      setSaving(false);
    }
  };

  const startWhatsApp = async () => {
    if (!consent || !phone.trim()) return;
    setBusy('whatsapp');
    setError('');
    setStatusMessage('');
    try {
      await requestWhatsAppVerification(phone, consent);
      await load();
      setStatusMessage('Ein Verifizierungscode wurde vorgemerkt. Bei nicht konfiguriertem Kanal wird keine Nachricht versendet.');
    } catch {
      setError('WhatsApp ist nicht aktiv oder die Verifizierung konnte nicht gestartet werden.');
    } finally {
      setBusy('');
    }
  };

  const verifyWhatsApp = async () => {
    setBusy('whatsapp');
    setError('');
    try {
      await confirmWhatsAppVerification(code);
      setCode('');
      await load();
      setStatusMessage('WhatsApp ist verbunden und aktiviert.');
    } catch {
      setError('Der Code ist ungültig, abgelaufen oder die Verifizierung ist noch nicht abgeschlossen.');
    } finally {
      setBusy('');
    }
  };

  const startTelegram = async () => {
    setBusy('telegram');
    setError('');
    try {
      const result = await createTelegramLink();
      setTelegramUrl(`https://t.me/${encodeURIComponent(result.bot_username)}?start=${encodeURIComponent(result.token)}`);
      setStatusMessage('Der Einmal-Link ist 10 Minuten gültig. Starten Sie damit den Alltagsnah-Bot.');
      await load();
    } catch {
      setError('Telegram ist nicht konfiguriert. Der Kanal bleibt inaktiv.');
    } finally {
      setBusy('');
    }
  };

  const disconnect = async (channel: 'whatsapp_business' | 'telegram') => {
    setBusy(channel);
    setError('');
    setStatusMessage('');
    try {
      await disconnectNotificationChannel(channel);
      if (channel === 'telegram') setTelegramUrl('');
      await load();
      setStatusMessage('Der Kanal wurde getrennt. Es werden keine weiteren Nachrichten zugestellt.');
    } catch {
      setError('Der Kanal konnte nicht getrennt werden.');
    } finally {
      setBusy('');
    }
  };

  const whatsAppChannel = findChannel('whatsapp_business');
  const telegramChannel = findChannel('telegram');
  const whatsapp = findConnection('whatsapp_business');
  const telegram = findConnection('telegram');
  const whatsappUnavailable = !whatsAppChannel?.active || whatsAppChannel.has_error;
  const telegramUnavailable = !telegramChannel?.active || telegramChannel.has_error;
  const emailActive = findChannel('email')?.active ?? false;

  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-7" data-testid="notification-preferences">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-primary">
            <Settings2 className="h-4 w-4" /> Mitteilungen
          </p>
          <h2 className="mt-2 font-display text-2xl">Ihre Kanaleinstellungen</h2>
          <p className="mt-1 max-w-2xl text-muted-foreground">
            Externe Nachrichten sind optional und enthalten nur einen kurzen Hinweis sowie einen Link in Ihren geschützten Bereich.
          </p>
        </div>
        {showInboxLink && <Button asChild variant="outline"><Link href={NOTIFICATION_PATHS[area]}>Postfach öffnen</Link></Button>}
      </div>

      {error && <div className="mt-5"><ErrorNotice text={error} onRetry={() => void load()} /></div>}
      {statusMessage && <p className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm" role="status">{statusMessage}</p>}
      {loading || !value || !channels || !connections ? (
        <div className="mt-5"><LoadingBlock rows={3} /></div>
      ) : (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <ChannelToggle
              icon={<Bell className="h-5 w-5 text-primary" />}
              title="In-App-Mitteilungen"
              description="Im geschützten Postfach der App"
              checked={value.in_app_enabled}
              onChange={(checked) => update('in_app_enabled', checked)}
              label="In-App-Mitteilungen aktivieren"
            />
            <ChannelToggle
              icon={<Mail className={`h-5 w-5 ${emailActive ? 'text-primary' : 'text-muted-foreground'}`} />}
              title="E-Mail"
              description={emailActive ? 'An Ihre bestätigte Konto-Adresse' : channelLabel(findChannel('email'))}
              checked={value.email_enabled}
              disabled={!emailActive && !value.email_enabled}
              onChange={(checked) => update('email_enabled', checked)}
              label="E-Mail-Mitteilungen aktivieren"
            />
          </div>

          <div className="mt-6 rounded-2xl border p-4 sm:p-5" data-testid="whatsapp-connection">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <MessageCircle className={`mt-1 h-5 w-5 ${whatsappUnavailable ? 'text-muted-foreground' : 'text-primary'}`} />
                <div>
                  <h3 className="font-bold">WhatsApp Business</h3>
                  <p className="text-sm text-muted-foreground" data-testid="whatsapp-status">
                    {whatsappUnavailable ? channelLabel(whatsAppChannel) : STATUS_LABELS[whatsapp?.status ?? 'not_connected']}
                    {whatsapp?.destination_hint ? ` · ${whatsapp.destination_hint}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Nicht verbundene Konten erhalten keine Nachrichten. Beim fehlenden Cloud-API-Zugang wird nichts als zugestellt gemeldet.
                  </p>
                </div>
              </div>
              {whatsapp?.status === 'connected' && !whatsappUnavailable && (
                <Button variant="outline" size="sm" onClick={() => void disconnect('whatsapp_business')} disabled={busy === 'whatsapp_business'}>
                  <Unplug className="h-4 w-4" /> Trennen
                </Button>
              )}
            </div>
            {!whatsappUnavailable && whatsapp?.status !== 'connected' && !whatsapp?.verification_pending && (
              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
                <div className="space-y-2">
                  <Label htmlFor="notification-whatsapp-phone">Mobilnummer mit Ländervorwahl</Label>
                  <Input id="notification-whatsapp-phone" type="tel" autoComplete="tel" placeholder="+49 151 12345678"
                    value={phone} onChange={(event) => setPhone(event.target.value)} disabled={busy === 'whatsapp'} />
                  <label className="flex items-start gap-2 text-sm text-muted-foreground">
                    <input className="mt-1" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                    Ich stimme WhatsApp-Mitteilungen zu und kann die Zustimmung jederzeit widerrufen.
                  </label>
                </div>
                <Button className="self-end" onClick={() => void startWhatsApp()} disabled={!consent || !phone.trim() || busy === 'whatsapp'}>
                  Code anfordern
                </Button>
              </div>
            )}
            {!whatsappUnavailable && whatsapp?.verification_pending && (
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <div className="space-y-2">
                  <Label htmlFor="notification-whatsapp-code">6-stelliger Code</Label>
                  <Input id="notification-whatsapp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                    value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
                </div>
                <Button onClick={() => void verifyWhatsApp()} disabled={code.length !== 6 || busy === 'whatsapp'}>
                  Bestätigen
                </Button>
              </div>
            )}
            {!whatsappUnavailable && whatsapp?.status === 'connected' && (
              <ChannelToggle
                icon={<Check className="h-5 w-5 text-primary" />}
                title="WhatsApp-Mitteilungen"
                description="Ihre Nummer ist verifiziert; Nachrichten enthalten keine sensiblen Angaben."
                checked={value.whatsapp_enabled}
                onChange={(checked) => update('whatsapp_enabled', checked)}
                label="WhatsApp-Mitteilungen aktivieren"
              />
            )}
          </div>

          <div className="mt-3 rounded-2xl border p-4 sm:p-5" data-testid="telegram-connection">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <Send className={`mt-1 h-5 w-5 ${telegramUnavailable ? 'text-muted-foreground' : 'text-primary'}`} />
                <div>
                  <h3 className="font-bold">Telegram</h3>
                  <p className="text-sm text-muted-foreground" data-testid="telegram-status">
                    {telegramUnavailable ? channelLabel(telegramChannel) : STATUS_LABELS[telegram?.status ?? 'not_connected']}
                    {telegram?.destination_hint ? ` · ${telegram.destination_hint}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Die Verknüpfung startet über einen einmaligen, 10 Minuten gültigen Link. Unverknüpfte Chats erhalten keine Daten.
                  </p>
                </div>
              </div>
              {telegram?.status === 'connected' && !telegramUnavailable && (
                <Button variant="outline" size="sm" onClick={() => void disconnect('telegram')} disabled={busy === 'telegram'}>
                  <Unplug className="h-4 w-4" /> Trennen
                </Button>
              )}
            </div>
            {!telegramUnavailable && telegram?.status !== 'connected' && (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button variant="outline" onClick={() => void startTelegram()} disabled={busy === 'telegram'}>
                  {busy === 'telegram' ? 'Link wird erstellt …' : 'Telegram verknüpfen'}
                </Button>
                {telegramUrl && <Button asChild><a href={telegramUrl} target="_blank" rel="noopener noreferrer">Bot öffnen</a></Button>}
              </div>
            )}
            {!telegramUnavailable && telegram?.status === 'connected' && (
              <ChannelToggle
                icon={<Check className="h-5 w-5 text-primary" />}
                title="Telegram-Mitteilungen"
                description="Nur der mit Ihrem Konto verknüpfte Chat kann Hinweise erhalten."
                checked={value.telegram_enabled}
                onChange={(checked) => update('telegram_enabled', checked)}
                label="Telegram-Mitteilungen aktivieren"
              />
            )}
          </div>

          <fieldset className="mt-6 rounded-2xl border p-4 sm:p-5">
            <legend className="px-2 font-bold">Welche Hinweise möchten Sie erhalten?</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {TOPICS.map((topic) => (
                <ChannelToggle key={topic.key} title={topic.label} description={topic.description}
                  checked={value[topic.key]} onChange={(checked) => update(topic.key, checked)} label={`${topic.label} aktivieren`} />
              ))}
            </div>
          </fieldset>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={() => void save()} disabled={saving} data-testid="button-save-notification-preferences">
              {saving ? 'Wird gespeichert …' : 'Einstellungen speichern'}
            </Button>
            <p className="text-sm text-muted-foreground">Ihre Zustimmung zu externen Mitteilungen können Sie jederzeit widerrufen.</p>
          </div>
        </>
      )}
    </section>
  );
}

function ChannelToggle({
  icon,
  title,
  description,
  checked,
  onChange,
  label,
  disabled = false,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border p-4">
      <div className="flex items-start gap-3">
        {icon}
        <div>
          <p className="font-bold">{title}</p>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}
