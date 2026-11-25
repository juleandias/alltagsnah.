'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, Mail, Phone, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_HREF, useSenior } from '@/components/senior/senior-context';
import { SeniorButton, SeniorCard, SeniorError, SeniorLinkButton, SeniorLoading, SeniorPageTitle } from '@/components/senior/senior-ui';
import { supabase } from '@/lib/supabase';

type Contact = { full_name: string; phone: string; permission: 'manage' | 'view' };

export default function SeniorContactPage() {
  const { self } = useSenior();
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<'manage' | 'view' | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.rpc('senior_contacts');
    if (error || !Array.isArray(data)) {
      console.error('senior contacts failed', error);
      setFailed(true);
      return;
    }
    setContacts(data as Contact[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const invite = async (permission: 'manage' | 'view') => {
    setBusy(permission);
    const { data, error } = await supabase.rpc('create_recipient_invite', { p_recipient: self.id, p_permission: permission });
    setBusy(null);
    if (error || typeof data !== 'string') {
      console.error('senior invite failed', error);
      toast.error('Der Code konnte nicht erstellt werden.');
      return;
    }
    setCode(data);
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code kopiert.');
    } catch {
      toast.error('Kopieren ging nicht. Bitte schreiben Sie den Code ab.');
    }
  };

  return (
    <div className="space-y-10">
      <SeniorPageTitle title="Kontakt" text="Rufen Sie Ihre Familie oder unser Team an." />

      <section>
        <h2 className="mb-4 flex items-center gap-3 font-display text-3xl"><Users className="h-8 w-8 text-primary" /> Meine Familie</h2>
        {failed ? (
          <SeniorError text="Die Kontakte konnten nicht geladen werden." onRetry={load} />
        ) : contacts === null ? (
          <SeniorLoading />
        ) : contacts.length === 0 ? (
          <SeniorCard><p className="text-xl">Noch niemand aus Ihrer Familie ist verbunden. Unten können Sie jemanden einladen.</p></SeniorCard>
        ) : (
          <ul className="space-y-4">
            {contacts.map((c, i) => {
              const tel = c.phone.replace(/[^\d+]/g, '');
              return (
                <li key={`${c.full_name}-${i}`}>
                  <SeniorCard className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="flex-1">
                      <p className="text-2xl font-bold">{c.full_name || 'Angehörige/r'}</p>
                      <p className="text-lg text-foreground/75">{c.permission === 'manage' ? 'Darf für Sie Hilfe organisieren' : 'Darf Ihre Termine sehen'}</p>
                    </div>
                    {tel ? (
                      <SeniorLinkButton href={`tel:${tel}`} icon={Phone}>Anrufen</SeniorLinkButton>
                    ) : (
                      <p className="text-lg text-foreground/70">Keine Telefonnummer hinterlegt</p>
                    )}
                  </SeniorCard>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-4 flex items-center gap-3 font-display text-3xl"><UserPlus className="h-8 w-8 text-primary" /> Familie einladen</h2>
        <SeniorCard className="space-y-5">
          <p className="text-xl">Erstellen Sie einen Code und geben Sie ihn Ihrer Tochter, Ihrem Sohn oder einer anderen Vertrauensperson. Der Code gilt nur einmal.</p>
          {code ? (
            <div className="rounded-2xl border-[3px] border-primary bg-secondary p-5 text-center">
              <p className="text-lg font-bold">Ihr Einladungscode</p>
              <p className="my-3 select-all font-mono text-4xl font-bold tracking-widest">{code}</p>
              <SeniorButton variant="outline" icon={Copy} onClick={copy}>Kopieren</SeniorButton>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <SeniorButton busy={busy === 'manage'} disabled={!!busy} onClick={() => invite('manage')}>Darf Hilfe organisieren</SeniorButton>
              <SeniorButton variant="outline" busy={busy === 'view'} disabled={!!busy} onClick={() => invite('view')}>Darf nur Termine sehen</SeniorButton>
            </div>
          )}
        </SeniorCard>
      </section>

      <section>
        <h2 className="mb-4 font-display text-3xl">Unser Team in Rheine</h2>
        <SeniorCard className="space-y-4">
          <p className="text-xl">Wir helfen gerne weiter – auch wenn Sie nicht wissen, welche Hilfe die richtige ist.</p>
          <SeniorLinkButton href={SUPPORT_PHONE_HREF} icon={Phone} className="w-full">{SUPPORT_PHONE} anrufen</SeniorLinkButton>
          <SeniorLinkButton href={`mailto:${SUPPORT_EMAIL}`} variant="outline" icon={Mail} className="w-full">E-Mail schreiben</SeniorLinkButton>
        </SeniorCard>
      </section>
    </div>
  );
}
