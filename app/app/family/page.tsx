'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, KeyRound, Loader as Loader2, MapPin, Plus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { RECIPIENT_COLUMNS, RecipientForm } from '@/components/family/recipient-form';
import { CARE_LEVELS, initials } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { CareRecipient } from '@/lib/types';

export default function FamilyPage() {
  const { session } = useAuth();
  const [recipients, setRecipients] = useState<CareRecipient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [code, setCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.from('care_recipients').select(RECIPIENT_COLUMNS).order('created_at');
    if (error) {
      console.error('recipients load failed', error);
      setFailed(true);
      return;
    }
    setRecipients((data ?? []) as CareRecipient[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const redeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setRedeeming(true);
    const { error } = await supabase.rpc('accept_recipient_invite', { p_code: code });
    setRedeeming(false);
    if (error) {
      console.error('invite redeem failed', error);
      toast.error('Der Code ist ungültig, abgelaufen oder wurde bereits verwendet.');
      return;
    }
    setCode('');
    toast.success('Zugang hinzugefügt.');
    load();
  };

  const mine = recipients?.filter((r) => r.created_by === session?.user.id) ?? [];
  const shared = recipients?.filter((r) => r.created_by !== session?.user.id) ?? [];

  return (
    <div>
      <PageHeader
        title="Meine Angehörigen"
        text="Personen, für die Sie Unterstützung organisieren – auch Sie selbst."
        action={<Button size="lg" onClick={() => setAddOpen(true)}><Plus className="h-5 w-5" /> Person anlegen</Button>}
      />

      {failed && <ErrorNotice text="Die Personen konnten nicht geladen werden." onRetry={load} />}
      {recipients === null && !failed && <LoadingBlock rows={2} />}

      {recipients && recipients.length === 0 && (
        <EmptyState
          icon={Users}
          title="Noch niemand angelegt"
          text="Legen Sie die Person an, für die Sie Hilfe suchen. Sie können auch sich selbst anlegen."
          action={<Button onClick={() => setAddOpen(true)}><Plus className="h-5 w-5" /> Erste Person anlegen</Button>}
        />
      )}

      {mine.length > 0 && <RecipientGrid recipients={mine} />}
      {shared.length > 0 && (
        <div className="mt-10">
          <h2 className="mb-4 font-display text-2xl">Mit mir geteilt</h2>
          <RecipientGrid recipients={shared} shared />
        </div>
      )}

      <form onSubmit={redeem} className="mt-12 rounded-3xl bg-secondary p-6 sm:p-8">
        <div className="flex items-start gap-4">
          <KeyRound className="mt-1 h-6 w-6 shrink-0 text-primary" />
          <div className="flex-1">
            <h2 className="text-xl font-bold">Einladungscode einlösen</h2>
            <p className="mt-1 text-foreground/75">Hat ein Familienmitglied Ihnen einen Code geschickt? Geben Sie ihn hier ein.</p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="z. B. 7F3A9C21B4" maxLength={12} className="font-mono tracking-widest sm:max-w-xs" aria-label="Einladungscode" required />
              <Button type="submit" disabled={redeeming || code.trim().length < 6}>
                {redeeming && <Loader2 className="h-4 w-4 animate-spin" />} Einlösen
              </Button>
            </div>
          </div>
        </div>
      </form>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Person anlegen</DialogTitle>
            <DialogDescription>Die Adresse wird nur Anbietern gezeigt, an die Sie eine Anfrage senden.</DialogDescription>
          </DialogHeader>
          <RecipientForm
            submitLabel="Person anlegen"
            onSaved={(r) => {
              setAddOpen(false);
              setRecipients((list) => [...(list ?? []), r]);
              toast.success(`${r.full_name} wurde angelegt.`);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RecipientGrid({ recipients, shared }: { recipients: CareRecipient[]; shared?: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {recipients.map((r) => (
        <Link key={r.id} href={`/app/family/${r.id}`} className="group flex items-center gap-4 rounded-3xl border bg-white p-5 transition-all duration-200 hover:border-primary/30 hover:shadow-md">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-accent font-display text-2xl text-primary">
            {initials(r.full_name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xl font-bold">{r.full_name}</p>
            <p className="flex items-center gap-1.5 truncate text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" /> {r.postal_code} {r.city}</p>
            <p className="mt-1 text-sm text-muted-foreground">{CARE_LEVELS[r.care_level]}{shared && ' · geteilt'}</p>
          </div>
          <ChevronRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-1" />
        </Link>
      ))}
    </div>
  );
}
