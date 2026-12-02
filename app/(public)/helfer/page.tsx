import { HelperDirectory } from '@/components/site/helper-directory';

export const metadata = { title: 'Freigegebene Helferprofile' };

export default function HelpersPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
      <p className="eyebrow">Helferprofile</p>
      <h1 className="mt-3 max-w-3xl font-display text-4xl sm:text-5xl">Freigegebene Helferinnen und Helfer</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
        Hier erscheinen ausschließlich vollständige Profile, die das Plattformteam freigegeben hat. Qualifikations- und Versicherungsmerkmale zeigen wir nur nach dokumentierter Prüfung.
      </p>
      <div className="mt-10">
        <HelperDirectory />
      </div>
    </div>
  );
}
