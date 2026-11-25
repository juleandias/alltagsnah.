'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ProviderDirectory } from '@/components/site/provider-directory';

function FindHelpContent() {
  const params = useSearchParams();
  return <ProviderDirectory initialCategory={params.get('leistung')} />;
}

export default function FindHelpPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
      <p className="font-bold uppercase tracking-widest text-clay-600">Hilfe finden</p>
      <h1 className="mt-3 max-w-3xl font-display text-4xl sm:text-5xl">Alltagshilfe in Rheine und Umgebung</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
        Wählen Sie die passende Unterstützung und vergleichen Sie Anbieter aus Ihrer Nähe. Die Anfrage stellen Sie
        anschließend bequem in Ihrem persönlichen Bereich.
      </p>
      <div className="mt-10">
        <Suspense>
          <FindHelpContent />
        </Suspense>
      </div>
    </div>
  );
}
