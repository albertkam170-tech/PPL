'use client';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './ui/button';
import { number } from '@/lib/utils';

/** Server-side paging and sorting. Give columns an id that the API can sort by and enableSorting: true. */
export function DataTable<T>({ columns, rows, total, page, pageSize = 20, onPage, sorting, onSort, loading, empty = 'Nothing to show' }: {
  columns: ColumnDef<T, any>[]; rows: T[] | undefined; total?: number; page?: number; pageSize?: number; onPage?: (p: number) => void; sorting?: SortingState; onSort?: (s: SortingState) => void; loading?: boolean; empty?: string;
}) {
  const t = useReactTable({ data: rows ?? [], columns, getCoreRowModel: getCoreRowModel(), manualPagination: true, manualSorting: true, enableSortingRemoval: false, defaultColumn: { enableSorting: false }, state: { sorting: sorting ?? [] }, onSortingChange: (u) => onSort?.(typeof u === 'function' ? u(sorting ?? []) : u) });
  const pages = total !== undefined ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted text-xs text-muted-foreground">
            {t.getHeaderGroups().map((g) => <tr key={g.id}>{g.headers.map((h) => {
              const dir = h.column.getIsSorted();
              const label = flexRender(h.column.columnDef.header, h.getContext());
              return <th key={h.id} scope="col" aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className="whitespace-nowrap px-3 py-2 font-medium">
                {h.column.getCanSort() ? <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={h.column.getToggleSortingHandler()}>{label}{dir === 'asc' ? <ArrowUp className="size-3" /> : dir === 'desc' ? <ArrowDown className="size-3" /> : null}</button> : label}
              </th>;
            })}</tr>)}
          </thead>
          <tbody>
            {t.getRowModel().rows.map((r) => <tr key={r.id} className="border-b last:border-0 hover:bg-muted/50">{r.getVisibleCells().map((c) => <td key={c.id} className="px-3 py-2 align-top">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}</tr>)}
            {!rows?.length && <tr><td colSpan={columns.length} className="px-3 py-10 text-center text-muted-foreground">{loading ? 'Loading...' : empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {onPage && page !== undefined && total !== undefined && total > 0 && (
        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>{number((page - 1) * pageSize + 1, 0)}-{number(Math.min(page * pageSize, total), 0)} of {number(total, 0)}</span>
          <span className="flex items-center gap-2"><Button variant="outline" size="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>{page} / {pages}<Button variant="outline" size="icon" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight /></Button></span>
        </div>
      )}
    </div>
  );
}
