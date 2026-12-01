'use client';

import { useMemo, useState } from 'react';
import { SearchX, type LucideIcon } from 'lucide-react';
import { EmptyState } from '@/components/feedback';
import { SearchInput } from '@/components/ui/search-input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export type DataColumn<T> = {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
};

export type DataFilter<T> = {
  value: string;
  label: string;
  match: (row: T) => boolean;
};

/**
 * Filterable table pattern: search field, filter chips with counts, and a helpful empty state.
 * Filtering happens on already-authorized rows in the browser; it never widens what is loaded.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchText,
  searchLabel = 'Liste durchsuchen',
  filters,
  empty,
  caption,
}: {
  rows: T[];
  columns: DataColumn<T>[];
  rowKey: (row: T) => string;
  searchText?: (row: T) => string;
  searchLabel?: string;
  filters?: DataFilter<T>[];
  empty: { icon: LucideIcon; title: string; text: string; action?: React.ReactNode };
  caption?: string;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('all');

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('de');
    const active = filters?.find((f) => f.value === filter);
    return rows.filter((row) => {
      if (active && !active.match(row)) return false;
      if (q && searchText && !searchText(row).toLocaleLowerCase('de').includes(q)) return false;
      return true;
    });
  }, [rows, query, filter, filters, searchText]);

  if (rows.length === 0) return <EmptyState {...empty} />;

  return (
    <div className="space-y-4">
      {(searchText || filters) && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {searchText && <SearchInput value={query} onChange={setQuery} label={searchLabel} className="lg:max-w-sm lg:flex-1" />}
          {filters && filters.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
              {[{ value: 'all', label: 'Alle', match: () => true } as DataFilter<T>, ...filters].map((f) => {
                const count = f.value === 'all' ? rows.length : rows.filter(f.match).length;
                const active = filter === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(f.value)}
                    className={cn(
                      'inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors',
                      active ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground/80 hover:border-primary/40 hover:bg-accent'
                    )}
                  >
                    {f.label}
                    <span className={cn('rounded-full px-2 py-0.5 text-xs', active ? 'bg-primary-foreground/20' : 'bg-muted')}>{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="Keine Treffer"
          text="Für diese Suche oder diesen Filter gibt es keine Einträge. Passen Sie die Auswahl an."
          action={
            <button type="button" className="font-bold text-primary underline-offset-4 hover:underline" onClick={() => { setQuery(''); setFilter('all'); }}>
              Filter zurücksetzen
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-card">
          <Table>
            {caption && <caption className="sr-only">{caption}</caption>}
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((c) => (
                  <TableHead key={c.key} className={c.className}>{c.header}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow key={rowKey(row)}>
                  {columns.map((c) => (
                    <TableCell key={c.key} className={c.className}>{c.cell(row)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="sr-only" role="status">{visible.length} von {rows.length} Einträgen angezeigt</p>
    </div>
  );
}
