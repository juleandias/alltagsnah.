'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, CalendarDays, ClipboardList, HandHeart, Phone, UserRound } from 'lucide-react';
import { useSenior } from '@/components/senior/senior-context';
import { SeniorCard, SeniorError, SeniorTile } from '@/components/senior/senior-ui';
import { formatDate, formatTime } from '@/lib/format';
import { fetchActiveReminders, fetchSeniorAppointments, fetchSeniorRequests, type SeniorAppointment } from '@/lib/senior-data';

function greeting() {
  const h = new Date().getHours();
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
}

export default function SeniorHome() {
  const { self } = useSenior();
  const [next, setNext] = useState<SeniorAppointment | null | undefined>(undefined);
  const [openRequests, setOpenRequests] = useState(0);
  const [dueReminders, setDueReminders] = useState(0);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [apps, reqs, rems] = await Promise.all([
        fetchSeniorAppointments(self.id),
        fetchSeniorRequests(self.id),
        fetchActiveReminders(self.id),
      ]);
      setNext(apps[0] ?? null);
      setOpenRequests(reqs.filter((r) => ['unmatched', 'offered', 'no_match'].includes(r.matching_status)).length);
      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);
      setDueReminders(rems.filter((r) => new Date(r.due_at) <= endOfDay).length);
    } catch (err) {
      console.error('senior home load failed', err);
      setFailed(true);
    }
  }, [self.id]);

  useEffect(() => {
    load();
  }, [load]);

  const first = self.full_name.split(' ')[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl leading-tight sm:text-5xl">{greeting()}, {first}!</h1>
        <p className="mt-3 text-xl text-foreground/80">Was möchten Sie heute tun?</p>
      </div>

      {failed && <SeniorError text="Einige Angaben konnten nicht geladen werden." onRetry={load} />}

      <SeniorCard className="border-primary/40 bg-secondary/60">
        <p className="flex items-center gap-3 text-xl font-bold text-primary"><CalendarDays className="h-7 w-7" /> Ihr nächster Termin</p>
        {next === undefined ? (
          <p className="mt-3 text-xl">Wird geladen …</p>
        ) : next ? (
          <>
            <p className="mt-3 font-display text-3xl">{formatDate(next.starts_at, 'EEEE, d. MMMM')}</p>
            <p className="text-2xl font-bold">{formatTime(next.starts_at)} bis {formatTime(next.ends_at)} Uhr</p>
            <p className="mt-2 text-xl">
              {next.bookings?.service_categories?.name}
              {next.profiles?.full_name ? ` mit ${next.profiles.full_name}` : ''}
            </p>
          </>
        ) : (
          <p className="mt-3 text-xl">Zurzeit ist kein Termin geplant.</p>
        )}
      </SeniorCard>

      <div className="grid gap-4">
        <SeniorTile href="/senior/hilfe" icon={HandHeart} title="Hilfe holen" text="Einkauf, Haushalt, Begleitung und mehr" tone="strong" />
        <SeniorTile href="/senior/anfragen" icon={ClipboardList} title="Meine Anfragen" text="Sehen, ob schon jemand gefunden wurde" badge={openRequests > 0 ? `${openRequests} offen` : undefined} />
        <SeniorTile href="/senior/termine" icon={CalendarDays} title="Meine Termine" text="Wann kommt wer zu mir?" />
        <SeniorTile href="/senior/erinnerungen" icon={Bell} title="Erinnerungen" text="Woran ich denken möchte" badge={dueReminders > 0 ? `${dueReminders} heute` : undefined} />
        <SeniorTile href="/senior/notifications" icon={Bell} title="Mitteilungen" text="Änderungen an Terminen und Erinnerungen" />
        <SeniorTile href="/senior/ich" icon={UserRound} title="Meine Angaben" text="Adresse und Telefonnummer" />
        <SeniorTile href="/senior/kontakt" icon={Phone} title="Familie & Hilfe anrufen" text="Angehörige oder unser Team erreichen" />
      </div>
    </div>
  );
}
