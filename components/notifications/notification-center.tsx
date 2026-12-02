'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Mail, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { useAuth } from '@/components/auth-provider';
import { NotificationPreferences } from '@/components/notifications/notification-preferences';
import { formatDateTime } from '@/lib/format';
import {
  loadNotificationChannels,
  loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  retryNotificationEmail,
} from '@/lib/notification-api';
import {
  SETTINGS_PATHS,
  type NotificationArea,
  type NotificationChannel,
  type NotificationRow,
} from '@/lib/notifications';

const AREA_PREFIX: Record<NotificationArea, string> = {
  family: '/app/',
  senior: '/senior/',
  helper: '/helper/',
  provider: '/provider/',
};

const DELIVERY_STATUS: Record<NotificationRow['deliveries'][number]['status'], string> = {
  pending: 'Wartet auf Versand',
  sending: 'Wird gesendet',
  sent: 'Vom Anbieter angenommen',
  delivered: 'Zugestellt',
  failed: 'Fehlgeschlagen',
  disabled: 'Deaktiviert',
  not_configured: 'Nicht konfiguriert',
};

const CHANNEL_LABEL: Record<NotificationRow['deliveries'][number]['channel'], string> = {
  email: 'E-Mail',
  whatsapp_business: 'WhatsApp',
  telegram: 'Telegram',
};

const EMAIL_ERRORS: Record<string, string> = {
  provider_unavailable: 'Der Nachrichtendienst ist vorübergehend nicht erreichbar.',
  recipient_unavailable: 'Für dieses Konto liegt keine bestätigte E-Mail-Adresse vor.',
  bad_destination: 'Der geschützte Link konnte nicht erstellt werden.',
  rate_limited: 'Der Nachrichtendienst hat die Nachricht vorübergehend begrenzt.',
  provider_rejected: 'Der Nachrichtendienst hat die Nachricht abgelehnt.',
  not_linked: 'Der Kanal ist nicht verbunden.',
  consent_missing: 'Die Zustimmung für diesen Kanal fehlt.',
};

function canOpenPath(path: string, area: NotificationArea) {
  return path.startsWith(AREA_PREFIX[area]) && !path.startsWith('//') && !path.includes('\\');
}

export function NotificationCenter({ area }: { area: NotificationArea }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const router = useRouter();
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [channels, setChannels] = useState<NotificationChannel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const reload = useCallback(async () => {
    setFailed(false);
    if (!userId) {
      setRows(null);
      setChannels(null);
      return;
    }
    try {
      const [notifications, channelStatus] = await Promise.all([
        loadNotifications(0),
        loadNotificationChannels(),
      ]);
      setRows(notifications);
      setHasMore(notifications.length === 100);
      setChannels(channelStatus);
    } catch {
      setFailed(true);
    }
  }, [userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setRows(null);
      setChannels(null);
      setMessage('');
      void reload();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  const markReadAndOpen = async (row: NotificationRow) => {
    if (!canOpenPath(row.secure_path, area)) {
      setMessage('Dieser Link führt nicht in Ihren geschützten Bereich.');
      return;
    }
    setBusy(row.id);
    setMessage('');
    try {
      if (!row.read_at) {
        await markNotificationRead(row.id);
        setRows((current) => current?.map((item) => item.id === row.id ? { ...item, read_at: new Date().toISOString() } : item) ?? null);
      }
      router.push(row.secure_path);
    } catch {
      setMessage('Die Mitteilung konnte nicht geöffnet werden. Bitte versuchen Sie es erneut.');
    } finally {
      setBusy(null);
    }
  };

  const markRead = async (row: NotificationRow) => {
    if (row.read_at) return;
    setBusy(row.id);
    setMessage('');
    try {
      await markNotificationRead(row.id);
      setRows((current) => current?.map((item) => item.id === row.id
        ? { ...item, read_at: new Date().toISOString() }
        : item) ?? null);
    } catch {
      setMessage('Die Mitteilung konnte nicht als gelesen markiert werden.');
    } finally {
      setBusy(null);
    }
  };

  const markAllRead = async () => {
    setMarkingAll(true);
    setMessage('');
    try {
      await markAllNotificationsRead();
      const readAt = new Date().toISOString();
      setRows((current) => current?.map((row) => ({ ...row, read_at: row.read_at ?? readAt })) ?? null);
      setMessage('Alle Mitteilungen wurden als gelesen markiert.');
    } catch {
      setMessage('Mitteilungen konnten nicht als gelesen markiert werden.');
    } finally {
      setMarkingAll(false);
    }
  };

  const loadMore = async () => {
    if (!rows || loadingMore) return;
    setLoadingMore(true);
    setMessage('');
    try {
      const next = await loadNotifications(rows.length);
      setRows((current) => current ? [...current, ...next] : next);
      setHasMore(next.length === 100);
    } catch {
      setMessage('Ältere Mitteilungen konnten nicht geladen werden.');
    } finally {
      setLoadingMore(false);
    }
  };

  const retry = async (deliveryId: string) => {
    setBusy(deliveryId);
    setMessage('');
    try {
      await retryNotificationEmail(deliveryId);
      setMessage('Der erneute Versand wurde vorgemerkt.');
      await reload();
    } catch {
      setMessage('Der erneute Versand ist derzeit nicht möglich.');
    } finally {
      setBusy(null);
    }
  };

  const unreadCount = rows?.filter((row) => !row.read_at).length ?? 0;

  return (
    <div className="space-y-8" data-testid={`notification-center-${area}`}>
      <PageHeader
        title="Mitteilungen"
        text="Termin- und Betreuungshinweise in Ihrem geschützten Bereich."
        action={<div className="flex flex-wrap gap-2">
          {unreadCount > 0 && <Button variant="outline" onClick={() => void markAllRead()} disabled={markingAll}>
            {markingAll ? 'Wird markiert …' : 'Alle als gelesen markieren'}
          </Button>}
          <Button asChild variant="outline"><Link href={SETTINGS_PATHS[area]}>Einstellungen</Link></Button>
        </div>}
      />

      <NotificationPreferences area={area} showInboxLink={false} />

      {message && <p role="status" className="rounded-xl border bg-white p-4 text-sm" data-testid="notification-action-status">{message}</p>}
      {failed ? (
        <ErrorNotice text="Ihre Mitteilungen konnten nicht geladen werden." onRetry={() => void reload()} />
      ) : rows === null ? (
        <LoadingBlock rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="Noch keine Mitteilungen"
          text="Wenn ein Termin oder eine vereinbarte Erinnerung aktualisiert wird, erscheint hier ein Hinweis."
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-3xl border bg-white" data-testid="notification-list">
          {rows.map((row) => {
            const validPath = canOpenPath(row.secure_path, area);
            return (
              <li key={row.id} className={`p-5 sm:p-6 ${row.read_at ? '' : 'bg-secondary/30'}`} data-testid={`notification-row-${row.id}`}>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!row.read_at && <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-label="Ungelesen" />}
                      <h2 className="text-lg font-bold">{row.title}</h2>
                    </div>
                    <p className="mt-2 text-foreground/80">{row.body}</p>
                    <p className="mt-2 text-sm text-muted-foreground">{formatDateTime(row.created_at)}</p>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                      <span className="font-semibold text-primary"><Check className="mr-1 inline h-4 w-4" />In-App verfügbar</span>
                      {row.deliveries?.map((delivery) => (
                        <span key={delivery.id} className="text-muted-foreground" data-testid={`delivery-status-${delivery.id}`}>
                          {delivery.channel === 'email' ? <Mail className="mr-1 inline h-4 w-4" /> : null}
                          {CHANNEL_LABEL[delivery.channel]}: {DELIVERY_STATUS[delivery.status]}
                          {delivery.error_code && ` · ${EMAIL_ERRORS[delivery.error_code] ?? 'Versand fehlgeschlagen.'}`}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    {!row.read_at && <Button variant="outline" onClick={() => void markRead(row)} disabled={busy === row.id}>
                      Als gelesen markieren
                    </Button>}
                    {row.deliveries?.filter((delivery) => delivery.status === 'failed' && delivery.retryable).map((delivery) => (
                      <Button key={delivery.id} variant="outline" onClick={() => void retry(delivery.id)}
                        disabled={busy === delivery.id || !channels?.some((channel) => channel.channel === delivery.channel && channel.active)}
                        data-testid={`button-retry-${delivery.channel}-${row.id}`}>
                        <RefreshCw className="h-4 w-4" /> {CHANNEL_LABEL[delivery.channel]} erneut versuchen
                      </Button>
                    ))}
                    <Button
                      onClick={() => void markReadAndOpen(row)}
                      disabled={busy === row.id || !validPath}
                      data-testid={`button-open-notification-${row.id}`}
                    >
                      {busy === row.id ? 'Wird geöffnet …' : 'Geschützten Bereich öffnen'}
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!failed && rows && rows.length > 0 && hasMore && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? 'Wird geladen …' : 'Ältere Mitteilungen laden'}
          </Button>
        </div>
      )}
    </div>
  );
}
