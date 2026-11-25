'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Download, Loader as Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/components/auth-provider';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

const POLICY_VERSION = '2025-01';
const CONFIRM_WORD = 'LÖSCHEN';

const CONSENTS = [
  { type: 'ai_processing', label: 'KI-gestützte Auswertung', text: 'Anfragen dürfen automatisch zusammengefasst und vorsortiert werden. Entscheidungen trifft immer ein Mensch.' },
  { type: 'voice_recording', label: 'Telefonate auswerten', text: 'Gespräche mit unserem Telefonservice dürfen zur Erstellung von Anfragen ausgewertet werden.' },
  { type: 'proactive_contact', label: 'Erinnerungen und Rückfragen', text: 'Wir dürfen Sie aktiv an Termine erinnern oder bei offenen Anfragen nachfragen.' },
  { type: 'marketing', label: 'Neuigkeiten', text: 'Gelegentliche Informationen zu neuen Angeboten von Alltagsnah.' },
] as const;

type ConsentState = Record<string, { granted: boolean; at: string }>;

export function PrivacySettings() {
  const router = useRouter();
  const { session, signOut } = useAuth();
  const [consents, setConsents] = useState<ConsentState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const uid = session?.user.id;

  const load = useCallback(async () => {
    if (!uid) return;
    const { data, error } = await supabase
      .from('consents')
      .select('consent_type, granted, created_at')
      .eq('user_id', uid)
      .is('recipient_id', null)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('consents load failed', error);
      setConsents({});
      return;
    }
    const state: ConsentState = {};
    for (const c of data ?? []) if (!state[c.consent_type]) state[c.consent_type] = { granted: c.granted, at: c.created_at };
    setConsents(state);
  }, [uid]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (type: string, granted: boolean) => {
    setBusy(type);
    const { error } = await supabase.rpc('record_consent', { p_type: type, p_granted: granted, p_version: POLICY_VERSION, p_recipient: null, p_source: 'web' });
    setBusy(null);
    if (error) {
      console.error('consent failed', error);
      toast.error('Ihre Auswahl konnte nicht gespeichert werden.');
      return;
    }
    toast.success(granted ? 'Einwilligung erteilt.' : 'Einwilligung widerrufen.');
    load();
  };

  const exportData = async () => {
    setExporting(true);
    const { data, error } = await supabase.rpc('export_my_data');
    setExporting(false);
    if (error || !data) {
      console.error('export failed', error);
      toast.error('Die Datenauskunft konnte nicht erstellt werden.');
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `alltagsnah-datenauskunft-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('Ihre Datenauskunft wurde heruntergeladen.');
  };

  const deleteAccount = async () => {
    setDeleting(true);
    const { error } = await supabase.rpc('delete_my_account');
    if (error) {
      setDeleting(false);
      console.error('delete account failed', error);
      toast.error(
        error.message?.includes('Organization owner')
          ? 'Sie sind Inhaber/in eines Anbieterprofils. Bitte wenden Sie sich an uns, damit das Profil übergeben oder geschlossen werden kann.'
          : 'Ihr Konto konnte nicht gelöscht werden. Bitte versuchen Sie es erneut.'
      );
      return;
    }
    await signOut();
    toast.success('Ihr Konto wurde gelöscht.');
    router.replace('/');
  };

  return (
    <section className="space-y-5 rounded-3xl border bg-white p-6">
      <div className="flex items-center gap-3">
        <ShieldCheck className="h-6 w-6 text-primary" />
        <h2 className="text-xl font-bold">Datenschutz</h2>
      </div>

      <div className="divide-y rounded-2xl border">
        {CONSENTS.map((c) => {
          const current = consents?.[c.type];
          return (
            <div key={c.type} className="flex items-start gap-4 p-4">
              <div className="min-w-0 flex-1">
                <Label htmlFor={`consent-${c.type}`} className="text-base font-bold">{c.label}</Label>
                <p className="text-sm text-muted-foreground">{c.text}</p>
                {current && <p className="mt-1 text-xs text-muted-foreground">{current.granted ? 'Erteilt' : 'Widerrufen'} am {formatDateTime(current.at)}</p>}
              </div>
              {busy === c.type ? (
                <Loader2 className="mt-1 h-5 w-5 animate-spin text-primary" />
              ) : (
                <Switch id={`consent-${c.type}`} checked={!!current?.granted} disabled={consents === null || !!busy} onCheckedChange={(v) => toggle(c.type, v)} />
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button variant="outline" size="lg" onClick={exportData} disabled={exporting}>
          {exporting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />} Meine Daten herunterladen
        </Button>
        <Button variant="ghost" size="lg" className="text-destructive hover:bg-red-50 hover:text-destructive" onClick={() => setDeleteOpen(true)}>
          <Trash2 className="h-5 w-5" /> Konto löschen
        </Button>
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={(v) => { setDeleteOpen(v); setConfirmText(''); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konto endgültig löschen?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>Ihr Zugang und Ihre persönlichen Angaben werden gelöscht, offene Anfragen zurückgezogen.</p>
                <p>Angehörige, für die bereits Aufträge bestehen, bleiben für den Anbieter erhalten, damit Leistungsnachweise und Abrechnung korrekt bleiben. Andere Angehörigenprofile werden gelöscht oder an weitere Verwaltende übergeben.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="confirm-delete">Bitte geben Sie zur Bestätigung <span className="font-bold">{CONFIRM_WORD}</span> ein</Label>
            <Input id="confirm-delete" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <Button variant="destructive" onClick={deleteAccount} disabled={deleting || confirmText.trim().toUpperCase() !== CONFIRM_WORD}>
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />} Endgültig löschen
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
