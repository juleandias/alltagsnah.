'use client';

import { useState } from 'react';
import { CircleHelp as HelpCircle, Loader as Loader2, Sparkles } from 'lucide-react';
import { DemoNotice } from '@/components/maturity-badge';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

export type Interpretation = {
  intent: 'request' | 'reminder' | 'unknown';
  category_slug: string | null;
  title: string;
  preferred_date: string | null;
  time_of_day: { label: string; from: string; to: string } | null;
  frequency: 'once' | 'daily' | 'weekly' | 'biweekly' | 'monthly';
  clarifying_questions: string[];
  next_action: { type: 'create_request' | 'create_reminder' | 'clarify'; label: string };
  summary: string;
};

function isInterpretation(v: unknown): v is Interpretation {
  const o = v as Interpretation | null;
  return !!o && typeof o.summary === 'string' && Array.isArray(o.clarifying_questions) && !!o.next_action && typeof o.intent === 'string';
}

export function AssistantBox({
  large = false,
  placeholder = 'z. B. „Ich brauche nächsten Dienstag Hilfe beim Einkaufen, am liebsten vormittags.“',
  renderActions,
}: {
  large?: boolean;
  placeholder?: string;
  renderActions: (result: Interpretation, text: string) => React.ReactNode;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Interpretation | null>(null);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (value.length < 3) return;
    setBusy(true);
    setError('');
    setResult(null);
    const { data, error: err } = await supabase.functions.invoke('assistant', { body: { text: value } });
    setBusy(false);
    if (err || !isInterpretation(data?.interpretation)) {
      console.error('assistant failed', err ?? data);
      setError('Der Assistent ist gerade nicht erreichbar. Bitte versuchen Sie es später noch einmal.');
      return;
    }
    setResult(data.interpretation);
  };

  return (
    <div className="space-y-4">
      <DemoNotice
        title="Demo-Assistent"
        text="Dieser Assistent erkennt Stichworte nach festen Regeln. Es ist keine künstliche Intelligenz angebunden. Nichts wird ohne Ihre Bestätigung gespeichert."
      />
      <form onSubmit={submit} className="space-y-3">
        <label htmlFor="assistant-text" className={cn('block font-bold', large ? 'text-xl' : 'text-base')}>
          Beschreiben Sie in eigenen Worten, was Sie brauchen
        </label>
        <textarea
          id="assistant-text"
          rows={large ? 4 : 3}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          className={cn(
            'block w-full rounded-2xl border bg-white focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20',
            large ? 'border-[3px] border-foreground/30 p-5 text-xl' : 'border-2 p-4 text-base'
          )}
        />
        <button
          type="submit"
          disabled={busy || text.trim().length < 3}
          className={cn(
            'inline-flex items-center justify-center gap-2 rounded-2xl bg-primary font-bold text-primary-foreground transition-all hover:bg-primary/90 disabled:opacity-60',
            large ? 'min-h-[64px] w-full px-6 text-xl' : 'h-12 px-5'
          )}
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />} Verstehen lassen
        </button>
      </form>
      {error && <p role="alert" className="rounded-2xl border-2 border-red-300 bg-red-50 p-4 font-bold text-red-900">{error}</p>}
      {result && (
        <div className={cn('rounded-2xl border-2 border-primary/30 bg-secondary/50 p-5', large && 'text-xl')}>
          <p className="font-bold">So habe ich es verstanden:</p>
          <p className="mt-1">{result.summary}</p>
          {result.clarifying_questions.length > 0 && (
            <ul className="mt-3 space-y-1">
              {result.clarifying_questions.map((q) => (
                <li key={q} className="flex gap-2"><HelpCircle className="mt-1 h-5 w-5 shrink-0 text-primary" /> {q}</li>
              ))}
            </ul>
          )}
          <div className="mt-4">{renderActions(result, text.trim())}</div>
        </div>
      )}
    </div>
  );
}
