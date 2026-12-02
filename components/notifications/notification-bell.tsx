'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Check, CheckCheck, Loader2 } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';
import {
  loadRecentNotifications,
  loadUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/lib/notification-api';
import {
  NOTIFICATION_PATHS,
  type NotificationArea,
  type NotificationRow,
} from '@/lib/notifications';

const PATH_PREFIX: Record<NotificationArea, string> = {
  family: '/app/',
  senior: '/senior/',
  helper: '/helper/',
  provider: '/provider/',
};

function safePath(path: string, area: NotificationArea) {
  return path.startsWith(PATH_PREFIX[area]) && !path.startsWith('//') && !path.includes('\\');
}

export function NotificationBell({ area }: { area: NotificationArea }) {
  const { session } = useAuth();
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const refreshCount = useCallback(async () => {
    if (!session?.user.id) {
      setCount(0);
      return;
    }
    try {
      setCount(await loadUnreadNotificationCount());
    } catch {
      // Keep the last known count; temporary network errors should not hide it.
    }
  }, [session?.user.id]);

  const loadRecent = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [notifications, unread] = await Promise.all([
        loadRecentNotifications(5),
        loadUnreadNotificationCount(),
      ]);
      setRows(notifications);
      setCount(unread);
    } catch {
      setError('Mitteilungen konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void refreshCount(), 0);
    const timer = window.setInterval(() => void refreshCount(), 60_000);
    const onNotificationsChanged = () => void refreshCount();
    window.addEventListener('alltagsnah:notifications-changed', onNotificationsChanged);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
      window.removeEventListener('alltagsnah:notifications-changed', onNotificationsChanged);
    };
  }, [refreshCount]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => void loadRecent(), 0);
    return () => window.clearTimeout(timer);
  }, [open, loadRecent]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const markRead = async (row: NotificationRow) => {
    if (row.read_at) return;
    setBusy(row.id);
    try {
      await markNotificationRead(row.id);
      setRows((current) => current.map((item) => item.id === row.id ? { ...item, read_at: new Date().toISOString() } : item));
      setCount((current) => Math.max(0, current - 1));
    } catch {
      setError('Mitteilung konnte nicht als gelesen markiert werden.');
    } finally {
      setBusy(null);
    }
  };

  const openRow = async (row: NotificationRow) => {
    if (!safePath(row.secure_path, area)) return;
    if (!row.read_at) await markRead(row);
    setOpen(false);
    router.push(row.secure_path);
  };

  const markAll = async () => {
    setBusy('all');
    try {
      await markAllNotificationsRead();
      setRows((current) => current.map((row) => ({ ...row, read_at: row.read_at ?? new Date().toISOString() })));
      setCount(0);
    } catch {
      setError('Mitteilungen konnten nicht als gelesen markiert werden.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative" ref={root}>
      <Button
        variant="ghost"
        size="icon"
        className="relative h-11 w-11"
        aria-label={`Mitteilungen${count ? `, ${count} ungelesen` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        data-testid="notification-bell"
      >
        <Bell className="h-5 w-5" aria-hidden />
        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-bold leading-none text-destructive-foreground" aria-hidden>
            {count > 99 ? '99+' : count}
          </span>
        )}
      </Button>
      {open && (
        <section
          className="absolute right-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-card shadow-lift"
          role="dialog"
          aria-label="Letzte Mitteilungen"
          data-testid="notification-bell-panel"
        >
          <div className="flex items-center justify-between border-b p-4">
            <div>
              <h2 className="font-bold">Mitteilungen</h2>
              <p className="text-sm text-muted-foreground">{count} ungelesen</p>
            </div>
            {count > 0 && (
              <Button variant="ghost" size="sm" onClick={() => void markAll()} disabled={busy === 'all'} aria-label="Alle als gelesen markieren">
                {busy === 'all' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}
              </Button>
            )}
          </div>
          {error && <p className="px-4 py-3 text-sm text-destructive" role="status">{error}</p>}
          {loading ? (
            <div className="flex items-center justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Lädt" /></div>
          ) : rows.length ? (
            <ul className="max-h-[min(60vh,28rem)] divide-y overflow-y-auto">
              {rows.map((row) => (
                <li key={row.id} className={row.read_at ? '' : 'bg-primary/5'}>
                  <button
                    type="button"
                    className="block min-h-16 w-full px-4 py-3 text-left hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    onClick={() => void openRow(row)}
                    disabled={!safePath(row.secure_path, area) || busy === row.id}
                  >
                    <span className="flex items-start gap-2">
                      {!row.read_at ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Ungelesen" /> : <span className="w-2 shrink-0" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{row.title}</span>
                        <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{row.body}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">{formatDateTime(row.created_at)}</span>
                      </span>
                    </span>
                  </button>
                  {!row.read_at && (
                    <button type="button" className="mx-4 mb-2 inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-accent"
                      onClick={() => void markRead(row)} disabled={busy === row.id}>
                      <Check className="h-3.5 w-3.5" /> Als gelesen markieren
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : !error ? <p className="p-5 text-sm text-muted-foreground">Noch keine Mitteilungen vorhanden.</p> : null}
          <div className="border-t p-3">
            <Link className="block rounded-lg px-3 py-2 text-center text-sm font-bold text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              href={NOTIFICATION_PATHS[area]} onClick={() => setOpen(false)}>
              Alle Mitteilungen anzeigen
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
