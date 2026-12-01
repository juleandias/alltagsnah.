'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, CircleCheck, Loader as Loader2, Mail, MapPin, Phone, RotateCcw, Store, Users, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { ORG_STATUS, formatDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { OrgStatus } from '@/lib/types';

type AdminOrg = {
  id: string;
  name: string;
  slug: string;
  city: string;
  postal_code: string;
  service_area: string;
  phone: string;
  email: string;
  status: OrgStatus;
  verification_note: string | null;
  verified_at: string | null;
  created_at: string;
  owner_name: string | null;
  owner_email: string | null;
  service_count: number;
  member_count: number;
};

const ACTIONS: Record<OrgStatus, { label: string; title: string; text: string }> = {
  active: { label: 'Verifizieren', title: 'Anbieter verifizieren', text: 'Der Anbieter wird im Verzeichnis sichtbar und kann Anfragen erhalten und übernehmen.' },
  suspended: { label: 'Sperren', title: 'Anbieter sperren', text: 'Der Anbieter verschwindet aus dem Verzeichnis und erhält keine neuen Anfragen. Bestehende Aufträge bleiben erhalten.' },
  pending: { label: 'Zurück in Prüfung', title: 'Erneut prüfen', text: 'Der Anbieter wird bis zur erneuten Prüfung aus dem Verzeichnis genommen.' },
};

const FILTERS: { key: OrgStatus | 'all'; label: string }[] = [
  { key: 'pending', label: 'In Prüfung' },
  { key: 'active', label: 'Verifiziert' },
  { key: 'suspended', label: 'Gesperrt' },
  { key: 'all', label: 'Alle' },
];

export default function AdminProvidersPage() {
  const [orgs, setOrgs] = useState<AdminOrg[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<OrgStatus | 'all'>('pending');
  const [action, setAction] = useState<{ org: AdminOrg; status: OrgStatus } | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_organizations');
    if (error || !Array.isArray(data)) {
      console.error('admin orgs failed', error);
      setFailed(true);
      return;
    }
    setOrgs(data as AdminOrg[]);
    setFailed(false);
  }, []);

  useEffect(() => {
    // Remote results update this screen after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const open = (org: AdminOrg, status: OrgStatus) => {
    setNote(org.verification_note ?? '');
    setAction({ org, status });
  };

  const save = async () => {
    if (!action) return;
    setSaving(true);
    const { error } = await supabase.rpc('admin_set_organization_status', { p_org: action.org.id, p_status: action.status, p_note: note.trim() });
    setSaving(false);
    if (error) {
      console.error('set org status failed', error);
      toast.error('Der Status konnte nicht geändert werden.');
      return;
    }
    toast.success(`${action.org.name}: ${ORG_STATUS[action.status].label}`);
    setAction(null);
    load();
  };

  const visible = orgs?.filter((o) => filter === 'all' || o.status === filter) ?? [];

  return (
    <div>
      <PageHeader title="Anbieter prüfen" text="Neue Anbieter sind erst nach Ihrer Prüfung öffentlich sichtbar und können Anfragen übernehmen. Jede Entscheidung wird protokolliert." />

      <div className="mb-6 flex flex-wrap gap-2" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn('rounded-full border-2 px-5 py-2.5 font-bold transition-all', filter === f.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-white hover:border-primary/40')}
          >
            {f.label} <span className="ml-1 opacity-70">{orgs?.filter((o) => f.key === 'all' || o.status === f.key).length ?? 0}</span>
          </button>
        ))}
      </div>

      {failed ? (
        <ErrorNotice text="Die Anbieter konnten nicht geladen werden." onRetry={load} />
      ) : orgs === null ? (
        <LoadingBlock rows={3} />
      ) : visible.length === 0 ? (
        <EmptyState icon={Store} title="Keine Anbieter" text="In dieser Ansicht gibt es gerade nichts zu tun." />
      ) : (
        <ul className="space-y-4">
          {visible.map((o) => {
            const s = ORG_STATUS[o.status];
            return (
              <li key={o.id} className="rounded-3xl border bg-white p-6 transition-shadow hover:shadow-md">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-xl font-bold">{o.name}</h2>
                    <p className="text-sm text-muted-foreground">Registriert am {formatDate(o.created_at, 'd. MMM yyyy')}{o.verified_at && ` · verifiziert am ${formatDate(o.verified_at, 'd. MMM yyyy')}`}</p>
                  </div>
                  <StatusBadge label={s.label} tone={s.tone} />
                </div>
                <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                  <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" />{o.postal_code} {o.city}{o.service_area && ` · ${o.service_area}`}</div>
                  <div className="flex min-w-0 items-center gap-2 break-all"><Users className="h-4 w-4 shrink-0 text-primary" />Inhaber/in: {o.owner_name || '–'} {o.owner_email && `(${o.owner_email})`}</div>
                  {o.phone && <div className="flex items-center gap-2"><Phone className="h-4 w-4 text-primary" />{o.phone}</div>}
                  {o.email && <div className="flex min-w-0 items-center gap-2 break-all"><Mail className="h-4 w-4 shrink-0 text-primary" />{o.email}</div>}
                  <div className="flex items-center gap-2"><Wrench className="h-4 w-4 text-primary" />{o.service_count} Leistungen · {o.member_count} Mitglieder</div>
                </dl>
                <p className="mt-4 rounded-xl bg-secondary/70 px-4 py-3 text-sm leading-relaxed text-muted-foreground">
                  Die Profilangaben stammen vom Anbieter. Der Status zeigt ausschließlich die Entscheidung des Plattformteams; er ersetzt keine behördliche oder rechtliche Prüfung.
                </p>
                {o.verification_note && <p className="mt-4 rounded-2xl bg-secondary p-3 text-sm"><span className="font-bold">Prüfnotiz:</span> {o.verification_note}</p>}
                <div className="mt-5 flex flex-wrap gap-2">
                  {o.status !== 'active' && <Button onClick={() => open(o, 'active')}><CircleCheck className="h-4 w-4" /> Verifizieren</Button>}
                  {o.status !== 'suspended' && <Button variant="outline" className="text-destructive" onClick={() => open(o, 'suspended')}><Ban className="h-4 w-4" /> Sperren</Button>}
                  {o.status !== 'pending' && <Button variant="ghost" onClick={() => open(o, 'pending')}><RotateCcw className="h-4 w-4" /> Zurück in Prüfung</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!action} onOpenChange={(v) => !v && setAction(null)}>
        <DialogContent>
          {action && (
            <>
              <DialogHeader>
                <DialogTitle>{ACTIONS[action.status].title}: {action.org.name}</DialogTitle>
                <DialogDescription>{ACTIONS[action.status].text}</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="note">Prüfnotiz (für den Anbieter sichtbar)</Label>
                <Textarea id="note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ergebnis und gegebenenfalls offene Punkte festhalten." />
              </div>
              <DialogFooter>
                <Button variant="ghost" onClick={() => setAction(null)}>Abbrechen</Button>
                <Button onClick={save} disabled={saving} variant={action.status === 'suspended' ? 'destructive' : 'default'}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />} {ACTIONS[action.status].label}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
