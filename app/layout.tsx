import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible, Fraunces } from 'next/font/google';
import { AuthProvider } from '@/components/auth-provider';
import { Toaster } from '@/components/ui/sonner';

const sans = Atkinson_Hyperlegible({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-sans' });
const display = Fraunces({ subsets: ['latin'], weight: ['600'], variable: '--font-display' });

export const metadata: Metadata = {
  title: {
    default: 'Alltagsnah – Alltagshilfe in Rheine und Umgebung',
    template: '%s | Alltagsnah Rheine',
  },
  description:
    'Alltagshilfe Rheine: Hilfe im Haushalt, Einkaufen, Begleitung und Entlastung für Senioren und Angehörige – geprüfte Anbieter aus Rheine, Neuenkirchen und Hörstel.',
  manifest: '/manifest.json',
  openGraph: {
    images: [{ url: '/hero-care.webp' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#18534a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  return (
    <html lang="de">
      <body className={`${sans.variable} ${display.variable} font-sans`}>
        <a href="#inhalt" className="skip-link">Zum Inhalt springen</a>
        {process.env.NODE_ENV === 'development' && !supabaseConfigured && (
          <div role="status" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950">
            Vorschau eingeschränkt: Supabase ist nicht konfiguriert. Anmeldung und geschützte Bereiche sind derzeit nicht verfügbar.
          </div>
        )}
        <AuthProvider>{children}</AuthProvider>
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}
