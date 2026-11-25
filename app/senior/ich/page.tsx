'use client';

import { useEffect, useState } from 'react';
import { Check, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { AvatarSettings } from '@/components/account/avatar-settings';
import { SecuritySettings } from '@/components/account/security-settings';
import { PrivacySettings } from '@/components/privacy-settings';
import { useSenior } from '@/components/senior/senior-context';
import { SeniorButton, SeniorCard, SeniorField, SeniorPageTitle, seniorInput } from '@/components/senior/senior-ui';
import { supabase } from '@/lib/supabase';

export default function SeniorProfilePage() {
  const { self, reload } = useSenior();
  const [editing, setEditing] = useState(false);
  const [street, setStreet] = useState(self.street);
  const [postal, setPostal] = useState(self.postal_code);
  const [city, setCity] = useState(self.city);
  const [phone, setPhone] = useState(self.phone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (editing) return;
    setStreet(self.street);
    setPostal(self.postal_code);
    setCity(self.city);
    setPhone(self.phone);
  }, [self, editing]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{5}$/.test(postal.trim()) || city.trim().length < 2) {
      setError('Bitte prüfen Sie Postleitzahl und Ort.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: err } = await supabase
      .from('care_recipients')
      .update({ street: street.trim().slice(0, 160), postal_code: postal.trim(), city: city.trim().slice(0, 80), phone: phone.trim().slice(0, 40) })
      .eq('id', self.id);
    setBusy(false);
    if (err) {
      console.error('senior profile save failed', err);
      setError('Das Speichern hat leider nicht geklappt.');
      return;
    }
    toast.success('Ihre Angaben sind gespeichert.');
    setEditing(false);
    await reload();
  };

  return (
    <div className="space-y-8">
      <SeniorPageTitle title="Meine Angaben" text="Diese Angaben sieht nur ein Helferdienst, der Ihnen hilft, und Angehörige, die Sie eingeladen haben." />
      <SeniorCard>
        {editing ? (
          <form onSubmit={save} className="space-y-6">
            <SeniorField id="p-street" label="Straße und Hausnummer">
              <input id="p-street" className={seniorInput} maxLength={160} value={street} onChange={(e) => setStreet(e.target.value)} />
            </SeniorField>
            <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
              <SeniorField id="p-postal" label="Postleitzahl">
                <input id="p-postal" className={seniorInput} inputMode="numeric" maxLength={5} value={postal} onChange={(e) => setPostal(e.target.value.replace(/\D/g, ''))} />
              </SeniorField>
              <SeniorField id="p-city" label="Ort">
                <input id="p-city" className={seniorInput} maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} />
              </SeniorField>
            </div>
            <SeniorField id="p-phone" label="Telefonnummer">
              <input id="p-phone" type="tel" className={seniorInput} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </SeniorField>
            {error && <p role="alert" className="rounded-2xl border-[3px] border-red-700 bg-red-50 p-4 text-xl font-bold text-red-900">{error}</p>}
            <div className="flex flex-col-reverse gap-4 sm:flex-row">
              <SeniorButton type="button" variant="outline" onClick={() => setEditing(false)}>Abbrechen</SeniorButton>
              <SeniorButton type="submit" busy={busy} icon={Check} className="flex-1">Speichern</SeniorButton>
            </div>
          </form>
        ) : (
          <dl className="space-y-5 text-xl">
            <div><dt className="font-bold">Name</dt><dd>{self.full_name}</dd></div>
            <div><dt className="font-bold">Adresse</dt><dd>{self.street || '–'}<br />{self.postal_code} {self.city}</dd></div>
            <div><dt className="font-bold">Telefon</dt><dd>{self.phone || '–'}</dd></div>
            <SeniorButton variant="outline" icon={Pencil} className="w-full sm:w-auto" onClick={() => setEditing(true)}>Angaben ändern</SeniorButton>
          </dl>
        )}
      </SeniorCard>
      <div>
        <h2 className="mb-4 font-display text-3xl">Mein Foto</h2>
        <SeniorCard>
          <AvatarSettings />
        </SeniorCard>
      </div>
      <SecuritySettings simple />
      <div>
        <h2 className="mb-4 font-display text-3xl">Datenschutz</h2>
        <PrivacySettings />
      </div>
    </div>
  );
}
