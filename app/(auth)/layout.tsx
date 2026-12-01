import Image from 'next/image';
import { Logo } from '@/components/brand/logo';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  if (process.env.NODE_ENV === 'development' && !supabaseConfigured) {
    return (
      <main id="inhalt" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-background px-4 focus:outline-none">
        <div className="max-w-xl rounded-3xl border bg-white p-8 text-center shadow-sm">
          <Logo href="/" />
          <h1 className="mt-8 font-display text-3xl">Anmeldung gerade nicht verfügbar</h1>
          <p className="mt-3 text-muted-foreground">
            Für Anmeldung und Kontofunktionen muss Supabase in dieser Vorschau konfiguriert sein.
          </p>
        </div>
      </main>
    );
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col px-4 py-6 sm:px-10">
        <Logo />
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-md animate-fade-up">{children}</div>
        </div>
      </div>
      <div className="relative hidden lg:block">
        <Image src="/hero-care.webp" alt="" fill className="object-cover" sizes="50vw" priority />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0f3b31]/90 via-[#0f3b31]/20 to-transparent" />
        <blockquote className="absolute inset-x-12 bottom-12 text-white">
          <p className="font-display text-3xl leading-snug">
            „Endlich sehe ich auch aus Münster, wann jemand bei Mama ist – und was erledigt wurde.“
          </p>
          <footer className="mt-4 text-white/80">Angehörige aus Rheine (Beispiel)</footer>
        </blockquote>
      </div>
    </div>
  );
}
