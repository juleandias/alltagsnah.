import './globals.css';
import type { Metadata } from 'next';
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
  themeColor: '#16624f',
  openGraph: {
    images: [{ url: '/hero-care.webp' }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body className={`${sans.variable} ${display.variable} font-sans`}>
        <AuthProvider>{children}</AuthProvider>
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}
