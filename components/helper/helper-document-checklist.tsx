'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, FileCheck2, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import { useAuth } from '@/components/auth-provider';
import {
  HELPER_DOCUMENT_STATUS_LABELS,
  type HelperDocumentRequirement,
  type HelperDocumentStatus,
} from '@/lib/helper-onboarding';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_BYTES = 10 * 1024 * 1024;

export function HelperDocumentChecklist() {
  const { session } = useAuth();
  const [requirements, setRequirements] = useState<HelperDocumentRequirement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [expiryDates, setExpiryDates] = useState<Record<string, string>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.rpc('get_my_helper_document_requirements');
    if (error) {
      console.error('helper requirements load failed', error);
      setFailed(true);
      return;
    }
    setRequirements((data ?? []) as HelperDocumentRequirement[]);
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.rpc('get_my_helper_document_requirements').then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.error('helper requirements load failed', error);
        setFailed(true);
        return;
      }
      setRequirements((data ?? []) as HelperDocumentRequirement[]);
    });
    return () => { active = false; };
  }, []);

  const upload = async (requirement: HelperDocumentRequirement) => {
    const input = inputs.current[requirement.requirement_id];
    const file = input?.files?.[0];
    if (!session?.user.id || !file) return;
    if (!ALLOWED_MIME.includes(file.type) || file.size > MAX_BYTES) {
      toast.error('Bitte wählen Sie eine PDF-, JPG- oder PNG-Datei bis 10 MB.');
      if (input) input.value = '';
      return;
    }
    const expiresOn = expiryDates[requirement.requirement_id] || null;
    if (requirement.requires_expiry_date && !expiresOn) {
      toast.error('Bitte ergänzen Sie das Ablaufdatum.');
      return;
    }

    setUploading(requirement.requirement_id);
    const safeName = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-80) || 'nachweis';
    const path = `helpers/${session.user.id}/${crypto.randomUUID()}-${safeName}`;
    const uploadResult = await supabase.storage.from('documents').upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadResult.error) {
      console.error('helper document upload failed', uploadResult.error);
      toast.error('Die Datei konnte nicht hochgeladen werden.');
      setUploading(null);
      return;
    }

    const { data: documentId, error } = await supabase.rpc('register_helper_professional_document', {
      p_requirement: requirement.requirement_id,
      p_path: path,
      p_title: file.name.replace(/\.[^.]+$/, '').slice(0, 160) || requirement.title,
      p_expires_on: expiresOn,
    });
    if (error || typeof documentId !== 'string') {
      console.error('helper document registration failed', error);
      await supabase.storage.from('documents').remove([path]);
      toast.error('Der Nachweis konnte nicht sicher registriert werden.');
      setUploading(null);
      return;
    }

    const { data: verification, error: verificationError } = await supabase.functions.invoke('document-verify', {
      body: { document_id: documentId },
    });
    if (verificationError) {
      console.error('helper document verification request failed', verificationError);
      toast.info('Die Datei ist privat gespeichert. Die Sicherheitsprüfung konnte gerade nicht gestartet werden.');
    } else if (verification?.status === 'rejected') {
      toast.error('Die Datei wurde bei der Sicherheitsprüfung abgelehnt.');
    } else if (verification?.status === 'available' && verification?.scan === 'not_configured') {
      toast.info('Dateiinhalt geprüft. Eine Virenprüfung war nicht konfiguriert und wurde nicht durchgeführt.');
    } else if (verification?.status === 'available') {
      toast.success('Die Datei ist für die Prüfung freigegeben.');
    } else {
      toast.info('Die Datei bleibt privat, bis die Sicherheitsprüfung abgeschlossen ist.');
    }
    setUploading(null);
    if (input) input.value = '';
    await load();
  };

  const retryVerification = async (requirement: HelperDocumentRequirement) => {
    if (!requirement.document_id) return;
    setUploading(requirement.requirement_id);
    const { data, error } = await supabase.functions.invoke('document-verify', {
      body: { document_id: requirement.document_id },
    });
    if (error) {
      console.error('helper document recheck failed', error);
      toast.error('Die Sicherheitsprüfung konnte nicht erneut gestartet werden.');
    } else if (data?.status === 'available') {
      toast.success('Die Datei ist für die manuelle Prüfung freigegeben.');
    } else if (data?.status === 'rejected') {
      toast.error('Die Datei wurde bei der Sicherheitsprüfung abgelehnt.');
    } else {
      toast.info('Die Datei bleibt privat, bis die Sicherheitsprüfung abgeschlossen ist.');
    }
    setUploading(null);
    await load();
  };

  if (failed) return <ErrorNotice text="Die Nachweisliste konnte nicht geladen werden." onRetry={load} />;
  if (requirements === null) return <LoadingBlock rows={2} />;
  if (requirements.length === 0) {
    return (
      <p className="rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">
        Wählen Sie zuerst Ihren Berufsstatus und mindestens eine Leistung aus. Danach zeigen wir nur passende Nachweise an.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <p className="rounded-2xl border border-primary/20 bg-accent/50 p-4 text-sm leading-relaxed">
        Die Liste richtet sich nach Ihrem Berufsstatus und den gewählten Leistungen. Optionale Nachweise sind keine pauschale gesetzliche Pflicht. Bitte laden Sie keine Steuer-, Bank- oder Ausweisnummern hoch.
      </p>
      {requirements.map((requirement) => (
        <section key={requirement.requirement_id} className="rounded-2xl border bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <h3 className="font-bold">
                  {requirement.title}
                  <span className="ml-2 text-xs font-medium text-muted-foreground">
                    {requirement.is_required ? '(Pflicht)' : '(optional)'}
                  </span>
                </h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{requirement.explanation}</p>
            </div>
            <DocumentStatus status={requirement.status} />
          </div>
          {requirement.file_status === 'quarantined' && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
              <p className="flex items-start gap-2">
                <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                Die Datei wartet auf die Sicherheitsprüfung und ist noch nicht für Prüfer zugänglich.
              </p>
              {requirement.document_id && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void retryVerification(requirement)}
                  disabled={uploading === requirement.requirement_id}
                >
                  Prüfung erneut versuchen
                </Button>
              )}
            </div>
          )}
          {requirement.expires_on && <p className="mt-3 text-xs text-muted-foreground">Ablaufdatum: {requirement.expires_on}</p>}
          {requirement.status === 'verified' && requirement.malware_scan_status === 'not_configured' && (
            <p className="mt-3 text-xs text-muted-foreground">
              Dateiinhalt geprüft; eine externe Virenprüfung war nicht konfiguriert.
            </p>
          )}
          {requirement.review_note && (
            <p className="mt-3 rounded-xl bg-muted/50 p-3 text-sm">
              <strong>Hinweis der Prüfung:</strong> {requirement.review_note}
            </p>
          )}
          {canReplace(requirement.status) && (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1 space-y-2">
                <label htmlFor={`helper-file-${requirement.requirement_id}`} className="text-sm font-bold">
                  {requirement.status === 'required' || requirement.status === 'missing' ? 'Datei auswählen' : 'Ersatzdatei auswählen'}
                </label>
                <Input
                  id={`helper-file-${requirement.requirement_id}`}
                  ref={(node) => { inputs.current[requirement.requirement_id] = node; }}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  aria-label={`${requirement.title} auswählen`}
                  className="min-h-12"
                />
                {requirement.requires_expiry_date && (
                  <Input
                    type="date"
                    value={expiryDates[requirement.requirement_id] ?? ''}
                    onChange={(event) => setExpiryDates((current) => ({ ...current, [requirement.requirement_id]: event.target.value }))}
                    aria-label={`Ablaufdatum für ${requirement.title}`}
                  />
                )}
                <p className="text-xs text-muted-foreground">PDF, JPG oder PNG · höchstens 10 MB</p>
              </div>
              <Button
                type="button"
                onClick={() => void upload(requirement)}
                disabled={!session || uploading === requirement.requirement_id}
                className="min-h-12"
              >
                {uploading === requirement.requirement_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Hochladen
              </Button>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function canReplace(status: HelperDocumentStatus) {
  return ['required', 'missing', 'rejected', 'expired', 'replacement_required'].includes(status);
}

function DocumentStatus({ status }: { status: HelperDocumentStatus }) {
  const positive = status === 'verified';
  const attention = ['required', 'rejected', 'expired', 'replacement_required'].includes(status);
  const Icon = positive ? CheckCircle2 : attention ? AlertTriangle : Clock3;
  return (
    <span className={cn(
      'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold',
      positive && 'bg-emerald-50 text-emerald-800',
      attention && 'bg-amber-50 text-amber-900',
      !positive && !attention && 'bg-muted text-muted-foreground',
    )}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {HELPER_DOCUMENT_STATUS_LABELS[status]}
    </span>
  );
}
