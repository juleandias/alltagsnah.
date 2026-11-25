'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Loader as Loader2, Phone, RefreshCw, UserMinus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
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
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { useTeam, type TeamMember } from '@/components/provider/data';
import { useOrg } from '@/components/provider/org-context';
import { formatDate, initials } from '@/lib/format';
import { supabase } from '@/lib/supabase';

const ROLE_LABELS: Record<TeamMember['role'], string> = { owner: 'Inhaber/in', staff: 'Büro', helper: 'Helfer/in' };

export default function ProviderHelpersPage() {
  const { orgId } = useOrg();
  const { session } = useAuth();
  const { team, failed, reload } = useTeam(orgId);
  const [code, setCode] = useState<string | null>(null);
  const [codeFailed, setCodeFailed] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [removing, setRemoving] = useState<TeamMember | null>(null);

  const loadCode = useCallback(async () => {
    setCodeFailed(false);
    const { data, error } = await supabase.rpc('get_org_join_code', { p_org: orgId });
    if (error || typeof data !== 'string') {
      console.error('join code load failed', error);
      setCodeFailed(true);
      return;
    }
    setCode(data);
  }, [orgId]);

  useEffect(() => {
    loadCode();
  }, [loadCode]);

  const regenerate = async () => {
    setRegenerating(true);
    const { data, error } = await supabase.rpc('regenerate_join_code', { p_org: orgId });
    setRegenerating(false);
    if (error || typeof data !== 'string') {
      console.error('regenerate failed', error);
      toast.error('Es konnte kein neuer Code erstellt werden.');
      return;
    }
    setCode(data);
    toast.success('Neuer Code erstellt. Der alte Code gilt nicht mehr.');
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code kopiert.');
    } catch {
      toast.error('Kopieren nicht möglich. Bitte den Code abschreiben.');
    }
  };

  const remove = async () => {
    if (!removing) return;
    const { error } = await supabase.rpc('remove_org_member', { p_org: orgId, p_user: removing.user_id });
    if (error) {
      console.error('remove member failed', error);
      toast.error('Die Person konnte nicht entfernt werden.');
      return;
    }
    toast.success('Aus dem Team entfernt.');
    setRemoving(null);
    reload();
  };

  const helpers = team?.filter((m) => m.role === 'helper') ?? [];
  const office = team?.filter((m) => m.role !== 'helper') ?? [];

  return (
    <div>
      <PageHeader title="Helfer-Team" text="Laden Sie Helferinnen und Helfer ein und behalten Sie Ihr Team im Blick." />

      <section className="overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground sm:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-lg">
            <p className="flex items-center gap-2 font-bold opacity-90"><KeyRound className="h-5 w-5" /> Einladungscode</p>
            <p className="mt-2 text-lg opacity-90">
              Neue Helfer registrieren sich als „Helfer/in“ und geben diesen Code ein. Danach gehören sie zu Ihrem Team.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {codeFailed ? (
              <button onClick={loadCode} className="rounded-2xl bg-white/15 px-5 py-4 font-bold underline">Code laden</button>
            ) : (
              <span className="rounded-2xl bg-white px-6 py-4 font-mono text-2xl font-bold tracking-[0.25em] text-primary shadow-sm" aria-live="polite">
                {code ?? '······'}
              </span>
            )}
            <Button variant="secondary" size="icon" onClick={copy} disabled={!code} aria-label="Code kopieren" title="Code kopieren">
              <Copy className="h-5 w-5" />
            </Button>
            <Button variant="secondary" size="icon" onClick={regenerate} disabled={regenerating} aria-label="Neuen Code erstellen" title="Neuen Code erstellen">
              {regenerating ? <Loader2 className="h-5 w-5 animate-spin" /> : <RefreshCw className="h-5 w-5" />}
            </Button>
          </div>
        </div>
      </section>

      <div className="mt-10">
        {failed ? (
          <ErrorNotice text="Das Team konnte nicht geladen werden." onRetry={reload} />
        ) : team === null ? (
          <LoadingBlock rows={3} />
        ) : (
          <div className="space-y-10">
            <MemberList
              title={`Helferinnen und Helfer (${helpers.length})`}
              members={helpers}
              currentUser={session?.user.id}
              onRemove={setRemoving}
              empty={<EmptyState icon={Users} title="Noch keine Helfer" text="Geben Sie den Einladungscode oben an Ihre Helferinnen und Helfer weiter." />}
            />
            <MemberList title="Büro und Leitung" members={office} currentUser={session?.user.id} onRemove={setRemoving} />
          </div>
        )}
      </div>

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removing?.profiles?.full_name || 'Diese Person'} aus dem Team entfernen?</AlertDialogTitle>
            <AlertDialogDescription>Die Person sieht danach keine Einsätze Ihres Dienstes mehr. Bereits dokumentierte Einsätze bleiben erhalten.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-destructive hover:bg-destructive/90">Entfernen</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MemberList({
  title,
  members,
  currentUser,
  onRemove,
  empty,
}: {
  title: string;
  members: TeamMember[];
  currentUser?: string;
  onRemove: (m: TeamMember) => void;
  empty?: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-4 text-xl font-bold">{title}</h2>
      {members.length === 0 ? (
        empty ?? null
      ) : (
        <ul className="divide-y rounded-3xl border bg-white">
          {members.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center gap-4 p-5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary font-bold text-primary">
                {initials(m.profiles?.full_name || '?')}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-lg font-bold">
                  {m.profiles?.full_name || 'Ohne Namen'}
                  {m.user_id === currentUser && <span className="ml-2 text-sm font-normal text-muted-foreground">(Sie)</span>}
                </p>
                <p className="text-sm text-muted-foreground">{ROLE_LABELS[m.role]} · dabei seit {formatDate(m.created_at, 'd. MMM yyyy')}</p>
              </div>
              {m.profiles?.phone && (
                <a href={`tel:${m.profiles.phone}`} className="flex items-center gap-2 font-bold text-primary hover:underline">
                  <Phone className="h-4 w-4" /> {m.profiles.phone}
                </a>
              )}
              {m.role !== 'owner' && m.user_id !== currentUser && (
                <button
                  onClick={() => onRemove(m)}
                  className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-700"
                  aria-label="Aus dem Team entfernen"
                  title="Aus dem Team entfernen"
                >
                  <UserMinus className="h-5 w-5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
