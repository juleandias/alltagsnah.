'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { fetchCategories } from '@/lib/queries';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { ServiceCategory } from '@/lib/types';

type ReviewRow = {
  id: string;
  created_at: string;
  source: 'api' | 'voice';
  postal_code: string;
  city: string;
  preferred_date: string | null;
  summary: string;
  suggested_category: string;
  confidence: number | null;
};

type AIExtraction = {
  summary?: string;
  suggested_category?: string;
  urgency?: string;
  urgency_reason?: string;
  requirements_detected?: string[];
  missing_information?: string[];
  suggested_questions?: string[];
  matching_hints?: string[];
  confidence?: number;
};

type ReviewDetail = {
  id: string;
  description: string;
  requirements: string[];
  ai_extraction: AIExtraction;
  confirmation_status: string;
  matching_status: string;
  source: string;
};

export function AIRequestReview() {
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [details, setDetails] = useState<Record<string, ReviewDetail>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [categoryFailed, setCategoryFailed] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_ai_care_requests');

    if (error || !Array.isArray(data)) {
      console.error('AI review queue failed', error);
      setFailed(true);
      setRows([]);
      return;
    }

    setFailed(false);
    const result = data as ReviewRow[];
    setRows(result);

    setSelected((previous) => {
      const next = { ...previous };

      for (const row of result) {
        if (next[row.id]) continue;

        const suggested = categories.find(
          (category) => category.name.toLowerCase() === row.suggested_category?.toLowerCase()
        );

        if (suggested) next[row.id] = suggested.id;
      }

      return next;
    });
  }, [categories]);

  useEffect(() => {
    let active = true;

    fetchCategories()
      .then((result) => {
        if (active) {
          setCategories(result);
          setCategoryFailed(false);
        }
      })
      .catch((error) => {
        console.error('AI review categories failed', error);
        if (active) setCategoryFailed(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (categories.length === 0) return;

    let active = true;

    const loadQueue = async () => {
      const { data, error } = await supabase.rpc('admin_list_ai_care_requests');

      if (!active) return;

      if (error || !Array.isArray(data)) {
        console.error('AI review queue failed', error);
        setFailed(true);
        setRows([]);
        return;
      }

      setFailed(false);
      const result = data as ReviewRow[];
      setRows(result);

      setSelected((previous) => {
        const next = { ...previous };

        for (const row of result) {
          if (next[row.id]) continue;

          const suggested = categories.find(
            (category) => category.name.toLowerCase() === row.suggested_category?.toLowerCase()
          );

          if (suggested) next[row.id] = suggested.id;
        }

        return next;
      });
    };

    void loadQueue();

    return () => {
      active = false;
    };
  }, [categories]);

  const loadDetail = async (id: string) => {
    if (details[id]) {
      setExpanded((current) => current === id ? null : id);
      return;
    }

    setLoadingDetail(id);

    const { data, error } = await supabase.rpc('admin_get_ai_care_request', {
      p_request: id,
    });

    setLoadingDetail(null);

    if (error || !Array.isArray(data) || !data[0]) {
      console.error('AI request detail failed', error);
      toast.error('Die Anfrage-Details konnten nicht geladen werden.');
      return;
    }

    const detail = data[0] as ReviewDetail;

    setDetails((previous) => ({ ...previous, [id]: detail }));
    setExpanded(id);
  };

  const approve = async (row: ReviewRow) => {
    const categoryId = selected[row.id];

    if (!categoryId) {
      toast.error('Bitte zuerst eine Kategorie auswählen.');
      return;
    }

    const confirmed = window.confirm(
      'Möchtest du diese Anfrage mit der ausgewählten Kategorie bestätigen und das Anbietermatching starten?'
    );

    if (!confirmed) return;

    setApproving(row.id);

    const { data, error } = await supabase.rpc('admin_approve_ai_care_request', {
      p_request: row.id,
      p_category: categoryId,
    });

    setApproving(null);

    if (error) {
      console.error('AI request approval failed', error);
      toast.error('Die Anfrage konnte nicht freigegeben werden.');
      return;
    }

    const offerCount = typeof data === 'number' ? data : 0;

    toast.success(
      `Anfrage freigegeben. ${offerCount} Anbieter${offerCount === 1 ? '' : ''} gefunden.`
    );

    setExpanded(null);
    load();
  };

  if (categoryFailed) {
    return (
      <ErrorNotice
        text="Die Leistungskategorien konnten nicht geladen werden."
        onRetry={() => window.location.reload()}
      />
    );
  }

  return (
    <section className="mb-10 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <Sparkles className="h-5 w-5 text-primary" />
            KI-Prüfwarteschlange
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Neue API- und Voice-Anfragen prüfen und vor dem Matching freigeben.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={load} disabled={rows === null}>
          <RefreshCw className="h-4 w-4" />
          Aktualisieren
        </Button>
      </div>

      {failed ? (
        <ErrorNotice text="Die KI-Anfragen konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={2} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="Keine offenen KI-Anfragen"
          text="Aktuell warten keine analysierten API- oder Voice-Anfragen auf Freigabe."
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => {
            const confidence = row.confidence;
            const isExpanded = expanded === row.id;

            return (
              <li key={row.id} className="rounded-2xl border bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-secondary px-3 py-1 text-xs font-bold">
                        {row.source === 'voice' ? 'Voice' : 'API'}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(row.created_at)}
                      </span>
                    </div>

                    <p className="font-bold">
                      {row.suggested_category || 'Keine Kategorie vorgeschlagen'}
                    </p>

                    <p className="text-sm text-muted-foreground">
                      {row.summary || 'Keine Zusammenfassung vorhanden.'}
                    </p>

                    <p className="text-sm text-muted-foreground">
                      {row.postal_code} {row.city}
                      {row.preferred_date ? ` · Gewünschter Termin: ${row.preferred_date}` : ''}
                    </p>

                    <div className="flex items-center gap-2 text-sm">
                      <AlertCircle className="h-4 w-4 text-muted-foreground" />
                      KI-Konfidenz:{' '}
                      <strong>
                        {confidence !== null && Number.isFinite(Number(confidence))
                          ? `${Math.round(Number(confidence) * 100)} %`
                          : 'Nicht angegeben'}
                      </strong>
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => loadDetail(row.id)}
                    disabled={loadingDetail === row.id}
                  >
                    {loadingDetail === row.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isExpanded ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                    {isExpanded ? 'Details schließen' : 'Details prüfen'}
                  </Button>
                </div>

                {isExpanded && details[row.id] && (
                  <div className="mt-5 space-y-4 border-t pt-4">
                    <div>
                      <h3 className="mb-1 font-bold">Ursprüngliche Anfrage</h3>
                      <p className="whitespace-pre-wrap text-sm">
                        {details[row.id].description || 'Keine Beschreibung vorhanden.'}
                      </p>
                    </div>

                    {details[row.id].ai_extraction.urgency && (
                      <div>
                        <h3 className="font-bold">Dringlichkeit</h3>
                        <p className="text-sm">
                          {details[row.id].ai_extraction.urgency}
                          {details[row.id].ai_extraction.urgency_reason
                            ? ` – ${details[row.id].ai_extraction.urgency_reason}`
                            : ''}
                        </p>
                      </div>
                    )}

                    {details[row.id].ai_extraction.requirements_detected?.length ? (
                      <div>
                        <h3 className="font-bold">Erkannte Anforderungen</h3>
                        <ul className="list-inside list-disc text-sm">
                          {details[row.id].ai_extraction.requirements_detected.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {details[row.id].requirements?.length ? (
                      <div>
                        <h3 className="font-bold">Übermittelte Anforderungen</h3>
                        <ul className="list-inside list-disc text-sm">
                          {details[row.id].requirements.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {details[row.id].ai_extraction.missing_information?.length ? (
                      <div>
                        <h3 className="font-bold">Fehlende Informationen</h3>
                        <ul className="list-inside list-disc text-sm">
                          {details[row.id].ai_extraction.missing_information.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {details[row.id].ai_extraction.suggested_questions?.length ? (
                      <div>
                        <h3 className="font-bold">Vorgeschlagene Rückfragen</h3>
                        <ul className="list-inside list-disc text-sm">
                          {details[row.id].ai_extraction.suggested_questions.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {details[row.id].ai_extraction.matching_hints?.length ? (
                      <div>
                        <h3 className="font-bold">Matching-Hinweise</h3>
                        <ul className="list-inside list-disc text-sm">
                          {details[row.id].ai_extraction.matching_hints.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                )}

                <div className="mt-5 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1 space-y-2">
                    <label className="text-sm font-bold" htmlFor={`category-${row.id}`}>
                      Kategorie für die Freigabe
                    </label>
                    <Select
                      value={selected[row.id] ?? ''}
                      onValueChange={(value) =>
                        setSelected((previous) => ({ ...previous, [row.id]: value }))
                      }
                    >
                      <SelectTrigger id={`category-${row.id}`}>
                        <SelectValue placeholder="Kategorie auswählen" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((category) => (
                          <SelectItem key={category.id} value={category.id}>
                            {category.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {!selected[row.id] && (
                      <p className="text-xs text-muted-foreground">
                        Bitte die passende Kategorie manuell auswählen.
                      </p>
                    )}
                  </div>

                  <Button
                    onClick={() => approve(row)}
                    disabled={!selected[row.id] || approving === row.id}
                  >
                    {approving === row.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Kategorie bestätigen und Matching starten
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
