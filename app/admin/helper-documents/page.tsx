'use client';

import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, ExternalLink, FileCheck2, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { formatDate } from '@/lib/format';
import { HELPER_STATUS_OPTIONS } from '@/lib/helper-onboarding';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type AdminHelperProfile = {
  user_id: string;
  full_name: string;
  professional_status: string;
  business_name: string;
  other_status_explanation: string;
  service_category_names: string[];
  skills: string;
  qualifications: string;
  service_city: string;
  service_postal_code: string;
  service_radius_km: number;
  availability_days: string[];
  availability_notes: string;
  hourly_rate: number | null;
  pricing_notes: string;
  profile_status: 'pending' | 'approved' | 'changes_requested' | 'rejected';
  submitted_at: string;
  review_note: string;
  profile_complete: boolean;
  qualification_verified: boolean;
  insurance_reviewed: boolean;
  platform_approved: boolean;
};

type AdminHelperDocument = {
  helper_id: string;
  full_name: string;
  document_id: string;
  requirement_key: string;
  requirement_title: string;
  requirement_explanation: string;
  document_title: string;
  storage_path: string;
  mime_type: string;
  document_status: 'quarantined' | 'available' | 'rejected';
  malware_scan_status: string;
  review_status: 'uploaded' | 'under_review' | 'verified' | 'rejected' | 'expired' | 'replacement_required';
  expires_on: string | null;
  uploaded_at: string;
  reviewed_at: string | null;
  review_note: string;
};

const PROFILE_STATUS: Record<AdminHelperProfile['profile_status'], string> = {
  pending: 'Wartet auf Prüfung',
  approved: 'Freigegeben',
  changes_requested: 'Änderungen angefragt',
  rejected: 'Abgelehnt',
};

const DOC_STATUS: Record<AdminHelperDocument['review_status'], string> = {
  uploaded: 'Hochgeladen',
  under_review: 'In Prüfung',
  verified: 'Geprüft',
  rejected: 'Abgelehnt',
  expired: 'Abgelaufen',
  replacement_required: 'Ersatz erforderlich',
};

const DAY_LABEL: Record<string, string> = {
  mon: 'Mo', tue: 'Di', wed: 'Mi', thu: 'Do', fri: 'Fr', sat: 'Sa', sun: 'So',
};

export default function AdminHelperDocumentsPage() {
  const [profiles, setProfiles] = useState<AdminHelperProfile[] | null>(null);
  const [documents, setDocuments] = useState<AdminHelperDocument[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [profileNotes, setProfileNotes] = useState<Record<string, string>>({});
  const [documentNotes, setDocumentNotes] = useState<Record<string, string>>({});
  const [fileLinks, setFileLinks] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setFailed(false);
    const [profileResult, documentResult] = await Promise.all([
      supabase.rpc('admin_list_helper_profiles'),
      supabase.rpc('admin_list_helper_documents'),
    ]);
    if (profileResult.error || documentResult.error) {
      console.error('helper review queue load failed', profileResult.error, documentResult.error);
      setFailed(true);
      return;
    }
    setProfiles((profileResult.data ?? []) as AdminHelperProfile[]);
    setDocuments((documentResult.data ?? []) as AdminHelperDocument[]);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.rpc('admin_list_helper_profiles'),
      supabase.rpc('admin_list_helper_documents'),
    ]).then(([profileResult, documentResult]) => {
      if (!active) return;
      if (profileResult.error || documentResult.error) {
        console.error('helper review queue load failed', profileResult.error, documentResult.error);
        setFailed(true);
        return;
      }
      setProfiles((profileResult.data ?? []) as AdminHelperProfile[]);
      setDocuments((documentResult.data ?? []) as AdminHelperDocument[]);
    });
    return () => { active = false; };
  }, []);

  const reviewProfile = async (profile: AdminHelperProfile, status: 'approved' | 'changes_requested' | 'rejected') => {
    const note = (profileNotes[profile.user_id] ?? '').trim();
    if (status !== 'approved' && note.length < 3) {
      toast.error('Bitte ergänzen Sie einen Hinweis für die helfende Person.');
      return;
    }
    setBusy(`profile-${profile.user_id}`);
    const { error } = await supabase.rpc('admin_set_helper_profile_status', {
      p_helper: profile.user_id,
      p_status: status,
      p_note: note,
    });
    setBusy('');
    if (error) {
      console.error('helper profile review failed', error);
      toast.error(status === 'approved' ? 'Das Profil ist noch nicht vollständig oder ein Pflichtnachweis fehlt.' : 'Die Profilentscheidung konnte nicht gespeichert werden.');
      return;
    }
    toast.success('Profilentscheidung gespeichert und protokolliert.');
    await load();
  };

  const reviewDocument = async (document: AdminHelperDocument, status: 'under_review' | 'verified' | 'rejected' | 'replacement_required') => {
    const note = (documentNotes[document.document_id] ?? '').trim();
    if (['rejected', 'replacement_required'].includes(status) && note.length < 3) {
      toast.error('Bitte ergänzen Sie einen Hinweis für die helfende Person.');
      return;
    }
    if (['under_review', 'verified'].includes(status) && document.document_status !== 'available') {
      toast.error('Die Datei ist noch nicht für eine manuelle Prüfung freigegeben.');
      return;
    }
    setBusy(`document-${document.document_id}`);
    const { error } = await supabase.rpc('admin_review_helper_document', {
      p_document: document.document_id,
      p_status: status,
      p_note: note,
    });
    setBusy('');
    if (error) {
      console.error('helper document review failed', error);
      toast.error('Die Nachweisentscheidung konnte nicht gespeichert werden.');
      return;
    }
    toast.success('Nachweisentscheidung gespeichert und protokolliert.');
    await load();
  };

  const openFile = async (document: AdminHelperDocument) => {
    if (document.document_status !== 'available') return;
    const { data, error } = await supabase.storage.from('documents').createSignedUrl(
      document.storage_path,
      60,
      { download: document.document_title },
    );
    if (error || !data?.signedUrl) {
      console.error('helper document link failed', error);
      toast.error('Die Datei konnte nicht geöffnet werden.');
      return;
    }
    setFileLinks((current) => ({ ...current, [document.document_id]: data.signedUrl }));
  };

  if (failed) return <ErrorNotice text="Die Helferprüfung konnte nicht geladen werden." onRetry={load} />;
  if (profiles === null) return <LoadingBlock rows={4} />;

  return (
    <div className="space-y-10">
      <PageHeader
        title="Helferprofile prüfen"
        text="Prüfen Sie eingereichte Profile und Nachweise. Dateien bleiben privat; erst die Sicherheitsprüfung macht sie für eine manuelle Prüfung zugänglich. Entscheidungen werden protokolliert."
      />

      <section>
        <h2 className="mb-4 font-display text-2xl">Profile ({profiles.length})</h2>
        {profiles.length === 0 ? (
          <p className="rounded-2xl border bg-white p-5 text-muted-foreground">Es wurden noch keine Helferprofile eingereicht.</p>
        ) : (
          <div className="space-y-4">
            {profiles.map((profile) => (
              <article key={profile.user_id} className="rounded-3xl border bg-white p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-xl">{profile.full_name}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {HELPER_STATUS_OPTIONS.find((option) => option.value === profile.professional_status)?.label ?? profile.professional_status}
                      {' · '}{profile.service_city} {profile.service_postal_code} · {profile.service_radius_km} km
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Eingereicht {formatDate(profile.submitted_at, 'd. MMM yyyy')} · {PROFILE_STATUS[profile.profile_status]}
                    </p>
                  </div>
                  <span className={cn(
                    'rounded-full px-3 py-1.5 text-sm font-bold',
                    profile.profile_status === 'approved' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900',
                  )}>
                    {profile.profile_complete ? 'Profil vollständig' : 'Profil unvollständig'}
                  </span>
                </div>

                <dl className="mt-5 grid gap-4 border-t pt-4 sm:grid-cols-2">
                  <Info label="Leistungen" value={profile.service_category_names.join(', ')} />
                  <Info label="Preis" value={profile.hourly_rate === null ? 'Ehrenamtlich' : `${profile.hourly_rate} €/Stunde`} />
                  <Info label="Verfügbarkeit" value={profile.availability_days.map((day) => DAY_LABEL[day] ?? day).join(', ')} />
                  <Info label="Betriebsangabe" value={profile.business_name || profile.other_status_explanation || 'Nicht angegeben'} />
                  <Info label="Selbst angegebene Fähigkeiten" value={profile.skills || 'Nicht angegeben'} />
                  <Info label="Selbst angegebene Qualifikationen" value={profile.qualifications || 'Nicht angegeben'} />
                </dl>

                <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
                  {profile.qualification_verified && <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-900">Qualifikation geprüft</span>}
                  {profile.insurance_reviewed && <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-900">Versicherungsnachweis geprüft</span>}
                  {profile.platform_approved && <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-900">Plattformfreigabe</span>}
                </div>

                <div className="mt-5 space-y-3 border-t pt-4">
                  <label className="block text-sm font-bold" htmlFor={`profile-note-${profile.user_id}`}>Rückmeldung</label>
                  <Textarea
                    id={`profile-note-${profile.user_id}`}
                    value={profileNotes[profile.user_id] ?? profile.review_note ?? ''}
                    onChange={(event) => setProfileNotes((current) => ({ ...current, [profile.user_id]: event.target.value }))}
                    placeholder="Optional bei Freigabe; erforderlich bei Änderungen oder Ablehnung."
                    maxLength={1000}
                    rows={2}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      onClick={() => void reviewProfile(profile, 'approved')}
                      disabled={busy === `profile-${profile.user_id}` || !profile.profile_complete}
                    >
                      {busy === `profile-${profile.user_id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}
                      Profil freigeben
                    </Button>
                    <Button type="button" variant="outline" onClick={() => void reviewProfile(profile, 'changes_requested')} disabled={busy === `profile-${profile.user_id}`}>
                      Änderungen anfordern
                    </Button>
                    <Button type="button" variant="destructive" onClick={() => void reviewProfile(profile, 'rejected')} disabled={busy === `profile-${profile.user_id}`}>
                      Ablehnen
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-4 font-display text-2xl">Nachweise ({documents.length})</h2>
        {documents.length === 0 ? (
          <p className="rounded-2xl border bg-white p-5 text-muted-foreground">Es wurden noch keine Nachweise hochgeladen.</p>
        ) : (
          <div className="space-y-4">
            {documents.map((document) => (
              <article key={document.document_id} className="rounded-3xl border bg-white p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="flex items-center gap-2 font-bold">
                      <FileCheck2 className="h-5 w-5 text-primary" aria-hidden="true" />
                      {document.requirement_title} · {document.full_name}
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">{document.document_title}</p>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">{document.requirement_explanation}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {DOC_STATUS[document.review_status]} · Datei: {document.document_status} · Sicherheitsprüfung: {document.malware_scan_status}
                      {document.expires_on && ` · gültig bis ${formatDate(document.expires_on, 'd. MMM yyyy')}`}
                    </p>
                  </div>
                  {document.document_status === 'available' ? (
                    fileLinks[document.document_id] ? (
                      <a href={fileLinks[document.document_id]} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 font-bold text-primary hover:bg-accent">
                        <ExternalLink className="h-4 w-4" /> Datei öffnen
                      </a>
                    ) : (
                      <Button type="button" variant="outline" onClick={() => void openFile(document)}>
                        <ShieldCheck className="h-4 w-4" /> Datei sicher öffnen
                      </Button>
                    )
                  ) : (
                    <span className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">Datei bleibt in Quarantäne</span>
                  )}
                </div>
                {document.review_note && <p className="mt-3 rounded-xl bg-muted/50 p-3 text-sm">{document.review_note}</p>}
                <div className="mt-4 space-y-3 border-t pt-4">
                  <label className="block text-sm font-bold" htmlFor={`document-note-${document.document_id}`}>Hinweis</label>
                  <Textarea
                    id={`document-note-${document.document_id}`}
                    value={documentNotes[document.document_id] ?? ''}
                    onChange={(event) => setDocumentNotes((current) => ({ ...current, [document.document_id]: event.target.value }))}
                    placeholder="Bei Ablehnung oder Ersatzanforderung erforderlich."
                    maxLength={1000}
                    rows={2}
                  />
                  <div className="flex flex-wrap gap-2">
                    {document.review_status === 'uploaded' && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void reviewDocument(document, 'under_review')}
                        disabled={busy === `document-${document.document_id}` || document.document_status !== 'available'}
                      >
                        Prüfung beginnen
                      </Button>
                    )}
                    {document.review_status === 'under_review' && (
                      <Button type="button" onClick={() => void reviewDocument(document, 'verified')} disabled={busy === `document-${document.document_id}`}>
                        <BadgeCheck className="h-4 w-4" /> Nachweis bestätigen
                      </Button>
                    )}
                    {document.review_status !== 'verified' && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void reviewDocument(document, 'replacement_required')}
                          disabled={busy === `document-${document.document_id}` || (documentNotes[document.document_id] ?? '').trim().length < 3}
                        >
                          Ersatz anfordern
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => void reviewDocument(document, 'rejected')}
                          disabled={busy === `document-${document.document_id}` || (documentNotes[document.document_id] ?? '').trim().length < 3}
                        >
                          Ablehnen
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm font-bold text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words">{value || 'Nicht angegeben'}</dd>
    </div>
  );
}
