/**
 * Official Alltagsnah social media profiles.
 *
 * URLs come only from environment settings (NEXT_PUBLIC_INSTAGRAM_URL, NEXT_PUBLIC_TIKTOK_URL).
 * A link is shown only when it is a valid https URL on the network's own domain, so an empty,
 * mistyped or unrelated value never renders a broken or misleading button. No accounts are hard-coded.
 */

export type SocialNetwork = 'instagram' | 'tiktok';

export type SocialLink = { network: SocialNetwork; label: string; url: string };

const NETWORKS: { network: SocialNetwork; label: string; hosts: string[] }[] = [
  { network: 'instagram', label: 'Instagram', hosts: ['instagram.com', 'www.instagram.com'] },
  { network: 'tiktok', label: 'TikTok', hosts: ['tiktok.com', 'www.tiktok.com'] },
];

export function validSocialUrl(raw: string | undefined | null, hosts: string[]): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (!hosts.includes(url.hostname.toLowerCase())) return null;
    if (url.username || url.password) return null;
    if (url.pathname === '/' || url.pathname === '') return null; // needs a profile path
    return url.toString();
  } catch {
    return null;
  }
}

export function resolveSocialLinks(env: Partial<Record<'instagram' | 'tiktok', string | undefined>>): SocialLink[] {
  return NETWORKS.flatMap(({ network, label, hosts }) => {
    const url = validSocialUrl(env[network], hosts);
    return url ? [{ network, label, url }] : [];
  });
}

/** Reads the configured links. NEXT_PUBLIC_* values are inlined at build time. */
export function getSocialLinks(): SocialLink[] {
  return resolveSocialLinks({
    instagram: process.env.NEXT_PUBLIC_INSTAGRAM_URL,
    tiktok: process.env.NEXT_PUBLIC_TIKTOK_URL,
  });
}
