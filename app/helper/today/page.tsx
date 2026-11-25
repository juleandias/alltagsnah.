'use client';

import { CircleAlert as AlertCircle, CalendarCheck, Sun } from 'lucide-react';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { AssignmentCard } from '@/components/helper/assignment-card';
import { groupAssignments, useAssignments } from '@/components/helper/data';
import { useAuth } from '@/components/auth-provider';
import { formatDate } from '@/lib/format';

export default function HelperToday() {
  const { profile } = useAuth();
  const { assignments, failed, reload } = useAssignments();
  const firstName = profile?.full_name?.split(' ')[0];
  const groups = assignments ? groupAssignments(assignments) : null;

  return (
    <div>
      <p className="text-lg font-bold text-primary">{formatDate(new Date().toISOString())}</p>
      <h1 className="mt-1 font-display text-3xl sm:text-4xl">{firstName ? `Hallo ${firstName}` : 'Hallo'}</h1>

      {failed && <div className="mt-6"><ErrorNotice text="Ihre Einsätze konnten nicht geladen werden." onRetry={reload} /></div>}
      {!failed && !groups && <div className="mt-8"><LoadingBlock /></div>}

      {groups && (
        <div className="mt-8 space-y-10">
          {groups.todo.length > 0 && (
            <section>
              <h2 className="flex items-center gap-2 font-display text-2xl text-amber-900">
                <AlertCircle className="h-6 w-6" /> Bitte dokumentieren
              </h2>
              <p className="mt-1 text-muted-foreground">Diese Einsätze brauchen noch einen Leistungsnachweis.</p>
              <div className="mt-4 space-y-3">
                {groups.todo.map((a) => <AssignmentCard key={a.appointment_id} a={a} />)}
              </div>
            </section>
          )}

          <section>
            <h2 className="flex items-center gap-2 font-display text-2xl"><Sun className="h-6 w-6 text-primary" /> Heute</h2>
            <div className="mt-4 space-y-3">
              {groups.today.length === 0 ? (
                <EmptyState icon={CalendarCheck} title="Heute keine weiteren Einsätze" text="Neue Einsätze erscheinen hier, sobald Ihr Dienst sie Ihnen zuteilt." />
              ) : (
                groups.today.map((a) => <AssignmentCard key={a.appointment_id} a={a} showDate={false} />)
              )}
            </div>
          </section>

          {groups.upcoming.length > 0 && (
            <section>
              <h2 className="font-display text-2xl">Demnächst</h2>
              <div className="mt-4 space-y-3">
                {groups.upcoming.slice(0, 5).map((a) => <AssignmentCard key={a.appointment_id} a={a} />)}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
