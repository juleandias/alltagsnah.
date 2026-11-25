'use client';

import { forwardRef, useState } from 'react';
import { Check, Eye, EyeOff, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { passwordRules, passwordStrength, STRENGTH_LABELS } from '@/lib/password';
import { cn } from '@/lib/utils';

type InputProps = React.ComponentPropsWithoutRef<typeof Input>;

export const PasswordInput = forwardRef<HTMLInputElement, InputProps>(function PasswordInput({ className, ...props }, ref) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={visible ? 'text' : 'password'} className={cn('pr-14', className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Passwort verbergen' : 'Passwort anzeigen'}
        aria-pressed={visible}
        className="absolute inset-y-0 right-1 my-auto flex h-10 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
      </button>
    </div>
  );
});

const STRENGTH_COLORS = ['bg-muted', 'bg-red-500', 'bg-amber-500', 'bg-emerald-500', 'bg-emerald-700'];

export function NewPasswordFields({
  email = '',
  password,
  confirm,
  onPasswordChange,
  onConfirmChange,
  label = 'Passwort',
  idPrefix = 'new',
}: {
  email?: string;
  password: string;
  confirm: string;
  onPasswordChange: (v: string) => void;
  onConfirmChange: (v: string) => void;
  label?: string;
  idPrefix?: string;
}) {
  const rules = passwordRules(password, email);
  const strength = passwordStrength(password);
  const mismatch = confirm.length > 0 && confirm !== password;
  const match = confirm.length > 0 && confirm === password;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-password`} className="text-base font-bold">{label}</Label>
        <PasswordInput
          id={`${idPrefix}-password`}
          autoComplete="new-password"
          required
          maxLength={72}
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          aria-describedby={`${idPrefix}-rules ${idPrefix}-strength`}
        />
        <div id={`${idPrefix}-strength`} className="flex items-center gap-3 pt-1" aria-live="polite">
          <div className="flex flex-1 gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={cn('h-1.5 flex-1 rounded-full transition-colors duration-300', i <= strength ? STRENGTH_COLORS[strength] : 'bg-muted')} />
            ))}
          </div>
          <span className="w-24 text-right text-sm font-bold text-muted-foreground">
            {strength > 0 && <>Stärke: {STRENGTH_LABELS[strength]}</>}
          </span>
        </div>
        <ul id={`${idPrefix}-rules`} className="space-y-1.5 pt-1 text-sm" aria-label="Anforderungen an das Passwort">
          {rules.map((r) => (
            <li key={r.id} className={cn('flex items-start gap-2 transition-colors', r.ok ? 'text-emerald-700' : 'text-muted-foreground')}>
              {r.ok ? <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
              <span>
                {r.label}
                <span className="sr-only">{r.ok ? ' – erfüllt' : ' – noch nicht erfüllt'}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-confirm`} className="text-base font-bold">Passwort wiederholen</Label>
        <PasswordInput
          id={`${idPrefix}-confirm`}
          autoComplete="new-password"
          required
          maxLength={72}
          value={confirm}
          onChange={(e) => onConfirmChange(e.target.value)}
          aria-invalid={mismatch}
          aria-describedby={`${idPrefix}-confirm-hint`}
        />
        <p id={`${idPrefix}-confirm-hint`} aria-live="polite" className={cn('min-h-[20px] text-sm', mismatch ? 'text-red-700' : 'text-emerald-700')}>
          {mismatch ? 'Die Passwörter stimmen nicht überein.' : match ? 'Die Passwörter stimmen überein.' : ''}
        </p>
      </div>
    </div>
  );
}
