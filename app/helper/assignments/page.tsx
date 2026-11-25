'use client';

import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { AssignmentCard } from '@/components/helper/assignment-card';
import { groupAssignments, useAssignments } from '@/components/helper/data';
import { cn } from '@/lib/utils';

const TABS = [
  { key: 'upcoming', label: 'Kommend' },
  { key: 'todo', label: 'Nachweis fehlt' },
  { key: 'done', label: 'Erledigt' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export default function HelperAssignments() {
  const { assignments, failed, reload } = useAssignments();
  const [tab, setTab] = useState<TabKey>('upcoming');
  const groups = assignments ? groupAssignments(assignments) : null;
  const list = groups ? (tab === 'upcoming' ? [...groups.today, ...groups.upcoming] : groups[tab]) : [];

  return (
    <div>
      <PageHeader title="Alle Einsätze" text="Ihre geplanten und erledigten Einsätze." />
      <div role="tablist" className="mb-6 flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'whitespace-nowrap rounded-full px-5 py-2.5 font-bold transition-colors',
              tab === t.key ? 'bg-primary text-primary-foreground' : 'bg-white text-foreground/80 ring-1 ring-border hover:bg-accent'
            )}
          >
            {t.label}
            {groups && <span className="ml-2 opacity-80">{t.key === 'upcoming' ? groups.today.length + groups.upcoming.length : groups[t.key].length}</span>}
          </button>
        ))}
      </div>

      {failed && <ErrorNotice text="Ihre Einsätze konnten nicht geladen werden." onRetry={reload} />}
      {!failed && !groups && <LoadingBlock />}
      {groups && list.length === 0 && (
        <EmptyState icon={CalendarDays} title="Keine Einsätze" text="In dieser Liste ist gerade nichts zu sehen." />
      )}
      {groups && list.length > 0 && (
        <div className="space-y-3">
          {list.map((a) => <AssignmentCard key={a.appointment_id} a={a} />)}
        </div>
      )}
    </div>
  );
}
