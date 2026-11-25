'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Bell, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AssistantBox, type Interpretation } from '@/components/assistant/assistant-box';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, LoadingBlock, PageHeader } from '@/components/feedback';
import { ReminderDialog, type ReminderPrefill } from '@/components/family/reminder-dialog';
import { MaturityBadge } from '@/components/maturity-badge';
import { useFeatureFlags } from '@/lib/feature-flags';
import { fetchRecipientRefs, type RecipientRef } from '@/lib/queries';

function requestHref(r: Interpretation, text: string) {
  const q = new URLSearchParams();
  if (r.category_slug) q.set('leistung', r.category_slug);
  if (r.preferred_date) q.set('datum', r.preferred_date);
  if (r.time_of_day) {
    q.set('von', r.time_of_day.from);
    q.set('bis', r.time_of_day.to);
  }
  if (r.frequency !== 'daily') q.set('haeufigkeit', r.frequency);
  q.set('notiz', text.slice(0, 1000));
  return `/app/bookings/new?${q.toString()}`;
}

function reminderPrefill(r: Interpretation): ReminderPrefill {
  return {
    title: r.title,
    date: r.preferred_date ?? undefined,
    time: r.time_of_day?.from,
    recurrence: r.frequency === 'daily' || r.frequency === 'weekly' || r.frequency === 'monthly' ? r.frequency : 'none',
  };
}

export default function AssistantPage() {
  const { session } = useAuth();
  const { loading, isOn } = useFeatureFlags();
  const [recipients, setRecipients] = useState<RecipientRef[]>([]);
  const [prefill, setPrefill] = useState<ReminderPrefill | undefined>();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    fetchRecipientRefs(uid).then(setRecipients).catch((err) => console.error('assistant recipients failed', err));
  }, [session?.user.id]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Assistent"
        text="Beschreiben Sie in eigenen Worten, was gebraucht wird. Der Assistent macht daraus einen Vorschlag – Sie prüfen und bestätigen selbst."
        action={<MaturityBadge maturity="demo" />}
      />
      {loading ? (
        <LoadingBlock rows={2} />
      ) : !isOn('personal_assistant') ? (
        <EmptyState icon={Sparkles} title="Assistent ist ausgeschaltet" text="Diese Funktion ist zurzeit nicht verfügbar. Sie können Anfragen und Erinnerungen wie gewohnt selbst anlegen." action={<Button asChild><Link href="/app/bookings/new">Neue Anfrage</Link></Button>} />
      ) : (
        <div className="rounded-3xl border bg-white p-6 sm:p-8">
          <AssistantBox
            placeholder="z. B. „Mama braucht jeden Dienstag vormittags Hilfe im Haushalt“ oder „Erinnere mich jeden Monat ans Rezept“"
            renderActions={(r, text) => (
              <div className="flex flex-wrap gap-3">
                {r.next_action.type === 'create_reminder' ? (
                  <Button onClick={() => { setPrefill(reminderPrefill(r)); setOpen(true); }}>
                    <Bell className="h-4 w-4" /> Erinnerung prüfen und anlegen
                  </Button>
                ) : (
                  <Button asChild>
                    <Link href={requestHref(r, text)}>Anfrage prüfen und senden <ArrowRight className="h-4 w-4" /></Link>
                  </Button>
                )}
                {r.next_action.type === 'clarify' && <p className="w-full text-sm text-muted-foreground">Sie können die fehlenden Angaben im nächsten Schritt ergänzen.</p>}
              </div>
            )}
          />
        </div>
      )}
      <ReminderDialog open={open} onOpenChange={setOpen} recipients={recipients} prefill={prefill} onSaved={() => undefined} />
    </div>
  );
}
