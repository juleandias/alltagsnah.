'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Copy, Eye, KeyRound, Pencil, Phone, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { RECIPIENT_COLUMNS, RecipientForm } from '@/components/family/recipient-form';
import { CARE_LEVELS, initials } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { CareRecipient } from '@/lib/types';

type Access = { id: string; user_id: string; permission: 'manage' | 'view'; profiles: { full_name: string } | null };

export default function RecipientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const [recipient, setRecipient] = useState<CareRecipient | null | undefined>(undefined);
  const [access, setAccess] = useState<Access[]>([]);
  const [failed, setFailed] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [invite, setInvite] = useState<{ code: string; permission: string } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const [r, a] = await Promise.all([
      supabase.from('care_recipients').select(RECIPIENT_COLUMNS).eq('id', id).maybeSingle(),
      supabase.from('recipient_access').select('id, user_id, permission, profiles!recipient_access_user_id_fkey(full_name)').eq('recipient_id', id),
    ]);
    if (r.error || a.error) {
      console.error('recipient load failed', r.error ?? a.error);
      setFailed(true);
      return;
    }
    setRecipient(r.data as CareRecipient | null);
    setAccess((a.data ?? []) as unknown as Access[]);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const uid = session?.user.id;
  const isCreator = recipient?.created_by === uid;
  const canManage = isCreator || access.some((a) => a.user_id === uid && a.permission === 'manage');

  const createInvite = async (permission: 'manage' | 'view') => {
    const { data, error } = await supabase.rpc('create_recipient_invite', { p_recipient: id, p_permission: permission });
    if (error || typeof data !== 'string') {
      console.error('invite failed', error);
      toast.error('Der Code konnte nicht erstellt werden.');
      return;
    }
    setInvite({ code: data, permission });
  };

  const revoke = async (accessId: string) => {
    const { error } = await supabase.from('recipient_access').delete().eq('id', accessId);
    if (error) {
      console.error('revoke failed', error);
      toast.error('Der Zugriff konnte nicht entfernt werden.');
      return;
    }
    setAccess((list) => list.filter((a) => a.id !== accessId));
    toast.success('Zugriff entfernt.');
  };

  const remove = async () => {
    const { error } = await supabase.from('care_recipients').delete().eq('id', id);
    if (error) {
      console.error('delete failed', error);
      toast.error(error.code === '23503' ? 'Für diese Person gibt es bereits Anfragen. Sie kann deshalb nicht gelöscht werden.' : 'Löschen nicht möglich.');
      return;
    }
    toast.success('Person gelöscht.');
    router.replace('/app/family');
  };

  if (failed) return <ErrorNotice text="Die Person konnte nicht geladen werden." onRetry={load} />;
  if (recipient === undefined) return <LoadingBlock rows={3} />;
  if (recipient === null) return <EmptyState icon={UserX} title="Person nicht gefunden" text="Diese Person existiert nicht oder Sie haben keinen Zugriff." />;

  return (
    <div>
      <Link href="/app/family" className="inline-flex items-center gap-2 font-bold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Meine Angehörigen
      </Link>

      <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-5">
          <span className="flex h-20 w-20 items-center justify-center rounded-3xl bg-primary font-display text-3xl text-primary-foreground">
            {initials(recipient.full_name)}
          </span>
          <div>
            <h1 className="font-display text-3xl sm:text-4xl">{recipient.full_name}</h1>
            <p className="mt-1 text-lg text-muted-foreground">{CARE_LEVELS[recipient.care_level]}{recipient.birth_year && ` · Jahrgang ${recipient.birth_year}`}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {canManage && <Button asChild size="lg"><Link href={`/app/bookings/new?person=${recipient.id}`}>Hilfe anfragen</Link></Button>}
          {canManage && <Button size="lg" variant="outline" onClick={() => setEditOpen(true)}><Pencil className="h-4 w-4" /> Bearbeiten</Button>}
        </div>
      </div>

      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        <section className="rounded-3xl border bg-white p-6">
          <h2 className="text-xl font-bold">Adresse & Kontakt</h2>
          <p className="mt-3 text-lg">{recipient.street}<br />{recipient.postal_code} {recipient.city}</p>
          {recipient.phone && <p className="mt-3 flex items-center gap-2"><Phone className="h-4 w-4 text-primary" /> {recipient.phone}</p>}
          {recipient.notes && (
            <div className="mt-5 rounded-2xl bg-secondary p-4">
              <p className="font-bold">Hinweise</p>
              <p className="mt-1 whitespace-pre-line text-foreground/80">{recipient.notes}</p>
            </div>
          )}
        </section>

        <section className="rounded-3xl border bg-white p-6">
          <h2 className="flex items-center gap-2 text-xl font-bold"><ShieldCheck className="h-5 w-5 text-primary" /> Wer hat Zugriff?</h2>
          <ul className="mt-4 divide-y">
            <li className="flex items-center justify-between py-3">
              <span>{isCreator ? 'Sie' : 'Ersteller/in'}</span>
              <span className="text-sm font-bold text-muted-foreground">Ersteller/in</span>
            </li>
            {access.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                <span className="truncate">{a.user_id === uid ? 'Sie' : a.profiles?.full_name || 'Familienmitglied'}</span>
                <span className="flex items-center gap-2">
                  <span className="rounded-full bg-muted px-3 py-1 text-sm font-bold">{a.permission === 'manage' ? 'Verwalten' : 'Ansehen'}</span>
                  {isCreator && (
                    <button onClick={() => revoke(a.id)} className="rounded-lg p-2 text-muted-foreground hover:bg-red-50 hover:text-red-700" aria-label="Zugriff entfernen">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {isCreator && (
            <div className="mt-5 border-t pt-5">
              <p className="font-bold">Zugriff teilen</p>
              <p className="mt-1 text-muted-foreground">Erstellen Sie einen Einladungscode (7 Tage gültig, einmal verwendbar).</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => createInvite('manage')}><KeyRound className="h-4 w-4" /> Zum Verwalten</Button>
                <Button variant="outline" onClick={() => createInvite('view')}><Eye className="h-4 w-4" /> Nur ansehen</Button>
              </div>
            </div>
          )}
        </section>
      </div>

      {isCreator && (
        <button onClick={() => setDeleteOpen(true)} className="mt-10 inline-flex items-center gap-2 font-bold text-red-700 hover:underline">
          <Trash2 className="h-4 w-4" /> Person löschen
        </button>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Angaben bearbeiten</DialogTitle>
          </DialogHeader>
          <RecipientForm recipient={recipient} onSaved={(r) => { setRecipient(r); setEditOpen(false); toast.success('Gespeichert.'); }} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!invite} onOpenChange={(o) => !o && setInvite(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Einladungscode</DialogTitle>
            <DialogDescription>
              Geben Sie diesen Code an die Person weiter. Sie löst ihn nach der Registrierung unter „Meine Angehörigen“ ein und darf dann {invite?.permission === 'manage' ? 'Anfragen stellen und Angaben ändern' : 'Termine und Nachweise ansehen'}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-secondary p-5">
            <span className="font-mono text-2xl font-bold tracking-[0.2em]">{invite?.code}</span>
            <Button variant="outline" size="icon" aria-label="Code kopieren" onClick={() => { navigator.clipboard.writeText(invite?.code ?? ''); toast.success('Code kopiert.'); }}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{recipient.full_name} löschen?</AlertDialogTitle>
            <AlertDialogDescription>Alle Angaben und geteilten Zugriffe werden entfernt. Das kann nicht rückgängig gemacht werden.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-destructive hover:bg-destructive/90">Löschen</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
