import { ProviderDirectory } from '@/components/site/provider-directory';

export const metadata = { title: 'Anbieter für Alltagshilfe in Rheine' };

export default function ProvidersPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
      <p className="font-bold uppercase tracking-widest text-clay-600">Anbieter</p>
      <h1 className="mt-3 max-w-3xl font-display text-4xl sm:text-5xl">Anbieter in Rheine, Neuenkirchen & Hörstel</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
        Regionale Dienste für Haushaltshilfe, Begleitung und Entlastung – mit Leistungen, Preisen und Einsatzgebiet auf
        einen Blick.
      </p>
      <div className="mt-10">
        <ProviderDirectory />
      </div>
    </div>
  );
}
