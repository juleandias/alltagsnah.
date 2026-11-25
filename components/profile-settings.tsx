'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Loader as Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AvatarSettings } from '@/components/account/avatar-settings';
import { SecuritySettings } from '@/components/account/security-settings';
import { useAuth } from '@/components/auth-provider';
import { PrivacySettings } from '@/components/privacy-settings';
import { supabase } from '@/lib/supabase';

export function ProfileSettings() {
  const { session, profile, refresh, signOut } = useAuth();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!session) return;
    supabase.rpc('my_admin_status').then(({ data, error }) => {
      if (error) console.error('admin status failed', error);
      setIsAdmin(!!data && typeof data === 'object' && (data as { is_admin?: boolean }).is_admin === true);
    });
  }, [session]);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    setPhone(profile?.phone ?? '');
  }, [profile]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || fullName.trim().length < 2) return;
    setSaving(true);
    const { error } = await supabase.from('profiles').update({ full_name: fullName.trim(), phone: phone.trim() }).eq('id', profile.id);
    setSaving(false);
    if (error) {
      console.error('profile update failed', error);
      toast.error('Ihre Angaben konnten nicht gespeichert werden.');
      return;
    }
    await refresh();
    toast.success('Gespeichert.');
  };

  return (
    <div className="max-w-xl space-y-6">
      <form onSubmit={save} className="space-y-5 rounded-3xl border bg-white p-6">
        <h2 className="text-xl font-bold">Persönliche Angaben</h2>
        <AvatarSettings />
        <div className="space-y-2">
          <Label htmlFor="full_name" className="text-base font-bold">Name</Label>
          <Input id="full_name" required minLength={2} maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone" className="text-base font-bold">Telefon</Label>
          <Input id="phone" type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label className="text-base font-bold">E-Mail</Label>
          <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">{session?.user.email}</p>
        </div>
        <Button type="submit" size="lg" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Speichern
        </Button>
      </form>
      <SecuritySettings mfaRequired={isAdmin} />
      <PrivacySettings />
      {isAdmin && (
        <Link href="/admin" className="group flex items-center gap-3 rounded-3xl border bg-secondary p-5 font-bold transition-shadow hover:shadow-md">
          <ShieldCheck className="h-6 w-6 text-primary" /> <span className="flex-1">Plattform-Verwaltung öffnen</span>
          <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
        </Link>
      )}
      <Button variant="outline" size="lg" onClick={signOut}>
        <LogOut className="h-5 w-5" /> Abmelden
      </Button>
    </div>
  );
}
