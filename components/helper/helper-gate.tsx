'use client';

import { useState } from 'react';
import { KeyRound, Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/components/auth-provider';
import { supabase } from '@/lib/supabase';

export function HelperGate({ children }: { children: React.ReactNode }) {
  const { memberships } = useAuth();
  if (!memberships.some((m) => m.role === 'helper')) {
    return (
      <div className="mx-auto max-w-xl">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"><KeyRound className="h-7 w-7" /></span>
        <h1 className="mt-5 font-display text-3xl sm:text-4xl">Team beitreten</h1>
        <p className="mt-2 text-lg text-muted-foreground">
          Ihr Dienst gibt Ihnen einen Team-Code. Geben Sie ihn hier ein, dann sehen Sie Ihre Einsätze.
        </p>
        <JoinTeamForm className="mt-8" />
      </div>
    );
  }
  return <>{children}</>;
}

export function JoinTeamForm({ className }: { className?: string }) {
  const { refresh } = useAuth();
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const { data, error } = await supabase.rpc('join_organization', { p_code: code.trim() });
    if (error || !data) {
      console.error('join organization failed', error);
      toast.error('Dieser Code passt zu keinem Team. Bitte prüfen Sie die Eingabe.');
      setSaving(false);
      return;
    }
    await refresh();
    setCode('');
    setSaving(false);
    toast.success('Willkommen im Team!');
  };

  return (
    <form onSubmit={submit} className={`rounded-3xl border bg-white p-6 ${className ?? ''}`}>
      <Label htmlFor="join-code" className="text-base font-bold">Team-Code</Label>
      <Input
        id="join-code"
        required
        minLength={4}
        maxLength={20}
        autoComplete="off"
        autoCapitalize="characters"
        placeholder="z. B. 4F7A2C9B"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        className="mt-2 h-16 text-center font-mono text-2xl tracking-[0.3em]"
      />
      <Button type="submit" size="lg" disabled={saving} className="mt-5 w-full">
        {saving && <Loader2 className="h-5 w-5 animate-spin" />} Beitreten
      </Button>
    </form>
  );
}
