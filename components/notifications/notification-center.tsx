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
import { loadNotificationChannels, loadNotifications, markNotificationRead, retryNotificationEmail } from '@/lib/notification-api';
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

const EMAIL_STATUS: Record<NonNullable<NotificationRow['email_status']>, string> = {
  pending: 'E-Mail wartet auf Versand',
  sending: 'E-Mail wird gesendet',
  delivered: 'E-Mail zugestellt',
  failed: 'E-Mail fehlgeschlagen',
  disabled: 'E-Mail deaktiviert',
  not_configured: 'E-Mail nicht eingerichtet',
};

const EMAIL_ERRORS: Record<string, string> = {
  provider_unavailable: 'Der E-Mail-Dienst ist vorübergehend nicht erreichbar.',
  recipient_unavailable: 'Für dieses Konto liegt keine bestätigte E-Mail-Adresse vor.',
  bad_destination: 'Der geschützte Link konnte nicht erstellt werden.',
  rate_limited: 'Der E-Mail-Dienst hat den Versand vorübergehend begrenzt.',
  provider_rejected: 'Der E-Mail-Dienst hat die Nachricht abgelehnt.',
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

  const reload = useCallback(async () => {
    setFailed(false);
    if (!userId) {
      setRows(null);
      setChannels(null);
      return;
    }
    try {
      const [notifications, channelStatus] = await Promise.all([
        loadNotifications(),
        loadNotificationChannels(),
      ]);
      setRows(notifications);
      setChannels(channelStatus);
    } catch {
      setFailed(true);
    }
  }, [userId]);

  useEffect(() => {
    setRows(null);
    setChannels(null);
    setMessage('');
    void reload();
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

  const retry = async (row: NotificationRow) => {
    if (!row.email_delivery_id) return;
    setBusy(row.id);
    setMessage('');
    try {
      await retryNotificationEmail(row.email_delivery_id);
      setRows((current) => current?.map((item) => item.id === row.id
        ? { ...item, email_status: 'pending', email_error_code: null, email_retryable: false }
        : item) ?? null);
      setMessage('Die E-Mail wurde für einen erneuten Versuch vorgemerkt.');
    } catch {
      setMessage('Der erneute E-Mail-Versuch ist derzeit nicht möglich.');
    } finally {
      setBusy(null);
    }
  };

  const emailActive = channels?.some((channel) => channel.channel === 'email' && channel.active) ?? false;

  return (
    <div className="space-y-8" data-testid={`notification-center-${area}`}>
      <PageHeader
        title="Mitteilungen"
        text="Termin- und Betreuungshinweise in Ihrem geschützten Bereich."
        action={<Button asChild variant="outline"><Link href={SETTINGS_PATHS[area]}>Einstellungen</Link></Button>}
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
                      {row.email_status && (
                        <span className="text-muted-foreground" data-testid={`email-status-${row.id}`}>
                          <Mail className="mr-1 inline h-4 w-4" />
                          {EMAIL_STATUS[row.email_status]}
                          {row.email_error_code && ` · ${EMAIL_ERRORS[row.email_error_code] ?? 'Versand fehlgeschlagen.'}`}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    {row.email_status === 'failed' && row.email_retryable && emailActive && (
                      <Button
                        variant="outline"
                        onClick={() => void retry(row)}
                        disabled={busy === row.id}
                        data-testid={`button-retry-email-${row.id}`}
                      >
                        <RefreshCw className="h-4 w-4" /> E-Mail erneut versuchen
                      </Button>
                    )}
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
    </div>
  );
}
