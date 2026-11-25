'use client';

import { useState } from 'react';
import { HandHeart } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth-provider';
import { SeniorButton, SeniorCard, SeniorField, SeniorPageTitle, seniorInput } from '@/components/senior/senior-ui';
import { supabase } from '@/lib/supabase';

export function SeniorSetup({ onDone }: { onDone: () => Promise<void> }) {
  const { profile } = useAuth();
  const [name, setName] = useState(profile?.full_name ?? '');
  const [street, setStreet] = useState('');
  const [postal, setPostal] = useState('');
  const [city, setCity] = useState('Rheine');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{5}$/.test(postal.trim())) {
      setError('Bitte geben Sie eine Postleitzahl mit 5 Ziffern ein.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('senior_setup_self', {
      p_full_name: name.trim(),
      p_street: street.trim(),
      p_postal_code: postal.trim(),
      p_city: city.trim(),
      p_phone: phone.trim(),
    });
    if (err) {
      console.error('senior setup failed', err);
      setBusy(false);
      setError('Das hat leider nicht geklappt. Bitte prüfen Sie Ihre Angaben.');
      return;
    }
    toast.success('Vielen Dank! Ihre Angaben sind gespeichert.');
    await onDone();
  };

  return (
    <div>
      <SeniorPageTitle title="Willkommen bei Alltagsnah" text="Damit Helfer zu Ihnen finden, brauchen wir einmalig Ihre Adresse. Das dauert nur eine Minute." />
      <SeniorCard>
        <form onSubmit={submit} className="space-y-6">
          <SeniorField id="s-name" label="Ihr Name">
            <input id="s-name" className={seniorInput} required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </SeniorField>
          <SeniorField id="s-street" label="Straße und Hausnummer">
            <input id="s-street" className={seniorInput} maxLength={160} value={street} onChange={(e) => setStreet(e.target.value)} autoComplete="street-address" />
          </SeniorField>
          <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
            <SeniorField id="s-postal" label="Postleitzahl">
              <input id="s-postal" className={seniorInput} required inputMode="numeric" maxLength={5} value={postal} onChange={(e) => setPostal(e.target.value.replace(/\D/g, ''))} autoComplete="postal-code" />
            </SeniorField>
            <SeniorField id="s-city" label="Ort">
              <input id="s-city" className={seniorInput} required minLength={2} maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} autoComplete="address-level2" />
            </SeniorField>
          </div>
          <SeniorField id="s-phone" label="Telefonnummer" hint="Damit der Helferdienst Sie anrufen kann.">
            <input id="s-phone" type="tel" className={seniorInput} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
          </SeniorField>
          {error && <p role="alert" className="rounded-2xl border-[3px] border-red-700 bg-red-50 p-4 text-xl font-bold text-red-900">{error}</p>}
          <SeniorButton type="submit" busy={busy} icon={HandHeart} className="w-full">Speichern und weiter</SeniorButton>
        </form>
      </SeniorCard>
    </div>
  );
}
