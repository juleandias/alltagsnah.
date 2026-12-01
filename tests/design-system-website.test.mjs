import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(root + path, 'utf8');

// Mirror of lib/social-links.ts validation (kept in sync by the source assertions below).
function validSocialUrl(raw, hosts) {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (!hosts.includes(url.hostname.toLowerCase())) return null;
    if (url.username || url.password) return null;
    if (url.pathname === '/' || url.pathname === '') return null;
    return url.toString();
  } catch {
    return null;
  }
}

const IG = ['instagram.com', 'www.instagram.com'];
const TT = ['tiktok.com', 'www.tiktok.com'];

test('social links are hidden unless a valid profile URL is configured', () => {
  assert.equal(validSocialUrl(undefined, IG), null);
  assert.equal(validSocialUrl('', IG), null);
  assert.equal(validSocialUrl('   ', IG), null);
  assert.equal(validSocialUrl('not a url', IG), null);
  assert.equal(validSocialUrl('http://instagram.com/alltagsnah', IG), null, 'plain http is rejected');
  assert.equal(validSocialUrl('javascript:alert(1)', IG), null);
  assert.equal(validSocialUrl('https://instagram.com.evil.example/alltagsnah', IG), null, 'look-alike hosts are rejected');
  assert.equal(validSocialUrl('https://evil.example/instagram.com', IG), null);
  assert.equal(validSocialUrl('https://www.instagram.com/', IG), null, 'bare domain without profile is rejected');
  assert.equal(validSocialUrl('https://user:pw@instagram.com/x', IG), null);
  assert.equal(validSocialUrl('https://www.tiktok.com/@alltagsnah', IG), null, 'wrong network is rejected');
  assert.equal(validSocialUrl('https://www.instagram.com/alltagsnah', IG), 'https://www.instagram.com/alltagsnah');
  assert.equal(validSocialUrl('https://www.tiktok.com/@alltagsnah', TT), 'https://www.tiktok.com/@alltagsnah');
});

test('social link source matches the tested validation and reads only env settings', () => {
  const lib = read('lib/social-links.ts');
  assert.match(lib, /url\.protocol !== 'https:'/);
  assert.match(lib, /hosts\.includes\(url\.hostname\.toLowerCase\(\)\)/);
  assert.match(lib, /url\.pathname === '\/'/);
  assert.match(lib, /process\.env\.NEXT_PUBLIC_INSTAGRAM_URL/);
  assert.match(lib, /process\.env\.NEXT_PUBLIC_TIKTOK_URL/);
  assert.doesNotMatch(lib, /https:\/\/(www\.)?(instagram|tiktok)\.com\/[@\w]/, 'no hard-coded accounts');

  const component = read('components/site/social-links.tsx');
  assert.match(component, /if \(links\.length === 0\) return null/);
  assert.match(component, /target="_blank"/);
  assert.match(component, /rel="noopener noreferrer nofollow"/);
  assert.match(component, /aria-label=\{`Alltagsnah auf \$\{l\.label\}/);
});

test('footer and contact section use the configurable social links', () => {
  assert.match(read('components/site/site-footer.tsx'), /<SocialLinks tone="dark"/);
  assert.match(read('app/(public)/page.tsx'), /<SocialLinks withLabels/);
});

test('homepage has the hero, CTAs, audience entry points and all required sections', () => {
  const page = read('app/(public)/page.tsx');
  assert.match(page, /Alltag einfach organisiert\./);
  assert.match(page, /href="\/hilfe-finden" data-testid="cta-find-help"/);
  assert.match(page, /Helfer werden/);
  for (const id of ['so-funktionierts', 'leistungen', 'familien', 'senioren', 'helfer', 'selbststaendige', 'anbieter', 'vertrauen', 'faq', 'kontakt']) {
    assert.match(page, new RegExp(`id="${id}"`), `section #${id} exists`);
  }
  for (const label of ['Ich brauche Hilfe', 'Ich bin Angehörige/r', 'Ich möchte helfen', 'Ich bin selbstständig', 'Ich führe einen Dienst']) {
    assert.ok(page.includes(label), `entry point "${label}"`);
  }
  assert.doesNotMatch(page, /pflegix/i, 'no copied third-party branding');
});

test('design system exposes the shared variants and states', () => {
  const button = read('components/ui/button.tsx');
  for (const v of ['default:', 'outline:', 'tertiary:', 'destructive:']) assert.ok(button.includes(v), `button variant ${v}`);
  const feedback = read('components/feedback.tsx');
  for (const name of ['EmptyState', 'LoadingBlock', 'ErrorNotice', 'ErrorState', 'Breadcrumbs', 'PageHeader', 'SkeletonBox']) {
    assert.match(feedback, new RegExp(`export function ${name}`));
  }
  assert.match(read('components/ui/confirm-dialog.tsx'), /export function ConfirmDialog/);
  assert.match(read('components/ui/search-input.tsx'), /aria-label="Suche leeren"/);
  assert.match(read('components/ui/data-table.tsx'), /aria-pressed=\{active\}/);
});

test('accessibility basics: skip link, main landmark targets, reduced motion', () => {
  assert.match(read('app/layout.tsx'), /href="#inhalt"/);
  for (const file of ['app/(public)/layout.tsx', 'app/(auth)/layout.tsx', 'components/app-shell.tsx', 'app/senior/layout.tsx']) {
    assert.match(read(file), /id="inhalt"/, `${file} has skip-link target`);
  }
  assert.match(read('app/globals.css'), /prefers-reduced-motion: reduce/);
  assert.match(read('components/app-shell.tsx'), /aria-current=\{isActive\(item\.href\) \? 'page' : undefined\}/);
});
