export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 72;

const COMMON = ['passwort', 'password', 'qwertz', 'qwerty', '123456', 'hallo', 'rheine', 'alltagsnah', 'sommer', 'willkommen'];

export type PasswordRule = { id: string; label: string; ok: boolean };

export function passwordRules(password: string, email = ''): PasswordRule[] {
  const lower = password.toLowerCase();
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  return [
    { id: 'length', label: `Mindestens ${PASSWORD_MIN} Zeichen`, ok: password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX },
    { id: 'letter', label: 'Mindestens ein Buchstabe', ok: /\p{L}/u.test(password) },
    { id: 'digit', label: 'Mindestens eine Zahl oder ein Sonderzeichen', ok: /[^\p{L}\s]/u.test(password) },
    {
      id: 'guessable',
      label: 'Nicht leicht zu erraten (kein Teil Ihrer E-Mail, keine gängigen Wörter)',
      ok: password.length > 0 && !COMMON.some((w) => lower.includes(w)) && !(local.length >= 3 && lower.includes(local)),
    },
  ];
}

export function passwordValid(password: string, email = '') {
  return passwordRules(password, email).every((r) => r.ok);
}

export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  let score = 0;
  if (password.length >= PASSWORD_MIN) score++;
  if (password.length >= 14) score++;
  if (/[a-zäöü]/.test(password) && /[A-ZÄÖÜ]/.test(password)) score++;
  if (/\d/.test(password) && /[^\p{L}\d]/u.test(password)) score++;
  if (password.length < 8) score = Math.min(score, 1);
  return Math.max(1, score) as 1 | 2 | 3 | 4;
}

export const STRENGTH_LABELS = ['', 'Schwach', 'Ausreichend', 'Gut', 'Sehr gut'] as const;
