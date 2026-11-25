import type { AccountType } from '@/lib/types';

export type Area = 'family' | 'senior' | 'provider' | 'helper' | 'admin';

const AREA_PREFIX: Record<Area, string> = {
  family: '/app',
  senior: '/senior',
  provider: '/provider',
  helper: '/helper',
  admin: '/admin',
};

const AREA_ACCOUNT: Record<Exclude<Area, 'admin'>, AccountType> = {
  family: 'family',
  senior: 'senior',
  provider: 'provider',
  helper: 'helper',
};

export function homePathFor(type: AccountType | undefined) {
  if (type === 'provider') return '/provider/dashboard';
  if (type === 'helper') return '/helper';
  if (type === 'senior') return '/senior';
  return '/app/dashboard';
}

export function settingsPathFor(type: AccountType | undefined) {
  if (type === 'provider') return '/provider/settings';
  if (type === 'helper') return '/helper/settings';
  if (type === 'senior') return '/senior/ich';
  return '/app/settings';
}

export function areaForPath(path: string): Area | null {
  for (const [area, prefix] of Object.entries(AREA_PREFIX) as [Area, string][]) {
    if (path === prefix || path.startsWith(prefix + '/')) return area;
  }
  return null;
}

// Admin access is decided by the database (platform_admins + second factor), not by account type.
export function accountMayEnter(area: Exclude<Area, 'admin'>, type: AccountType | undefined) {
  return !!type && AREA_ACCOUNT[area] === type;
}

export function safeNext(value: string | null) {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : null;
}

export function landingPathFor(type: AccountType, next: string | null) {
  const target = safeNext(next);
  if (!target) return homePathFor(type);
  const area = areaForPath(target);
  if (area === null || area === 'admin' || accountMayEnter(area, type)) return target;
  return homePathFor(type);
}
