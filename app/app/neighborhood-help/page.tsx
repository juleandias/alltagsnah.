'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  ClipboardList,
  FileText,
  LockKeyhole,
  Printer,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import JSZip from 'jszip';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { fetchRecipientRefs, type RecipientRef } from '@/lib/queries';
import { supabase } from '@/lib/supabase';

type Rule = {
  state_code: string;
  state_name: string;
  configuration_status: 'configured' | 'not_configured';
  source_url: string | null;
  effective_from: string | null;
  source_checked_at: string | null;
  rule_payload: Record<string, unknown> | null;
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
  training_path: 'course' | 'info';
  training_confirmed: boolean;
  insurer_data_match_consent: boolean;
  supported_person_count: number;
  review_status: 'pending' | 'reviewed' | 'needs_changes';
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type AssistanceRecord = {
  id: string;
  application_id: string;
  activity_date: string;
  activity_type: 'companionship' | 'shopping' | 'walk' | 'household' | 'other';
  duration_minutes: number;
  expense_amount: number | string;
  expense_note: string | null;
  insurer_confirmation_status: 'pending' | 'confirmed' | 'declined';
  insurer_note: string | null;
  created_at: string;
};

type AssistanceDocument = {
  id: string;
  application_id: string | null;
  record_id: string | null;
  uploaded_by: string;
  document_type: 'training' | 'expense' | 'other';
  storage_path: string;
  title: string;
  mime_type: string;
  size_bytes: number;
  status: 'quarantined' | 'available' | 'rejected';
  created_at: string;
};

const STATES = [
  ['DE-BW', 'Baden-Württemberg'], ['DE-BY', 'Bayern'], ['DE-BE', 'Berlin'],
  ['DE-BB', 'Brandenburg'], ['DE-HB', 'Bremen'], ['DE-HH', 'Hamburg'],
  ['DE-HE', 'Hessen'], ['DE-MV', 'Mecklenburg-Vorpommern'], ['DE-NI', 'Niedersachsen'],
  ['DE-NW', 'Nordrhein-Westfalen'], ['DE-RP', 'Rheinland-Pfalz'], ['DE-SL', 'Saarland'],
  ['DE-SN', 'Sachsen'], ['DE-ST', 'Sachsen-Anhalt'], ['DE-SH', 'Schleswig-Holstein'],
  ['DE-TH', 'Thüringen'],
] as const;

const ACTIVITY_LABELS: Record<AssistanceRecord['activity_type'], string> = {
  companionship: 'Gesellschaft leisten',
  shopping: 'Einkauf',
  walk: 'Spaziergang',
  household: 'Alltag im Haushalt',
  other: 'Sonstige Nachbarschaftshilfe',
};

const REVIEW_LABELS: Record<Application['review_status'], string> = {
  pending: 'Wird von der Plattform geprüft',
  reviewed: 'Plattformprüfung abgeschlossen',
  needs_changes: 'Rückfrage oder Änderung nötig',
};

const INSURER_LABELS: Record<AssistanceRecord['insurer_confirmation_status'], string> = {
  pending: 'Bestätigung der Pflegekasse: ausstehend',
  confirmed: 'Laut eigener Angabe bestätigt',
  declined: 'Laut eigener Angabe abgelehnt',
};

const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const TK_RECEIPT_GUIDE_URL = 'https://www.tk.de/techniker/pflegeversicherung/ueberblick-pflegeleistungen-pflegegrade/zu-hause-gepflegt/angebote-unterstuetzung-alltag-entlastung-pflege/nachbarschaftshilfe-uebersicht-bundeslaender-2157582';
const TK_RECEIPT_FORM_URL = 'https://caas.tk.de/headless/caas/v1/public/web/tkmedia/2169734/38c66c329241c7593f4fac058399021e/229dabcdc8f9e920c02bf767cf4729284e1348494042dd002f234a8b3a670ad1/rechnungsvordruck-entlastungsleistungen.pdf';
const TK_RECEIPT_SOURCE_CHECKED_AT = '2026-12-02';
type TailoredReceiptInsurer = 'tk';

function dateToday() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' }).format(new Date(value));
}

function euro(value: number | string) {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(value) || 0);
}

function byteLabel(value: number) {
  return value > 1024 * 1024
    ? `${(value / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(value / 1024))} KB`;
}

function escapeHtml(value: string | null | undefined) {
  return (value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

function buildTkReceiptChecklist(record: AssistanceRecord) {
  return {
    insurer: 'Techniker Krankenkasse (TK)',
    export_type: 'preparation_only_not_official_or_approved',
    source_checked_at: TK_RECEIPT_SOURCE_CHECKED_AT,
    source_urls: [TK_RECEIPT_GUIDE_URL, TK_RECEIPT_FORM_URL],
    verified_receipt_fields: [
      { field: 'service_date', label: 'Datum der Betreuung', value: record.activity_date },
      { field: 'support_hours', label: 'Stundenzahl der Unterstützung', value: Number((record.duration_minutes / 60).toFixed(2)) },
      { field: 'allowance_per_hour_eur', label: 'Aufwandsentschädigung pro Stunde', value: null, note: 'Not stored by the platform; enter the actual amount on the official TK form.' },
      { field: 'amount_paid_eur', label: 'Gezahlter Betrag', value: null, note: 'Not stored by the platform; enter the actual amount on the official TK form.' },
      { field: 'recipient_signature', label: 'Unterschrift der unterstützten Person', value: null, note: 'Must be completed outside the platform.' },
      { field: 'helper_signature', label: 'Unterschrift der Nachbarschaftshilfe', value: null, note: 'Must be completed outside the platform.' },
    ],
    recorded_out_of_pocket_expenses_eur: Number(record.expense_amount),
    recorded_expense_semantics: 'Actual out-of-pocket expenses only; not the hourly allowance or amount paid to the helper.',
    omitted_personal_and_bank_details: 'The linked official TK form asks for personal, insurance, and payment details. They are not copied into this export.',
    notice: 'This is a preparation checklist, not the official TK form, an insurer approval, or a promise of reimbursement. TK decides whether costs can be reimbursed.',
  };
}

function buildTkReceiptChecklistHtml(record: AssistanceRecord) {
  const hours = Number((record.duration_minutes / 60).toFixed(2));
  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8">
    <title>TK-Beleg vorbereiten</title>
    <style>
      body { font: 16px/1.6 system-ui, sans-serif; color: #253a32; background: #fff; padding: 32px; max-width: 760px; margin: auto; }
      h1 { font: 32px Georgia, serif; }
      h2 { margin-top: 28px; }
      .notice { padding: 16px; background: #fbf5e8; border: 1px solid #e7d3a8; border-radius: 12px; }
      dl { display: grid; grid-template-columns: 240px 1fr; border-top: 1px solid #d9ded8; }
      dt, dd { margin: 0; padding: 10px 4px; border-bottom: 1px solid #d9ded8; }
      dt { font-weight: 700; }
      a { color: #315e49; }
    </style>
  </head>
  <body>
    <main>
      <p>Private Vorbereitung · ${escapeHtml(formatDate(record.activity_date))}</p>
      <h1>Techniker Krankenkasse: Beleg vorbereiten</h1>
      <p class="notice"><strong>Kein offizielles TK-Formular und keine TK-Freigabe.</strong> Die Techniker Krankenkasse entscheidet selbst über Anerkennung und Erstattung.</p>
      <h2>Aus diesem Datensatz übernommen</h2>
      <dl>
        <dt>Datum der Betreuung</dt><dd>${escapeHtml(record.activity_date)}</dd>
        <dt>Stundenzahl der Unterstützung</dt><dd>${hours} Stunden</dd>
      </dl>
      <h2>Auf dem offiziellen TK-Formular ergänzen</h2>
      <ul>
        <li>Aufwandsentschädigung pro Stunde</li>
        <li>Gezahlter Betrag</li>
        <li>Unterschrift der unterstützten Person</li>
        <li>Unterschrift der Nachbarschaftshilfe</li>
        <li>Weitere persönliche, Versicherungs- und Zahlungsangaben, die das offizielle TK-Formular verlangt</li>
      </ul>
      <p>Die hier erfassten tatsächlichen Auslagen (${escapeHtml(euro(record.expense_amount))}) sind nicht die Aufwandsentschädigung oder der gezahlte Betrag an die Nachbarschaftshilfe. Diese Werte werden nicht geschätzt oder automatisch übertragen.</p>
      <h2>Offizielle TK-Quellen</h2>
      <ul>
        <li><a href="${TK_RECEIPT_GUIDE_URL}">TK-Hinweise zur Nachbarschaftshilfe und Quittung</a></li>
        <li><a href="${TK_RECEIPT_FORM_URL}">TK-Rechnungsvordruck für Entlastungsleistungen</a></li>
      </ul>
      <p>Quellen zuletzt geprüft am ${TK_RECEIPT_SOURCE_CHECKED_AT}. Reichen Sie für die offizielle Abrechnung das TK-Formular ausgefüllt und unterschrieben ein.</p>
    </main>
  </body>
</html>`;
}

function StatusPill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' }) {
  const tones = {
    neutral: 'border-[#d8ddd6] bg-[#f4f5ef] text-[#59665f]',
    good: 'border-[#bed7c6] bg-[#edf5ef] text-[#27603d]',
    warn: 'border-[#e7d3a8] bg-[#fbf5e8] text-[#775b1d]',
  };
  return <span className={`inline-flex max-w-full items-center rounded-full border px-3 py-1 text-xs font-semibold leading-5 ${tones[tone]}`}>{children}</span>;
}

export default function NeighborhoodHelpPage() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [recipients, setRecipients] = useState<RecipientRef[] | null>(null);
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [records, setRecords] = useState<AssistanceRecord[] | null>(null);
  const [documents, setDocuments] = useState<AssistanceDocument[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedRecipient, setSelectedRecipient] = useState('');
  const [selectedState, setSelectedState] = useState('DE-NW');
  const [selectedApplicationId, setSelectedApplicationId] = useState('');
  const [savingApplication, setSavingApplication] = useState(false);
  const [savingRecord, setSavingRecord] = useState(false);
  const [uploading, setUploading] = useState(false);
  const selectedApplicationIdRef = useRef('');
  const [volunteerDeclared, setVolunteerDeclared] = useState(false);
  const [related, setRelated] = useState(false);
  const [sameHousehold, setSameHousehold] = useState(false);
  const [registeredCaregiver, setRegisteredCaregiver] = useState(false);
  const [trainingPath, setTrainingPath] = useState<'course' | 'info'>('info');
  const [trainingConfirmed, setTrainingConfirmed] = useState(false);
  const [insurerConsent, setInsurerConsent] = useState(false);
  const [supportedCount, setSupportedCount] = useState('');
  const [activityDate, setActivityDate] = useState(dateToday());
  const [activityType, setActivityType] = useState<AssistanceRecord['activity_type']>('companionship');
  const [duration, setDuration] = useState('60');
  const [expense, setExpense] = useState('');
  const [expenseNote, setExpenseNote] = useState('');
  const [documentType, setDocumentType] = useState<'training' | 'expense' | 'other'>('training');
  const [documentTarget, setDocumentTarget] = useState<'application' | 'record'>('application');
  const [selectedDocumentRecordId, setSelectedDocumentRecordId] = useState('');
  const [insurerUpdates, setInsurerUpdates] = useState<Record<string, { status: AssistanceRecord['insurer_confirmation_status']; note: string }>>({});
  const [tailoredInsurerByRecord, setTailoredInsurerByRecord] = useState<Record<string, TailoredReceiptInsurer | ''>>({});
  const [savingInsurerStatus, setSavingInsurerStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const applyApplication = useCallback((application: Application | null) => {
    setVolunteerDeclared(application?.volunteer_declared ?? false);
    setRelated(application?.related_within_second_degree ?? false);
    setSameHousehold(application?.same_household ?? false);
    setRegisteredCaregiver(application?.is_registered_caregiver ?? false);
    setTrainingPath(application?.training_path ?? 'info');
    setTrainingConfirmed(application?.training_confirmed ?? false);
    setInsurerConsent(application?.insurer_data_match_consent ?? false);
    setSupportedCount(application ? String(application.supported_person_count) : '');
  }, []);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [ruleResult, refs, appResult, recordResult, documentResult] = await Promise.all([
        supabase.from('neighborhood_assistance_rules').select('state_code, state_name, configuration_status, source_url, effective_from, source_checked_at, rule_payload'),
        fetchRecipientRefs(userId),
        supabase.from('neighborhood_volunteer_applications').select('*').eq('volunteer_id', userId).order('updated_at', { ascending: false }),
        supabase.from('neighborhood_assistance_records').select('*').order('activity_date', { ascending: false }),
        supabase.from('neighborhood_assistance_documents').select('*').order('created_at', { ascending: false }),
      ]);
      const queryError = ruleResult.error || appResult.error || recordResult.error || documentResult.error;
      if (queryError) throw queryError;
      const managedRefs = refs.filter((r) => r.canManage);
      const recipientIds = new Set(managedRefs.map((r) => r.id));
      const nextApps = ((appResult.data ?? []) as Application[]).filter((a) => recipientIds.has(a.recipient_id));
      const appIds = new Set(nextApps.map((a) => a.id));
      const selectedApplication = nextApps.find((a) => a.id === selectedApplicationIdRef.current) ?? nextApps[0] ?? null;
      setRules((ruleResult.data ?? []) as Rule[]);
      setRecipients(managedRefs);
      setApplications(nextApps);
      setRecords(((recordResult.data ?? []) as AssistanceRecord[]).filter((r) => appIds.has(r.application_id)));
      setDocuments(((documentResult.data ?? []) as AssistanceDocument[]).filter((d) => (d.application_id && appIds.has(d.application_id)) || (d.record_id && ((recordResult.data ?? []) as AssistanceRecord[]).some((r) => r.id === d.record_id && appIds.has(r.application_id)))));
      selectedApplicationIdRef.current = selectedApplication?.id ?? '';
      setSelectedApplicationId(selectedApplication?.id ?? '');
      setSelectedRecipient(selectedApplication?.recipient_id ?? managedRefs[0]?.id ?? '');
      setSelectedState(selectedApplication?.state_code ?? 'DE-NW');
      applyApplication(selectedApplication);
      setFailed(false);
    } catch (error) {
      console.error('neighborhood assistance load failed', error);
      setFailed(true);
    }
  }, [applyApplication, userId]);

  // This effect starts the Supabase load; state changes happen only after its requests settle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const managedRecipients = recipients ?? [];
  const currentApplication = applications?.find((a) => a.id === selectedApplicationId) ?? null;
  const currentRule = rules?.find((r) => r.state_code === selectedState);
  const currentRecords = useMemo(
    () => (records ?? []).filter((r) => r.application_id === selectedApplicationId),
    [records, selectedApplicationId],
  );
  const currentDocuments = useMemo(
    () => (documents ?? []).filter((d) => d.application_id === selectedApplicationId || currentRecords.some((r) => r.id === d.record_id)),
    [documents, selectedApplicationId, currentRecords],
  );
  const stateName = (code: string) => STATES.find(([id]) => id === code)?.[1] ?? code;
  const hasConfiguredRules = currentRule?.configuration_status === 'configured';
  const selectedMonth = activityDate.slice(0, 7);
  const monthlyExpenses = currentRecords
    .filter((r) => r.activity_date.slice(0, 7) === selectedMonth)
    .reduce((total, r) => total + Number(r.expense_amount || 0), 0);
  const configuredStateCodes = new Set(
    (rules ?? []).filter((rule) => rule.configuration_status === 'configured').map((rule) => rule.state_code),
  );

  const saveApplication = async (event: FormEvent) => {
    event.preventDefault();
    if (!userId || !selectedRecipient) return;
    setSavingApplication(true);
    const { data, error } = await supabase.rpc('save_neighborhood_volunteer_application', {
      p_id: currentApplication?.id ?? null,
      p_recipient: selectedRecipient,
      p_state_code: selectedState,
      p_volunteer_declared: volunteerDeclared,
      p_related_within_second_degree: related,
      p_same_household: sameHousehold,
      p_is_registered_caregiver: registeredCaregiver,
      p_training_path: trainingPath,
      p_training_confirmed: trainingConfirmed,
      p_insurer_data_match_consent: insurerConsent,
      p_supported_person_count: Number(supportedCount),
    });
    if (error || typeof data !== 'string') {
      console.error('neighborhood application save failed', error);
      toast.error('Die Angaben konnten nicht gespeichert werden.');
      setSavingApplication(false);
      return;
    }
    toast.success('Ihre Selbstauskunft wurde gespeichert.');
    selectedApplicationIdRef.current = data;
    setSelectedApplicationId(data);
    setSavingApplication(false);
    await load();
  };

  const saveRecord = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentApplication || !activityDate || Number(duration) < 1 || Number(expense) < 0) return;
    setSavingRecord(true);
    const { data, error } = await supabase.rpc('record_neighborhood_assistance', {
      p_application: currentApplication.id,
      p_activity_date: activityDate,
      p_activity_type: activityType,
      p_duration_minutes: Number(duration),
      p_expense_amount: Number(expense || 0),
      p_expense_note: expenseNote.trim() || null,
    });
    if (error || typeof data !== 'string') {
      console.error('neighborhood record save failed', error);
      toast.error('Die Hilfe konnte nicht dokumentiert werden.');
      setSavingRecord(false);
      return;
    }
    toast.success('Die geleistete Hilfe wurde dokumentiert.');
    setExpense('');
    setExpenseNote('');
    setSavingRecord(false);
    await load();
  };

  const saveInsurerStatus = async (record: AssistanceRecord) => {
    const update = insurerUpdates[record.id] ?? {
      status: record.insurer_confirmation_status,
      note: record.insurer_note ?? '',
    };
    setSavingInsurerStatus(record.id);
    const { error } = await supabase.rpc('report_neighborhood_insurer_status', {
      p_record: record.id,
      p_status: update.status,
      p_note: update.note.trim(),
    });
    setSavingInsurerStatus(null);
    if (error) {
      console.error('neighborhood insurer status save failed', error);
      toast.error('Die Rückmeldung der Pflegekasse konnte nicht gespeichert werden.');
      return;
    }
    setInsurerUpdates((current) => {
      const next = { ...current };
      delete next[record.id];
      return next;
    });
    toast.success('Ihre Mitteilung wurde gespeichert.');
    await load();
  };

  const uploadDocument = async (event: FormEvent) => {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!userId || !currentApplication || !file) return;
    if (!FILE_TYPES.includes(file.type) || file.size > MAX_FILE_SIZE) {
      toast.error('Bitte wählen Sie eine PDF-, JPG- oder PNG-Datei bis 10 MB.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    const selectedRecordId = documentTarget === 'record'
      ? (currentRecords.find((record) => record.id === selectedDocumentRecordId) ?? currentRecords[0])?.id
      : undefined;
    if (documentTarget === 'record' && !selectedRecordId) {
      toast.error('Dokumentieren Sie zuerst eine Hilfeleistung.');
      return;
    }
    setUploading(true);
    const parentId = selectedRecordId ?? currentApplication.id;
    const path = `${userId}/${parentId}/${crypto.randomUUID()}`;
    const uploaded = await supabase.storage.from('neighborhood-assistance').upload(path, file, { contentType: file.type, upsert: false });
    if (uploaded.error) {
      console.error('neighborhood file upload failed', uploaded.error);
      toast.error('Die Datei konnte nicht privat gespeichert werden.');
      setUploading(false);
      return;
    }
    const { data, error } = await supabase.rpc('register_neighborhood_document', {
      p_application: currentApplication.id,
      p_record: selectedRecordId ?? null,
      p_path: path,
      p_title: file.name.slice(0, 160),
      p_document_type: documentType,
    });
    if (error || typeof data !== 'string') {
      console.error('neighborhood document registration failed', error);
      await supabase.storage.from('neighborhood-assistance').remove([path]);
      toast.error('Die Datei konnte nicht zugeordnet werden.');
      setUploading(false);
      return;
    }
    const verification = await supabase.functions.invoke('neighborhood-document-verify', { body: { document_id: data } });
    if (verification.error) {
      console.error('neighborhood document verification failed', verification.error);
      toast.info('Datei gespeichert. Die Sicherheitsprüfung ist noch offen.');
    } else if (verification.data?.status === 'available') {
      toast.success('Datei geprüft und privat gespeichert.');
    } else if (verification.data?.status === 'rejected') {
      toast.error('Die Datei wurde bei der Sicherheitsprüfung abgelehnt.');
    } else {
      toast.info('Datei gespeichert. Sie bleibt bis zum Abschluss der Sicherheitsprüfung gesperrt.');
    }
    if (fileRef.current) fileRef.current.value = '';
    setUploading(false);
    await load();
  };

  const openDocument = async (document: AssistanceDocument) => {
    if (document.status !== 'available') {
      toast.info(document.status === 'rejected' ? 'Diese Datei wurde abgelehnt und kann nicht geöffnet werden.' : 'Diese Datei wird noch geprüft.');
      return;
    }
    const { data, error } = await supabase.storage.from('neighborhood-assistance').createSignedUrl(document.storage_path, 60, { download: document.title });
    if (error || !data?.signedUrl) {
      console.error('neighborhood document signed URL failed', error);
      toast.error('Der private Dateilink konnte nicht erstellt werden.');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const recheckDocument = async (document: AssistanceDocument) => {
    const { data, error } = await supabase.functions.invoke('neighborhood-document-verify', {
      body: { document_id: document.id },
    });
    if (error) {
      console.error('neighborhood document recheck failed', error);
      toast.info('Die Prüfung läuft noch. Sie können es später erneut versuchen.');
      return;
    }
    if (data?.status === 'available') toast.success('Datei geprüft und freigegeben.');
    else if (data?.status === 'rejected') toast.error('Die Datei wurde abgelehnt.');
    else toast.info('Die Datei wird weiterhin geprüft.');
    await load();
  };

  const downloadReceipt = async (record: AssistanceRecord, insurer?: TailoredReceiptInsurer) => {
    const linkedDocs = currentDocuments.filter((d) => d.record_id === record.id && d.status === 'available');
    const zip = new JSZip();
    const supportingFiles: { title: string; archive_file: string; mime_type: string }[] = [];
    try {
      for (const [index, document] of linkedDocs.entries()) {
        const { data, error } = await supabase.storage.from('neighborhood-assistance').download(document.storage_path);
        if (error || !data) throw error ?? new Error('Document download failed');
        const safeName = document.title.replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(-100) || `nachweis-${index + 1}`;
        const archiveFile = `nachweise/${String(index + 1).padStart(2, '0')}-${safeName}`;
        zip.file(archiveFile, data);
        supportingFiles.push({ title: document.title, archive_file: archiveFile, mime_type: document.mime_type });
      }
    } catch (error) {
      console.error('neighborhood receipt export failed', error);
      toast.error('Die Belege konnten nicht vollständig exportiert werden. Bitte versuchen Sie es erneut.');
      return;
    }
    const manifest = {
      dokumenttyp: 'Nachbarschaftshilfe – private Dokumentation, keine Rechnung',
      activity_date: record.activity_date,
      activity_type: ACTIVITY_LABELS[record.activity_type],
      duration_minutes: record.duration_minutes,
      recorded_expense_eur: Number(record.expense_amount),
      expense_note: record.expense_note,
      expense_amount_semantics: 'Actual out-of-pocket expenses only; not helper compensation or the amount paid to the helper.',
      insurer_confirmation: record.insurer_confirmation_status,
      insurer_confirmation_source: 'user_reported',
      insurer_note: record.insurer_note,
      supporting_files: supportingFiles,
      notice: 'Erfasste Ausgaben sind keine Zusage zur Erstattung. Bestätigung und Erstattungsfähigkeit entscheidet die zuständige Pflegekasse.',
      ...(insurer === 'tk' ? {
        tailored_export: {
          insurer: 'Techniker Krankenkasse (TK)',
          status: 'preparation_only_not_official_or_approved',
          source_checked_at: TK_RECEIPT_SOURCE_CHECKED_AT,
          source_urls: [TK_RECEIPT_GUIDE_URL, TK_RECEIPT_FORM_URL],
        },
      } : {}),
    };
    zip.file('nachweis.json', JSON.stringify(manifest, null, 2));
    if (insurer === 'tk') {
      zip.file('tk-vorbereitung.json', JSON.stringify(buildTkReceiptChecklist(record), null, 2));
      zip.file('tk-vorbereitung.html', buildTkReceiptChecklistHtml(record));
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `nachbarschaftshilfe-${record.activity_date}${insurer === 'tk' ? '-tk-vorbereitung' : ''}.zip`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const printReceipt = (record: AssistanceRecord) => {
    const docs = currentDocuments.filter((d) => d.record_id === record.id);
    const body = `<main><p class="eyebrow">Private Dokumentation · Nachbarschaftshilfe</p><h1>Nachweis geleisteter Hilfe</h1><dl><dt>Datum</dt><dd>${escapeHtml(formatDate(record.activity_date))}</dd><dt>Art der Hilfe</dt><dd>${escapeHtml(ACTIVITY_LABELS[record.activity_type])}</dd><dt>Dauer</dt><dd>${record.duration_minutes} Minuten</dd><dt>Erfasste Auslagen</dt><dd>${escapeHtml(euro(record.expense_amount))}</dd><dt>Hinweis</dt><dd>${escapeHtml(record.expense_note || '—')}</dd><dt>Status Pflegekasse</dt><dd>${escapeHtml(INSURER_LABELS[record.insurer_confirmation_status])}</dd></dl><p>Diese Dokumentation ist keine Rechnung und keine Zusage zur Erstattung. Über eine mögliche Anerkennung und Erstattung entscheidet ausschließlich die zuständige Pflegekasse.</p><h2>Beigefügte Nachweise</h2><ul>${docs.filter((d) => d.status === 'available').map((d) => `<li>${escapeHtml(d.title)} (${escapeHtml(d.mime_type)})</li>`).join('') || '<li>Keine verfügbaren Dateien zugeordnet</li>'}</ul><div class="signatures"><div>Unterschrift der unterstützten Person</div><div>Unterschrift der Nachbarschaftshilfe</div></div><p class="small">Unterschriften bestätigen nur die dokumentierte Durchführung. Sie begründen keine Erstattungszusage.</p></main>`;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      toast.error('Das Druckfenster wurde vom Browser blockiert.');
      return;
    }
    printWindow.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Nachweis Nachbarschaftshilfe</title><style>body{font:16px/1.6 system-ui,sans-serif;color:#253a32;background:#fff;padding:40px;max-width:760px;margin:auto}h1{font:36px Georgia,serif}h2{margin-top:32px}.eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:#507263}dl{display:grid;grid-template-columns:190px 1fr;border-top:1px solid #d9ded8}dt,dd{margin:0;padding:12px 4px;border-bottom:1px solid #d9ded8}dt{font-weight:700;color:#53645b}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:54px}.signatures div{border-top:1px solid #64746b;padding-top:8px;font-size:13px}.small{font-size:12px;color:#58665f}</style></head><body>${body}<script>window.onload=()=>window.print()</script></body></html>`);
    printWindow.document.close();
  };

  if (failed) {
    return <div className="mx-auto max-w-5xl"><PageHeader title="Nachbarschaftshilfe" text="Private Dokumentation geleisteter Hilfe – getrennt von Anbieterbuchungen und Rechnungen." /><ErrorNotice text="Die Daten zur Nachbarschaftshilfe konnten nicht geladen werden." onRetry={load} /></div>;
  }
  if (rules === null || recipients === null || applications === null || records === null || documents === null) {
    return <div className="mx-auto max-w-5xl"><PageHeader title="Nachbarschaftshilfe" text="Private Dokumentation geleisteter Hilfe – getrennt von Anbieterbuchungen und Rechnungen." /><LoadingBlock rows={4} /></div>;
  }

  const recipientOptions = managedRecipients;
  const relatedDocs = currentDocuments;
  const rulePayload = currentRule?.rule_payload ?? {};
  const requirementSummary = Array.isArray(rulePayload.requirements_summary)
    ? rulePayload.requirements_summary.filter((item): item is string => typeof item === 'string')
    : [];
  const platformCheckLimitations = Array.isArray(rulePayload.platform_check_limitations)
    ? rulePayload.platform_check_limitations.filter((item): item is string => typeof item === 'string')
    : [];
  const legalSource = typeof rulePayload.legal_source === 'string' ? rulePayload.legal_source : null;
  const supportsPreliminaryCheck = rulePayload.preliminary_check_supported !== false;
  const trainingPaths = Array.isArray(rulePayload.training_paths) ? rulePayload.training_paths : [];
  const hasTrainingEvidence = relatedDocs.some((document) => document.document_type === 'training' && document.status === 'available');
  const apparentChecks: [string, boolean][] = hasConfiguredRules && supportsPreliminaryCheck ? [
    ['Freiwillige Hilfe erklärt', rulePayload.volunteer_declaration_required !== true || volunteerDeclared],
    ['Nicht bis zum zweiten Grad verwandt', rulePayload.exclude_relationship_within_second_degree !== true || !related],
    ['Kein gemeinsamer Haushalt', rulePayload.exclude_shared_household !== true || !sameHousehold],
    ['Nicht als Pflegeperson registriert', rulePayload.exclude_registered_caregiver !== true || !registeredCaregiver],
    [
      'Qualifizierungsweg dokumentiert',
      trainingConfirmed && (
        (trainingPath === 'course' && trainingPaths.includes('course') && hasTrainingEvidence)
        || (trainingPath === 'info' && trainingPaths.includes('information_material_confirmation'))
      ),
    ],
    ['Datenabgleich-Einwilligung erklärt', rulePayload.insurer_data_match_consent_required !== true || insurerConsent],
  ] : [];
  const apparentlyFulfilled = hasConfiguredRules && supportsPreliminaryCheck && apparentChecks.every(([, complete]) => complete);

  return (
    <div className="mx-auto max-w-5xl pb-12">
      <PageHeader
        title="Nachbarschaftshilfe"
        text="Ein privater Ort, um freiwillige Hilfe und tatsächliche Auslagen festzuhalten. Keine Anbieterbuchung, keine Rechnung."
      />

      <section className="mb-8 overflow-hidden rounded-3xl border border-[#d9dfd7] bg-[#f3f4ed]">
        <div className="flex gap-4 p-5 sm:p-7">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#e7eee5] text-[#315e49]"><AlertTriangle className="h-5 w-5" /></span>
          <div>
            <h2 className="font-display text-xl text-[#253a32]">Eine Erstattung ist nicht garantiert.</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[#53645b]">Die Plattform dokumentiert Ihre Angaben und Auslagen. Ob Nachbarschaftshilfe anerkannt und etwas erstattet wird, entscheidet allein die zuständige Pflegekasse. Auch ein angezeigter Prüfstatus oder eine Regelübersicht ist keine Zusage.</p>
          </div>
        </div>
        <div className="grid gap-px bg-[#d9dfd7] sm:grid-cols-3">
          {[
            ['Selbstauskunft', 'Angaben stammen von Ihnen.'],
            ['Plattformprüfung', 'Prüft nicht die Pflegekasse.'],
            ['Pflegekasse', 'Bestätigt oder entscheidet selbst.'],
          ].map(([title, text]) => <div key={title} className="bg-[#fafaf6] px-5 py-4"><p className="text-sm font-bold text-[#315e49]">{title}</p><p className="mt-1 text-sm text-[#66756d]">{text}</p></div>)}
        </div>
      </section>

      <section className="mb-9 rounded-3xl border border-[#d9dfd7] bg-white p-5 sm:p-7">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-[#315e49]" />
          <div>
            <h2 className="font-display text-2xl">Für welches Bundesland gelten die Angaben?</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Die Regeln unterscheiden sich je nach Bundesland. Angezeigt werden nur Länder mit hinterlegter, überprüfter Quelle; alle übrigen bleiben ausdrücklich ungeprüft.</p>
          </div>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr]">
          <div className="space-y-2">
            <Label htmlFor="recipient-select">Person, für die Hilfe dokumentiert wird</Label>
            {recipientOptions.length > 0 ? (
              <select id="recipient-select" className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" value={selectedRecipient} onChange={(e) => { const recipientId = e.target.value; const existing = applications.find((a) => a.recipient_id === recipientId) ?? null; selectedApplicationIdRef.current = existing?.id ?? ''; setSelectedRecipient(recipientId); setSelectedApplicationId(existing?.id ?? ''); setSelectedState(existing?.state_code ?? 'DE-NW'); applyApplication(existing); }}>
                {recipientOptions.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
              </select>
            ) : <p className="rounded-xl bg-[#f4f5ef] p-3 text-sm text-muted-foreground">Es ist keine Person verfügbar, die Sie verwalten dürfen.</p>}
            <p className="text-xs text-muted-foreground">Nur Personen mit Verwaltungszugriff werden angeboten.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="state-select">Bundesland</Label>
            <select id="state-select" className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" value={selectedState} onChange={(e) => setSelectedState(e.target.value)} disabled={currentRecords.length > 0}>
              {STATES.map(([code, name]) => <option key={code} value={code}>{configuredStateCodes.has(code) ? `${name} · Regelstand hinterlegt` : name}</option>)}
            </select>
          </div>
        </div>
        <div className={`mt-5 rounded-2xl border p-4 ${hasConfiguredRules ? 'border-[#c7d9cb] bg-[#f2f7f1]' : 'border-[#e7d3a8] bg-[#fbf5e8]'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={hasConfiguredRules ? 'good' : 'warn'}>{hasConfiguredRules ? 'Regelstand hinterlegt' : 'Regeln nicht hinterlegt'}</StatusPill>
            <span className="font-semibold">{currentRule?.state_name ?? stateName(currentApplication?.state_code ?? selectedState)}</span>
          </div>
          {hasConfiguredRules ? (
            <div className="mt-2 text-sm leading-6 text-[#53645b]">
              <p>Diese Regelübersicht gilt nur für {currentRule.state_name} und ist keine Leistungszusage.</p>
              <p className="mt-1">Wirksam ab: <strong>{currentRule.effective_from ? formatDate(currentRule.effective_from) : 'Im Regel-Datensatz nicht angegeben'}</strong></p>
              {currentRule.source_checked_at && <p className="mt-1">Quelle zuletzt geprüft: <strong>{formatDate(currentRule.source_checked_at)}</strong></p>}
              {requirementSummary.length > 0 && (
                <div className="mt-4">
                  <p className="font-semibold">Hinterlegte Landesvoraussetzungen</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {requirementSummary.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              )}
              {platformCheckLimitations.length > 0 && (
                <div className="mt-4 rounded-xl border border-[#e7d3a8] bg-[#fbf5e8] p-3">
                  <p className="font-semibold text-[#745c2b]">Von der Plattform nicht erfasst oder geprüft</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-[#745c2b]">
                    {platformCheckLimitations.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                {currentRule.source_url && <a className="inline-flex font-semibold text-[#315e49] underline underline-offset-4" href={currentRule.source_url} target="_blank" rel="noreferrer">Offizielle Hinweise öffnen</a>}
                {legalSource && <a className="inline-flex font-semibold text-[#315e49] underline underline-offset-4" href={legalSource} target="_blank" rel="noreferrer">Rechtsgrundlage öffnen</a>}
              </div>
            </div>
          ) : <p className="mt-2 text-sm leading-6 text-[#745c2b]">Für {currentRule?.state_name ?? stateName(selectedState)} sind die Regeln noch nicht hinterlegt. Wir verwenden hier ausdrücklich nicht die NRW-Regeln. Eine Qualifikation für dieses Bundesland wird daher nicht angezeigt oder behauptet.</p>}
        </div>
        {currentApplication && <div className="mt-4 flex flex-wrap gap-2"><StatusPill>Selbstauskunft gespeichert</StatusPill><StatusPill tone={currentApplication.review_status === 'reviewed' ? 'good' : 'warn'}>{REVIEW_LABELS[currentApplication.review_status]}</StatusPill></div>}
      </section>

      {recipientOptions.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Noch keine verwaltbare Person" text="Sobald Sie eine Person in Ihrem Familienbereich verwalten dürfen, können Sie hier eine Selbstauskunft anlegen." />
      ) : (
        <>
          <section className="mb-9 rounded-3xl border border-[#d9dfd7] bg-white p-5 sm:p-7">
            <div className="mb-6">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#6b7d70]">01 · Angaben</p>
              <h2 className="mt-2 font-display text-2xl">Selbstauskunft zur Hilfe</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Das sind Ihre eigenen Erklärungen, keine Zertifizierung. Bitte tragen Sie keine Diagnosen, Versicherungsnummern, Geburtsdaten oder medizinischen Notizen ein.</p>
              {currentRecords.length > 0 && <p className="mt-2 text-sm text-muted-foreground">Nach einer dokumentierten Hilfe können diese Angaben nicht mehr geändert werden. So bleiben die bisherigen Nachweise nachvollziehbar.</p>}
            </div>
            <form onSubmit={saveApplication} className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex items-start gap-3 rounded-2xl bg-[#f7f7f2] p-4 text-sm leading-6">
                  <input type="checkbox" disabled={currentRecords.length > 0} className="mt-1 h-4 w-4 accent-[#315e49]" checked={volunteerDeclared} onChange={(e) => setVolunteerDeclared(e.target.checked)} />
                  <span>Ich erkläre, dass ich die Hilfe freiwillig und ehrenamtlich leiste.</span>
                </label>
                <label className="flex items-start gap-3 rounded-2xl bg-[#f7f7f2] p-4 text-sm leading-6">
                  <input type="checkbox" disabled={currentRecords.length > 0} className="mt-1 h-4 w-4 accent-[#315e49]" checked={related} onChange={(e) => setRelated(e.target.checked)} />
                  <span>Ich bin mit der unterstützten Person bis zum zweiten Grad verwandt oder verschwägert.</span>
                </label>
                <label className="flex items-start gap-3 rounded-2xl bg-[#f7f7f2] p-4 text-sm leading-6">
                  <input type="checkbox" disabled={currentRecords.length > 0} className="mt-1 h-4 w-4 accent-[#315e49]" checked={sameHousehold} onChange={(e) => setSameHousehold(e.target.checked)} />
                  <span>Ich lebe mit der unterstützten Person in einem gemeinsamen Haushalt.</span>
                </label>
                <label className="flex items-start gap-3 rounded-2xl bg-[#f7f7f2] p-4 text-sm leading-6">
                  <input type="checkbox" disabled={currentRecords.length > 0} className="mt-1 h-4 w-4 accent-[#315e49]" checked={registeredCaregiver} onChange={(e) => setRegisteredCaregiver(e.target.checked)} />
                  <span>Ich bin als Pflegeperson bei einer Pflegekasse registriert.</span>
                </label>
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <fieldset className="space-y-3">
                  <legend className="font-semibold">Qualifizierungsweg</legend>
                  <label className="flex items-center gap-3 text-sm"><input type="radio" disabled={currentRecords.length > 0} name="training" value="info" className="h-4 w-4 accent-[#315e49]" checked={trainingPath === 'info'} onChange={() => setTrainingPath('info')} /> Informationsmaterial und Wissen bestätigt</label>
                  <label className="flex items-center gap-3 text-sm"><input type="radio" disabled={currentRecords.length > 0} name="training" value="course" className="h-4 w-4 accent-[#315e49]" checked={trainingPath === 'course'} onChange={() => setTrainingPath('course')} /> Kurs besucht</label>
                  <label className="flex items-start gap-3 rounded-xl bg-[#f7f7f2] p-3 text-sm leading-5">
                    <input type="checkbox" disabled={currentRecords.length > 0} className="mt-1 h-4 w-4 accent-[#315e49]" checked={trainingConfirmed} onChange={(e) => setTrainingConfirmed(e.target.checked)} />
                    <span>Ich bestätige, dass ich den gewählten Weg abgeschlossen habe.</span>
                  </label>
                </fieldset>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="supported-count">Zahl der unterstützten Personen</Label>
                    <Input id="supported-count" type="number" min="1" max="99" value={supportedCount} onChange={(e) => setSupportedCount(e.target.value)} disabled={currentRecords.length > 0} required />
                  </div>
                  <label className="flex items-start gap-3 rounded-2xl border border-[#d9dfd7] p-4 text-sm leading-6">
                    <input type="checkbox" disabled={currentRecords.length > 0} className="mt-1 h-4 w-4 accent-[#315e49]" checked={insurerConsent} onChange={(e) => setInsurerConsent(e.target.checked)} />
                    <span>Ich erkläre, dass ich der Pflegekasse für die Prüfung der Angaben den Datenabgleich mit anderen Pflegekassen gestatte. Die Plattform übermittelt diese Angaben nicht; Sie reichen Nachweise selbst ein.</span>
                  </label>
                </div>
              </div>
              <div className="flex flex-col gap-3 border-t border-[#e7e9e2] pt-5 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-5 text-muted-foreground">Die Plattformprüfung ist getrennt von einer Bestätigung der Pflegekasse.</p>
                <Button type="submit" disabled={savingApplication || currentRecords.length > 0 || !selectedRecipient || !Number(supportedCount)}>{savingApplication ? 'Wird gespeichert …' : currentRecords.length > 0 ? 'Angaben gesperrt' : currentApplication ? 'Selbstauskunft aktualisieren' : 'Selbstauskunft speichern'}</Button>
              </div>
            </form>
          </section>

          {currentApplication && (
            <>
              <section className="mb-9 rounded-3xl border border-[#d9dfd7] bg-white p-5 sm:p-7">
                <div className="mb-5">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#6b7d70]">02 · Status</p>
                  <h2 className="mt-2 font-display text-2xl">Was ist dokumentiert?</h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-[#f7f7f2] p-4"><p className="text-sm font-bold">Selbstauskunft</p><p className="mt-2"><StatusPill tone="good">Von Ihnen gespeichert</StatusPill></p><p className="mt-2 text-xs text-muted-foreground">Stand {formatDate(currentApplication.updated_at)}</p></div>
                  <div className="rounded-2xl bg-[#f7f7f2] p-4"><p className="text-sm font-bold">Nachweise</p><p className="mt-2"><StatusPill tone={relatedDocs.some((d) => d.status === 'available') ? 'good' : 'warn'}>{relatedDocs.length} Datei{relatedDocs.length === 1 ? '' : 'en'} hochgeladen</StatusPill></p><p className="mt-2 text-xs text-muted-foreground">Sicherheitsprüfung und Plattformprüfung sind getrennt. Dateien allein bestätigen keine Anspruchsberechtigung.</p></div>
                  <div className="rounded-2xl bg-[#f7f7f2] p-4"><p className="text-sm font-bold">Plattformprüfung</p><p className="mt-2"><StatusPill tone={currentApplication.review_status === 'reviewed' ? 'good' : 'warn'}>{REVIEW_LABELS[currentApplication.review_status]}</StatusPill></p>{currentApplication.review_note && <p className="mt-2 text-sm text-muted-foreground">{currentApplication.review_note}</p>}</div>
                  <div className="rounded-2xl bg-[#f7f7f2] p-4"><p className="text-sm font-bold">Pflegekasse</p><p className="mt-2"><StatusPill tone="warn">Bestätigung ausstehend</StatusPill></p><p className="mt-2 text-xs text-muted-foreground">Eine Plattformprüfung ersetzt keine Entscheidung der Pflegekasse.</p></div>
                </div>
                <div className="mt-4 rounded-2xl border border-[#e7e9e2] p-4">
                  <div className="flex items-center gap-2"><Check className="h-4 w-4 text-[#315e49]" /><p className="font-bold">Vorläufiger Abgleich der Angaben</p></div>
                  {hasConfiguredRules && !supportsPreliminaryCheck ? (
                    <div className="mt-2">
                      <StatusPill tone="warn">Kein vollständiger automatischer Abgleich</StatusPill>
                      <p className="mt-2 text-sm leading-6 text-muted-foreground">Die Landesregeln sind hinterlegt. Dieses Formular erfasst aber nicht alle Voraussetzungen; bitte prüfen Sie die Landesvoraussetzungen und die offizielle Quelle oben. Die Plattform entscheidet nicht über Anerkennung oder Erstattung.</p>
                    </div>
                  ) : hasConfiguredRules ? (
                    <>
                      <p className="mt-2"><StatusPill tone={apparentlyFulfilled ? 'good' : 'warn'}>{apparentlyFulfilled ? 'Angaben wirken mit der hinterlegten Regel vereinbar' : 'Angaben oder Nachweise noch offen'}</StatusPill></p>
                      <ul className="mt-3 space-y-2 text-sm">
                        {apparentChecks.map(([label, complete]) => <li key={label} className="flex items-center justify-between gap-3"><span>{label}</span><span className={complete ? 'font-semibold text-[#315e49]' : 'font-semibold text-[#8a6821]'}>{complete ? 'Angabe vorhanden' : 'Noch offen'}</span></li>)}
                      </ul>
                      <p className="mt-3 text-xs leading-5 text-muted-foreground">Nur ein vorläufiger Abgleich Ihrer Angaben mit dem hinterlegten Regeltext. Keine rechtliche Bewertung, keine Plattform-Zertifizierung und keine Zusage der Pflegekasse. Die angegebene Zahl unterstützter Personen wird dokumentiert, aber nicht als rechtliche Grenze bewertet.</p>
                    </>
                  ) : <p className="mt-2 text-sm leading-6 text-muted-foreground">Kein Abgleich möglich: Für {stateName(currentApplication.state_code)} sind die Regeln nicht hinterlegt. Es wird nicht das NRW-Regelwerk angewendet.</p>}
                </div>
              </section>

              <section className="mb-9 rounded-3xl border border-[#d9dfd7] bg-white p-5 sm:p-7">
                <div className="mb-6">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#6b7d70]">03 · Geleistete Hilfe</p>
                  <h2 className="mt-2 font-display text-2xl">Tatsächliche Hilfe festhalten</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">Nur abgeschlossene Unterstützung dokumentieren. Dies ist kein Termin, keine Buchung und keine Anbieterrechnung.</p>
                </div>
                <form onSubmit={saveRecord} className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2"><Label htmlFor="activity-date">Datum der Hilfe</Label><Input id="activity-date" type="date" max={dateToday()} value={activityDate} onChange={(e) => setActivityDate(e.target.value)} required /></div>
                  <div className="space-y-2"><Label htmlFor="activity-kind">Art der Hilfe</Label><select id="activity-kind" className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" value={activityType} onChange={(e) => setActivityType(e.target.value as AssistanceRecord['activity_type'])}>{Object.entries(ACTIVITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
                  <div className="space-y-2"><Label htmlFor="activity-duration">Dauer in Minuten</Label><Input id="activity-duration" type="number" min="1" max="1440" value={duration} onChange={(e) => setDuration(e.target.value)} required /></div>
                  <div className="space-y-2"><Label htmlFor="activity-expense">Tatsächliche Auslagen in Euro</Label><Input id="activity-expense" type="number" min="0" step="0.01" inputMode="decimal" value={expense} onChange={(e) => setExpense(e.target.value)} placeholder="0,00" /></div>
                  <div className="space-y-2 sm:col-span-2"><Label htmlFor="expense-note">Notiz zu Auslagen (optional)</Label><Textarea id="expense-note" maxLength={300} value={expenseNote} onChange={(e) => setExpenseNote(e.target.value)} placeholder="Zum Beispiel: Busfahrkarte für den gemeinsamen Einkauf" /><p className="text-xs text-muted-foreground">Keine medizinischen oder vertraulichen Angaben eintragen.</p></div>
                    <div className="flex flex-col gap-2 rounded-2xl bg-[#f7f7f2] p-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-bold">Erfasste Auslagen im {new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(new Date(`${selectedMonth}-01T12:00:00`))}</p><p className="text-xs text-muted-foreground">Nur in dieser Selbstauskunft dokumentierte Summe. Keine Aussage zur Erstattung oder zu einem verbleibenden Betrag.</p></div><p className="font-display text-2xl text-[#315e49]">{euro(monthlyExpenses)}</p></div>
                  <Button type="submit" className="sm:col-span-2 sm:justify-self-end" disabled={savingRecord}>{savingRecord ? 'Wird gespeichert …' : 'Hilfe dokumentieren'}</Button>
                </form>
                <p className="mt-4 rounded-xl border border-[#e7d3a8] bg-[#fbf5e8] p-3 text-xs leading-5 text-[#745c2b]">Unverbrauchte Beträge, verfügbare Budgets und eine mögliche Erstattung kennt die Plattform nicht. Auslagen können von der Pflegekasse abgelehnt werden.</p>
              </section>

              <section className="mb-9 rounded-3xl border border-[#d9dfd7] bg-white p-5 sm:p-7">
                <div className="mb-5">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#6b7d70]">04 · Belege</p>
                  <h2 className="mt-2 font-display text-2xl">Nachweise privat ablegen</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">Optional: Kursnachweis oder Beleg für Auslagen. Dateien sind privat gespeichert; Downloadlinks sind zeitlich begrenzt.</p>
                </div>
                <form onSubmit={uploadDocument} className="grid gap-4 rounded-2xl bg-[#f7f7f2] p-4 sm:grid-cols-2">
                  <div className="space-y-2"><Label htmlFor="document-type">Dokumentart</Label><select id="document-type" className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" value={documentType} onChange={(e) => setDocumentType(e.target.value as typeof documentType)}><option value="training">Qualifizierungsnachweis</option><option value="expense">Auslagenbeleg</option><option value="other">Sonstiger Nachweis</option></select></div>
                  <div className="space-y-2"><Label htmlFor="document-target">Zuordnen zu</Label><select id="document-target" className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" value={documentTarget} onChange={(e) => { const target = e.target.value as typeof documentTarget; setDocumentTarget(target); if (target === 'record' && currentRecords[0]) setSelectedDocumentRecordId(currentRecords[0].id); }}><option value="application">Selbstauskunft</option><option value="record" disabled={currentRecords.length === 0}>Hilfeleistung</option></select></div>
                  {documentTarget === 'record' && currentRecords.length > 0 && <div className="space-y-2"><Label htmlFor="document-record">Hilfeleistung</Label><select id="document-record" className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" value={currentRecords.some((record) => record.id === selectedDocumentRecordId) ? selectedDocumentRecordId : currentRecords[0].id} onChange={(e) => setSelectedDocumentRecordId(e.target.value)}>{currentRecords.map((record) => <option key={record.id} value={record.id}>{formatDate(record.activity_date)} · {ACTIVITY_LABELS[record.activity_type]}</option>)}</select></div>}
                  <div className="space-y-2 sm:col-span-2"><Label htmlFor="evidence-file">Datei · PDF, JPG oder PNG · bis 10 MB</Label><Input ref={fileRef} id="evidence-file" type="file" accept="application/pdf,image/jpeg,image/png" required /></div>
                  <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="flex items-center gap-2 text-xs text-muted-foreground"><LockKeyhole className="h-4 w-4 shrink-0" /> Privat gespeichert. Kein öffentlicher Dateilink.</p>
                    <Button type="submit" disabled={uploading}>{uploading ? 'Wird hochgeladen …' : <><Upload className="mr-2 h-4 w-4" /> Datei privat hochladen</>}</Button>
                  </div>
                </form>
                {relatedDocs.length > 0 && <ul className="mt-4 divide-y rounded-2xl border border-[#e7e9e2]">
                  {relatedDocs.map((d) => (
                    <li key={d.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <FileText className="mt-1 h-4 w-4 shrink-0 text-[#58715f]" />
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold">{d.title}</p>
                          <p className="text-xs text-muted-foreground">{d.document_type === 'training' ? 'Qualifizierungsnachweis' : d.document_type === 'expense' ? 'Auslagenbeleg' : 'Sonstiger Nachweis'} · {byteLabel(d.size_bytes)} · {formatDate(d.created_at)}</p>
                          <p className="mt-1 text-xs font-semibold">
                            {d.status === 'available' ? 'Sicherheitsprüfung abgeschlossen' : d.status === 'rejected' ? 'Datei abgelehnt' : 'Sicherheitsprüfung ausstehend'}
                          </p>
                        </div>
                      </div>
                      {d.status === 'available' ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => openDocument(d)}><ArrowDownToLine className="mr-2 h-4 w-4" />Privat öffnen</Button>
                      ) : d.status === 'quarantined' ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => recheckDocument(d)}>Prüfung erneut versuchen</Button>
                      ) : <span className="text-sm text-red-700">Nicht verfügbar</span>}
                    </li>
                  ))}
                </ul>}
              </section>

              <section className="rounded-3xl border border-[#d9dfd7] bg-white p-5 sm:p-7">
                <div className="mb-5">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#6b7d70]">05 · Verlauf</p>
                  <h2 className="mt-2 font-display text-2xl">Dokumentierte Hilfe</h2>
                </div>
                {currentRecords.length === 0 ? (
                  <EmptyState icon={ClipboardList} title="Noch keine Hilfe dokumentiert" text="Nach einer tatsächlich geleisteten Unterstützung können Sie Datum, Dauer und mögliche Auslagen hier festhalten." />
                ) : <div className="space-y-3">
                  {currentRecords.map((record) => {
                    const docsForRecord = currentDocuments.filter((d) => d.record_id === record.id);
                    const exportableDocs = docsForRecord.filter((d) => d.status === 'available');
                    const insurerUpdate = insurerUpdates[record.id] ?? {
                      status: record.insurer_confirmation_status,
                      note: record.insurer_note ?? '',
                    };
                    return <article key={record.id} className="rounded-2xl border border-[#e1e5df] p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div><p className="font-semibold">{ACTIVITY_LABELS[record.activity_type]}</p><p className="mt-1 text-sm text-muted-foreground">{formatDate(record.activity_date)} · {record.duration_minutes} Minuten</p></div>
                        <div className="flex flex-wrap items-center gap-2"><StatusPill tone={record.insurer_confirmation_status === 'confirmed' ? 'good' : 'warn'}>{INSURER_LABELS[record.insurer_confirmation_status]}</StatusPill><span className="font-semibold">{euro(record.expense_amount)} Auslagen</span></div>
                      </div>
                      {record.expense_note && <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{record.expense_note}</p>}
                      {record.insurer_note && <p className="mt-2 text-sm text-muted-foreground">Von Ihnen vermerkte Rückmeldung: {record.insurer_note}</p>}
                      <p className="mt-3 text-xs leading-5 text-[#745c2b]">Erfasste Auslagen sind keine Zusage zur Erstattung.</p>
                      {docsForRecord.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{docsForRecord.map((d) => <Button type="button" key={d.id} variant="ghost" size="sm" disabled={d.status !== 'available'} onClick={() => openDocument(d)}><FileText className="mr-2 h-4 w-4" />{d.title}{d.status === 'quarantined' ? ' · wird geprüft' : d.status === 'rejected' ? ' · abgelehnt' : ''}</Button>)}</div>}
                      <div className="mt-4 grid gap-3 rounded-xl bg-[#f7f7f2] p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                        <div className="space-y-2">
                          <Label htmlFor={`insurer-status-${record.id}`}>Rückmeldung der Pflegekasse</Label>
                          <select
                            id={`insurer-status-${record.id}`}
                            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                            value={insurerUpdate.status}
                            onChange={(event) => setInsurerUpdates((current) => ({
                              ...current,
                              [record.id]: {
                                status: event.target.value as AssistanceRecord['insurer_confirmation_status'],
                                note: current[record.id]?.note ?? record.insurer_note ?? '',
                              },
                            }))}
                          >
                            <option value="pending">Noch keine Rückmeldung</option>
                            <option value="confirmed">Laut eigener Angabe bestätigt</option>
                            <option value="declined">Laut eigener Angabe abgelehnt</option>
                          </select>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor={`insurer-note-${record.id}`}>Hinweis (optional)</Label>
                          <Input
                            id={`insurer-note-${record.id}`}
                            maxLength={500}
                            value={insurerUpdate.note}
                            onChange={(event) => setInsurerUpdates((current) => ({
                              ...current,
                              [record.id]: {
                                status: current[record.id]?.status ?? record.insurer_confirmation_status,
                                note: event.target.value,
                              },
                            }))}
                          />
                        </div>
                        <Button type="button" variant="outline" size="sm" disabled={savingInsurerStatus === record.id} onClick={() => saveInsurerStatus(record)}>
                          {savingInsurerStatus === record.id ? 'Wird gespeichert …' : 'Mitteilung speichern'}
                        </Button>
                        <p className="text-xs leading-5 text-muted-foreground sm:col-span-3">Diese Rückmeldung stammt von Ihnen und wurde nicht durch die Plattform bei der Pflegekasse geprüft.</p>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-[#edf0e9] pt-3">
                        <Button type="button" variant="outline" size="sm" disabled={docsForRecord.length !== exportableDocs.length} onClick={() => downloadReceipt(record)}><ArrowDownToLine className="mr-2 h-4 w-4" />Belegpaket herunterladen</Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => printReceipt(record)}><Printer className="mr-2 h-4 w-4" />Drucken</Button>
                      </div>
                      <details className="mt-4 rounded-xl border border-[#d9dfd7] bg-[#f7f7f2] p-4">
                        <summary className="cursor-pointer font-semibold">Für eine Pflegekasse vorbereiten (optional)</summary>
                        <div className="mt-3 space-y-3">
                          <p className="text-xs leading-5 text-muted-foreground">Derzeit ist nur die TK-Vorbereitung mit offiziellen TK-Quellen abgeglichen. Für andere Pflegekassen bleibt das generische Belegpaket verfügbar.</p>
                          <div className="space-y-2">
                            <Label htmlFor={`tailored-insurer-${record.id}`}>Versicherer</Label>
                            <select
                              id={`tailored-insurer-${record.id}`}
                              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                              value={tailoredInsurerByRecord[record.id] ?? ''}
                              onChange={(event) => setTailoredInsurerByRecord((current) => ({
                                ...current,
                                [record.id]: event.target.value as TailoredReceiptInsurer | '',
                              }))}
                            >
                              <option value="">Kein Versicherer · generisches Paket verwenden</option>
                              <option value="tk">Techniker Krankenkasse (TK)</option>
                            </select>
                          </div>
                          {tailoredInsurerByRecord[record.id] === 'tk' && (
                            <div className="space-y-3 text-sm leading-6">
                              <p>Die TK nennt Datum, Stunden, Aufwandsentschädigung pro Stunde, gezahlten Betrag und beide Unterschriften als Quittungsangaben. Die Plattform hat nur Datum und Dauer; Aufwandsentschädigung, gezahlter Betrag und Unterschriften werden nicht gespeichert. Erfasste Auslagen sind kein Ersatz für die Zahlung an die Nachbarschaftshilfe.</p>
                              <p className="text-xs text-muted-foreground">Das ZIP ergänzt eine Vorbereitungsliste und Quellenlinks, aber kein offizielles oder von der TK freigegebenes Formular. Für die Abrechnung nutzen Sie den offiziellen TK-Vordruck.</p>
                              <div className="flex flex-wrap gap-x-4 gap-y-1">
                                <a className="font-semibold text-[#315e49] underline underline-offset-4" href={TK_RECEIPT_GUIDE_URL} target="_blank" rel="noreferrer">TK-Quittungshinweise</a>
                                <a className="font-semibold text-[#315e49] underline underline-offset-4" href={TK_RECEIPT_FORM_URL} target="_blank" rel="noreferrer">Offizieller TK-Vordruck</a>
                              </div>
                              <Button type="button" variant="outline" size="sm" disabled={docsForRecord.length !== exportableDocs.length} onClick={() => downloadReceipt(record, 'tk')}>
                                <ArrowDownToLine className="mr-2 h-4 w-4" />TK-Vorbereitung herunterladen
                              </Button>
                            </div>
                          )}
                        </div>
                      </details>
                    </article>;
                  })}
                </div>}
                <p className="mt-5 text-xs leading-5 text-muted-foreground">Die Dokumentation ist nur für Ihre private Übersicht. Sie wird nicht als kommerzielle Rechnung oder Anbieterbeleg geführt.</p>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
