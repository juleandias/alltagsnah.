'use client';

import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function RecoveryCodesPanel({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const download = () => {
    const blob = new Blob([`Alltagsnah – Wiederherstellungscodes\nJeder Code funktioniert nur einmal.\n\n${text}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'alltagsnah-wiederherstellungscodes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5">
      <p className="font-bold text-amber-950">Ihre Wiederherstellungscodes – nur jetzt sichtbar</p>
      <p className="text-sm leading-relaxed text-amber-950">
        Bewahren Sie diese Codes sicher auf, zum Beispiel ausgedruckt. Wenn Sie keinen Zugriff auf Ihre Authenticator-App haben,
        melden Sie sich mit einem dieser Codes an. Jeder Code funktioniert nur einmal.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-xl bg-white p-4 font-mono text-sm sm:text-base" aria-label="Wiederherstellungscodes">
        {codes.map((c) => <li key={c} className="tracking-wider">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" onClick={copy}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Kopiert' : 'Kopieren'}
        </Button>
        <Button type="button" variant="outline" onClick={download}><Download className="h-4 w-4" /> Als Datei speichern</Button>
        <Button type="button" onClick={onDone}>Ich habe die Codes gesichert</Button>
      </div>
    </div>
  );
}
