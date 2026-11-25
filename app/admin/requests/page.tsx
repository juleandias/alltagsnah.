'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, ClipboardList, Loader as Loader2, MapPin, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AIRequestReview } from '@/components/admin/ai-request-review';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { DemoNotice } from '@/components/maturity-badge';
import { useFeatureFlags } from '@/lib/feature-flags';
import { MATCHING_STATUS, SOURCE_LABELS, formatDate, formatDateTime, formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { MatchingStatus, RequestSource } from '@/lib/types';

type AdminRequest = {
  id: string;
  created_at: string;
  source: RequestSource;
  category_name: string | null;
  category_id: string | null;
  postal_code: string;
  city: string;
  preferred_date: string | null;
  matching_status: MatchingStatus;
  offers_open: number;
  offers_declined: number;
  provider_name: string | null;
};

type Candidate = {
  organization_id: string;
  name: string;
  place: string;
  price_per_hour: number | null;
  score?: number;
  reasons?: string[];
  already_offered?: boolean;
};

type Suggestion = {
  organization_id: string;
  name: string;
  city: string;
  postal_code: string;
  score: number;
  reasons: string[];
  already_offered: boolean;
  price_per_hour: number | null;
};

type ServiceRow = {
  organization_id: string;
  price_per_hour: number;
  organizations: { name: string; city: string; postal_code: string; service_area: string } | null;
};

const FILTERS: { key: MatchingStatus | null; label: string }[] = [
  { key: 'no_match', label: 'Ohne Anbieter' },
  { key: 'offered', label: 'Angefragt' },
  { key: 'accepted', label: 'Vermittelt' },
  { key: null, label: 'Alle' },
];

const OPEN: MatchingStatus[] = ['unmatched', 'offered', 'no_match'];

export default function AdminRequestsPage() {
  const [filter, setFilter] = useState<MatchingStatus | null>('no_match');
  const [rows, setRows] = useState<AdminRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<AdminRequest | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const { isOn } = useFeatureFlags();
  const scored = isOn('advanced_matching');

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_care_requests', { p_status: filter });
    if (error || !Array.isArray(data)) {
      console.error('admin requests failed', error);
      setFailed(true);
      return;
    }
    setFailed(false);
    setRows(data as AdminRequest[]);
  }, [filter]);

  useEffect(() => {
    let active = true;

    const fetchRows = async () => {
      const { data, error } = await supabase.rpc(
        'admin_list_care_requests',
        { p_status: filter }
      );

      if (!active) return;

      if (error || !Array.isArray(data)) {
        console.error('admin requests failed', error);
        setFailed(true);
        return;
      }

      setFailed(false);
      setRows(data as AdminRequest[]);
    };

    void fetchRows();

    return () => {
      active = false;
    };
  }, [filter]);

  const openAssign = async (r: AdminRequest) => {
    setTarget(r);
    setCandidates(null);
    if (!r.category_id) return setCandidates([]);
    if (scored) {
      const { data, error } = await supabase.rpc('admin_suggest_providers', { p_request: r.id });
      if (error || !Array.isArray(data)) {
        console.error('suggestions failed', error);
        toast.error('Passende Anbieter konnten nicht geladen werden.');
        setTarget(null);
        return;
      }
      setCandidates(
        (data as Suggestion[]).map((s) => ({
          organization_id: s.organization_id,
          name: s.name,
          place: `${s.postal_code} ${s.city}`,
          price_per_hour: s.price_per_hour,
          score: s.score,
          reasons: s.reasons,
          already_offered: s.already_offered,
        }))
      );
      return;
    }
    const { data, error } = await supabase
      .from('provider_services')
      .select('organization_id, price_per_hour, organizations(name, city, postal_code, service_area)')
      .eq('category_id', r.category_id)
      .eq('active', true);
    if (error) {
      console.error('candidates failed', error);
      toast.error('Passende Anbieter konnten nicht geladen werden.');
      setTarget(null);
      return;
    }
    setCandidates(
      ((data ?? []) as unknown as ServiceRow[])
        .filter((c) => c.organizations)
        .map((c) => ({
          organization_id: c.organization_id,
          name: c.organizations!.name,
          place: `${c.organizations!.postal_code} ${c.organizations!.city}${c.organizations!.service_area ? ` · ${c.organizations!.service_area}` : ''}`,
          price_per_hour: c.price_per_hour,
        }))
    );
  };

  const assign = async (orgId: string) => {
    if (!target) return;
    setSending(orgId);
    const { error } = await supabase.rpc('admin_offer_care_request', { p_request: target.id, p_org: orgId });
    setSending(null);
    if (error) {
      console.error('admin offer failed', error);
      toast.error('Die Anfrage konnte nicht weitergeleitet werden.');
      return;
    }
    toast.success('Anfrage an den Anbieter weitergeleitet.');
    setTarget(null);
    load();
  };

  return (
    <div>
      <PageHeader title="Vermittlung" text="Anfragen ohne festen Anbieter. Namen und Adressen sind hier bewusst ausgeblendet; sie sieht nur der Anbieter, der zusagt." />

      <section className="mb-10">
        <AIRequestReview />
      </section>

      <div className="mb-6 flex flex-wrap gap-2" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn('rounded-full border-2 px-5 py-2.5 font-bold transition-all', filter === f.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-white hover:border-primary/40')}
          >
            {f.label}
          </button>
        ))}
      </div>

      {failed ? (
        <ErrorNotice text="Die Anfragen konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Keine Anfragen" text="In dieser Ansicht gibt es gerade nichts zu tun." />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const s = MATCHING_STATUS[r.matching_status];
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-4 rounded-2xl border bg-white p-5">
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-bold">{r.category_name ?? 'Leistung'}</p>
                  <p className="flex items-center gap-1.5 text-muted-foreground"><MapPin className="h-4 w-4" />{r.postal_code} {r.city}{r.preferred_date && ` · ab ${formatDate(r.preferred_date, 'd. MMM yyyy')}`}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {formatDateTime(r.created_at)} · {SOURCE_LABELS[r.source]} · {r.offers_open} offen, {r.offers_declined} abgelehnt
                    {r.provider_name && ` · übernommen von ${r.provider_name}`}
                  </p>
                </div>
                <StatusBadge label={s.label} tone={s.tone} />
                {OPEN.includes(r.matching_status) && (
                  <Button variant="outline" onClick={() => openAssign(r)}><Send className="h-4 w-4" /> Anbieter anfragen</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!target} onOpenChange={(v) => !v && setTarget(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Anbieter anfragen</DialogTitle>
            <DialogDescription>
              Verifizierte Anbieter für {target?.category_name}. Die Anfrage aus {target?.postal_code} {target?.city} erscheint danach in deren Eingang.
            </DialogDescription>
          </DialogHeader>
          {scored && (
            <DemoNotice
              title="Beta: bewertete Vorschläge"
              text="Die Punkte sind nur eine Empfehlung aus Ort und Auslastung. Es wird nichts automatisch gebucht – der Anbieter muss die Anfrage selbst annehmen."
            />
          )}
          {candidates === null ? (
            <LoadingBlock rows={2} />
          ) : candidates.length === 0 ? (
            <p className="rounded-2xl bg-secondary p-4">Für diese Leistung gibt es noch keinen verifizierten Anbieter.</p>
          ) : (
            <ul className="space-y-2">
              {candidates.map((c) => (
                <li key={c.organization_id} className="flex items-center gap-3 rounded-2xl border p-4">
                  {c.score !== undefined && (
                    <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-secondary text-primary" title="Vorschlagspunkte (max. 100)">
                      <span className="font-display text-xl leading-none">{c.score}</span>
                      <span className="text-[10px] font-bold uppercase">Pkt.</span>
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{c.name}</p>
                    <p className="text-sm text-muted-foreground">{c.place}{c.price_per_hour !== null && ` · ${formatPrice(Number(c.price_per_hour))}/Std.`}</p>
                    {c.reasons && c.reasons.length > 0 && <p className="mt-1 text-sm">{c.reasons.join(' · ')}</p>}
                  </div>
                  {c.already_offered ? (
                    <span className="flex items-center gap-1 text-sm font-bold text-muted-foreground"><Check className="h-4 w-4" /> Bereits angefragt</span>
                  ) : (
                    <Button size="sm" onClick={() => assign(c.organization_id)} disabled={!!sending}>
                      {sending === c.organization_id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Anfragen'}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
