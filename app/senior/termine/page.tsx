'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Phone, UserRound } from 'lucide-react';
import { useSenior } from '@/components/senior/senior-context';
import { SeniorCard, SeniorEmpty, SeniorError, SeniorLinkButton, SeniorLoading, SeniorPageTitle } from '@/components/senior/senior-ui';
import { formatDate, formatTime } from '@/lib/format';
import { fetchSeniorAppointments, type SeniorAppointment } from '@/lib/senior-data';

export default function SeniorAppointmentsPage() {
  const { self } = useSenior();
  const [rows, setRows] = useState<SeniorAppointment[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setRows(await fetchSeniorAppointments(self.id));
    } catch (err) {
      console.error('senior appointments failed', err);
      setFailed(true);
    }
  }, [self.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <SeniorPageTitle title="Meine Termine" text="Hier sehen Sie, wann jemand zu Ihnen kommt." />
      {failed ? (
        <SeniorError text="Die Termine konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <SeniorLoading />
      ) : rows.length === 0 ? (
        <SeniorEmpty
          icon={CalendarDays}
          title="Noch keine Termine"
          text="Sobald ein Helferdienst einen Termin mit Ihnen plant, steht er hier."
          action={<SeniorLinkButton href="/senior/hilfe" className="w-full">Hilfe holen</SeniorLinkButton>}
        />
      ) : (
        <ul className="space-y-4">
          {rows.map((a) => {
            const org = a.bookings?.organizations;
            const tel = org?.phone?.replace(/[^\d+]/g, '');
            return (
              <li key={a.id}>
                <SeniorCard>
                  <p className="font-display text-3xl">{formatDate(a.starts_at, 'EEEE, d. MMMM')}</p>
                  <p className="text-2xl font-bold">{formatTime(a.starts_at)} bis {formatTime(a.ends_at)} Uhr</p>
                  <p className="mt-3 text-xl">{a.bookings?.service_categories?.name}</p>
                  <p className="mt-1 flex items-center gap-2 text-xl text-foreground/80">
                    <UserRound className="h-6 w-6" />
                    {a.profiles?.full_name ? `${a.profiles.full_name} von ${org?.name ?? 'Ihrem Helferdienst'}` : `${org?.name ?? 'Ihr Helferdienst'} – wer kommt, steht noch nicht fest`}
                  </p>
                  {tel && (
                    <SeniorLinkButton href={`tel:${tel}`} variant="outline" icon={Phone} className="mt-5 w-full sm:w-auto">
                      {org?.name} anrufen
                    </SeniorLinkButton>
                  )}
                </SeniorCard>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
