import Image from 'next/image';
import { Logo } from '@/components/brand/logo';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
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
