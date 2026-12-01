import { getSocialLinks, type SocialNetwork } from '@/lib/social-links';
import { cn } from '@/lib/utils';

function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function TikTokGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12.53.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  );
}

const GLYPHS: Record<SocialNetwork, (p: { className?: string }) => React.ReactElement> = {
  instagram: InstagramGlyph,
  tiktok: TikTokGlyph,
};

/**
 * Instagram / TikTok buttons. Renders nothing unless a valid profile URL is configured.
 * `tone="dark"` is for the dark footer, `tone="light"` for ivory sections.
 */
export function SocialLinks({ tone = 'light', withLabels = false, className }: { tone?: 'light' | 'dark'; withLabels?: boolean; className?: string }) {
  const links = getSocialLinks();
  if (links.length === 0) return null;
  return (
    <ul className={cn('flex flex-wrap gap-2', className)} data-testid="social-links">
      {links.map((l) => {
        const Glyph = GLYPHS[l.network];
        return (
          <li key={l.network}>
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              aria-label={`Alltagsnah auf ${l.label} (öffnet in neuem Tab)`}
              data-testid={`social-link-${l.network}`}
              className={cn(
                'inline-flex h-11 items-center justify-center gap-2 rounded-xl border font-bold transition-colors duration-200',
                withLabels ? 'px-4' : 'w-11',
                tone === 'dark'
                  ? 'border-white/20 text-white/85 hover:border-white/50 hover:bg-white/10 hover:text-white'
                  : 'border-input bg-card text-foreground/80 hover:border-primary/40 hover:bg-accent hover:text-accent-foreground'
              )}
            >
              <Glyph className="h-5 w-5" />
              {withLabels && <span>{l.label}</span>}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function hasSocialLinks() {
  return getSocialLinks().length > 0;
}
