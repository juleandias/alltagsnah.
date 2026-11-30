'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Download, HandHeart, Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { supabase } from '@/lib/supabase';

type Rule = {
  state_code: string;
  state_name: string;
  configuration_status: 'configured' | 'not_configured';
  source_url: string | null;
  effective_from: string | null;
  source_checked_at: string | null;
  rule_payload: Record<string, unknown>;
};

type Application = {
  id: string;
  volunteer_id: string;
  recipient_id: string;
  state_code: string;
  volunteer_declared: boolean;
  related_within_second_degree: boolean;
  same_household: boolean;
  is_registered_caregiver: boolean;
  training_path: string;
  training_confirmed: boolean;
  insurer_data_match_consent: boolean;
  supported_person_count: number;
  review_status: 'pending' | 'reviewed' | 'needs_changes';
  review_note: string | null;
  created_at: string;
};

type Document = { id: string; application_id: string; title: string; storage_path: string; document_type: string; status: 'quarantined' | 'available' | 'rejected'; created_at: string };

function RuleEditor({ rule, onSaved }: { rule: Rule; onSaved: () => void }) {
  const [source, setSource] = useState(rule.source_url ?? '');
  const [effectiveFrom, setEffectiveFrom] = useState(rule.effective_from ?? '');
  const [payload, setPayload] = useState(JSON.stringify(rule.rule_payload ?? {}, null, 2));
  const [saving, setSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('Rule data must be an object');
    } catch {
      toast.error('Die Regelangaben müssen ein gültiges JSON-Objekt sein.');
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc('admin_save_neighborhood_rule', {
      p_state_code: rule.state_code,
      p_configuration_status: 'configured',
      p_source_url: source.trim(),
      p_effective_from: effectiveFrom,
      p_rule_payload: parsed,
    });
    setSaving(false);
    if (error) {
      console.error('neighborhood rule save failed', error);
      toast.error('Die Landesregel konnte nicht gespeichert werden.');
      return;
    }
    toast.success(`${rule.state_name}: Regelstand gespeichert.`);
    onSaved();
  };

  const disable = async () => {
    setSaving(true);
    const { error } = await supabase.rpc('admin_save_neighborhood_rule', {
      p_state_code: rule.state_code,
      p_configuration_status: 'not_configured',
      p_source_url: null,
      p_effective_from: null,
      p_rule_payload: {},
    });
    setSaving(false);
    if (error) {
      console.error('neighborhood rule disable failed', error);
      toast.error('Der Regelstand konnte nicht deaktiviert werden.');
      return;
    }
    toast.success(`${rule.state_name}: Regelstand deaktiviert.`);
    onSaved();
  };

  return (
    <li className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-bold">{rule.state_name}</p>
          <p className="text-sm text-muted-foreground">
            {rule.configuration_status === 'configured'
              ? `Hinterlegt · wirksam ab ${rule.effective_from ?? 'unbekannt'} · geprüft am ${rule.source_checked_at ?? 'unbekannt'}`
              : 'Nicht hinterlegt; die Regeln anderer Länder werden nicht übernommen.'}
          </p>
        </div>
        {rule.configuration_status === 'configured' && (
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={disable}>Regelstand deaktivieren</Button>
        )}
      </div>
      <form onSubmit={save} className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`source-${rule.state_code}`}>Offizielle Quelle (HTTPS)</Label>
          <Input id={`source-${rule.state_code}`} type="url" required value={source} onChange={(e) => setSource(e.target.value)} placeholder="https://…" />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`effective-${rule.state_code}`}>Gültig ab</Label>
          <Input id={`effective-${rule.state_code}`} type="date" required value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
        </div>
        <div className="space-y-2 lg:col-span-2">
          <Label htmlFor={`payload-${rule.state_code}`}>Regelangaben als JSON-Objekt</Label>
          <Textarea id={`payload-${rule.state_code}`} rows={6} required value={payload} onChange={(e) => setPayload(e.target.value)} className="font-mono text-xs" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
          <p className="max-w-2xl text-xs leading-5 text-muted-foreground">Vor dem Aktivieren die aktuelle Landesregel und Pflegekassenhinweise prüfen. Eine hinterlegte Regel ist weder eine Rechtsprüfung noch eine Erstattungszusage.</p>
          <Button type="submit" disabled={saving || !source.trim() || !effectiveFrom}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Regelstand speichern
          </Button>
        </div>
      </form>
    </li>
  );
}

export default function AdminNeighborhoodAssistancePage() {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [savingReview, setSavingReview] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const [ruleResult, appResult, documentResult] = await Promise.all([
      supabase.from('neighborhood_assistance_rules').select('*').order('state_name'),
      supabase.from('neighborhood_volunteer_applications').select('*').order('created_at', { ascending: true }).limit(200),
      supabase.from('neighborhood_assistance_documents').select('id, application_id, title, storage_path, document_type, status, created_at').order('created_at', { ascending: false }).limit(500),
    ]);
    const error = ruleResult.error || appResult.error || documentResult.error;
    if (error) {
      console.error('neighborhood admin load failed', error);
      setFailed(true);
      return;
    }
    setFailed(false);
    setRules((ruleResult.data ?? []) as Rule[]);
    setApplications((appResult.data ?? []) as Application[]);
    setDocuments((documentResult.data ?? []) as Document[]);
  }, []);

  // This effect starts the Supabase load; state changes happen only after its requests settle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const review = async (application: Application, status: 'reviewed' | 'needs_changes') => {
    setSavingReview(application.id);
    const { error } = await supabase.rpc('admin_review_neighborhood_application', {
      p_application: application.id,
      p_status: status,
      p_note: reviewNotes[application.id] ?? '',
    });
    setSavingReview(null);
    if (error) {
      console.error('neighborhood application review failed', error);
      toast.error('Die Plattformprüfung konnte nicht gespeichert werden.');
      return;
    }
    toast.success(status === 'reviewed' ? 'Plattformprüfung gespeichert.' : 'Rückfrage gespeichert.');
    await load();
  };

  const openDocument = async (document: Document) => {
    const { data, error } = await supabase.storage.from('neighborhood-assistance').createSignedUrl(document.storage_path, 60, { download: document.title });
    if (error || !data?.signedUrl) {
      console.error('neighborhood admin document open failed', error);
      toast.error('Der Nachweis konnte nicht geöffnet werden.');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  if (failed) return <div><PageHeader title="Nachbarschaftshilfe" text="Plattformprüfung und landesspezifische Regelstände." /><ErrorNotice text="Die Prüfdaten konnten nicht geladen werden." onRetry={load} /></div>;
  if (rules === null || applications === null) return <div><PageHeader title="Nachbarschaftshilfe" text="Plattformprüfung und landesspezifische Regelstände." /><LoadingBlock rows={5} /></div>;

  const pending = applications.filter((application) => application.review_status === 'pending');
  return (
    <div className="space-y-10">
      <PageHeader
        title="Nachbarschaftshilfe"
        text="Prüfen Sie nur die eingereichten Angaben und Nachweise. Eine Plattformprüfung ersetzt weder eine Anerkennung noch die Entscheidung der Pflegekasse."
      />

      <section className="space-y-4">
        <div>
          <h2 className="font-display text-2xl">Offene Plattformprüfungen</h2>
          <p className="mt-1 text-sm text-muted-foreground">Es werden nur erforderliche IDs und Selbstauskünfte gezeigt, keine Kontakt- oder Gesundheitsdaten.</p>
        </div>
        {pending.length === 0 ? (
          <EmptyState icon={HandHeart} title="Keine offene Prüfung" text="Neue Selbstauskünfte erscheinen hier." />
        ) : (
          <ul className="space-y-4">
            {pending.map((application) => {
              const linked = documents.filter((document) => document.application_id === application.id);
              return (
                <li key={application.id} className="rounded-3xl border bg-white p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold">{application.state_code} · {application.id.slice(0, 8)}</p>
                      <p className="mt-1 text-sm text-muted-foreground">Eingereicht {new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' }).format(new Date(application.created_at))}</p>
                    </div>
                    <span className="rounded-full border bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">Angaben warten auf Plattformprüfung</span>
                  </div>
                  <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                    <div><dt className="text-muted-foreground">Freiwillige Hilfe</dt><dd className="font-semibold">{application.volunteer_declared ? 'Ja, selbst erklärt' : 'Nicht erklärt'}</dd></div>
                    <div><dt className="text-muted-foreground">Verwandtschaft bis 2. Grad</dt><dd className="font-semibold">{application.related_within_second_degree ? 'Ja' : 'Nein'}</dd></div>
                    <div><dt className="text-muted-foreground">Gemeinsamer Haushalt</dt><dd className="font-semibold">{application.same_household ? 'Ja' : 'Nein'}</dd></div>
                    <div><dt className="text-muted-foreground">Als Pflegeperson registriert</dt><dd className="font-semibold">{application.is_registered_caregiver ? 'Ja' : 'Nein'}</dd></div>
                    <div><dt className="text-muted-foreground">Qualifizierungsweg</dt><dd className="font-semibold">{application.training_path === 'course' ? 'Kursnachweis' : 'Informationsangebot selbst bestätigt'} · {application.training_confirmed ? 'bestätigt' : 'offen'}</dd></div>
                    <div><dt className="text-muted-foreground">Datenabgleich-Einwilligung</dt><dd className="font-semibold">{application.insurer_data_match_consent ? 'Erteilt' : 'Nicht erteilt'}</dd></div>
                    <div><dt className="text-muted-foreground">Unterstützte Personen laut Angabe</dt><dd className="font-semibold">{application.supported_person_count}</dd></div>
                    <div><dt className="text-muted-foreground">Konto / unterstützte Person</dt><dd className="font-mono text-xs">{application.volunteer_id.slice(0, 8)} / {application.recipient_id.slice(0, 8)}</dd></div>
                  </dl>
                  <div className="mt-5">
                    <p className="text-sm font-semibold">Eingereichte Nachweise</p>
                    {linked.length ? (
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {linked.map((document) => (
                          <li key={document.id}>
                            {document.status === 'available' ? (
                              <Button variant="outline" size="sm" onClick={() => openDocument(document)}><Download className="h-4 w-4" />{document.title} · {document.document_type}</Button>
                            ) : (
                              <span className="inline-flex rounded-full border bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                                {document.title} · {document.status === 'rejected' ? 'abgelehnt' : 'wird geprüft'}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mt-1 text-sm text-muted-foreground">Keine Dateien hochgeladen.</p>}
                  </div>
                  <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
                    <div className="space-y-2">
                      <Label htmlFor={`review-note-${application.id}`}>Rückmeldung an die anmeldende Person</Label>
                      <Input id={`review-note-${application.id}`} maxLength={1000} value={reviewNotes[application.id] ?? ''} onChange={(e) => setReviewNotes((current) => ({ ...current, [application.id]: e.target.value }))} />
                    </div>
                    <Button className="self-end" disabled={savingReview === application.id} onClick={() => review(application, 'reviewed')}>Prüfung dokumentieren</Button>
                    <Button className="self-end" variant="outline" disabled={savingReview === application.id} onClick={() => review(application, 'needs_changes')}>Rückfrage nötig</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="font-display text-2xl">Regeln nach Bundesland</h2>
          <p className="mt-1 text-sm text-muted-foreground">Ein Land bleibt ungeprüft, bis eine aktuelle offizielle Quelle, ein Gültigkeitsdatum und eine geprüfte Regelkonfiguration hinterlegt sind.</p>
        </div>
        <ul className="divide-y rounded-3xl border bg-white">
          {rules.map((rule) => <RuleEditor key={rule.state_code} rule={rule} onSaved={load} />)}
        </ul>
      </section>
    </div>
  );
}
