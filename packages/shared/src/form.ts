import { z } from 'zod';
import { computeRow, roundTo, type Scope } from './formula';

export const FIELD_TYPES = ['TEXT', 'TEXTAREA', 'NUMBER', 'CURRENCY', 'PERCENT', 'DATE', 'MONTH', 'SELECT', 'BOOLEAN', 'URL', 'FORMULA'] as const;
export const FIELD_SECTIONS = ['HEADER', 'DETAIL', 'SCHEDULE'] as const;
/** Tells the server which form field feeds the budget and the cost ratio. */
export const FIELD_SEMANTICS = ['NONE', 'AMOUNT', 'MONTHLY_COST', 'TARGET_SALES', 'AVG_SALES'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type FieldSection = (typeof FIELD_SECTIONS)[number];
export type FieldSemantic = (typeof FIELD_SEMANTICS)[number];

export interface FormField {
  key: string;
  label: string;
  section: FieldSection;
  type: FieldType;
  required: boolean;
  options?: string[] | null;
  formula?: string | null;
  /** How a FORMULA result is displayed. */
  format?: 'NUMBER' | 'CURRENCY' | 'PERCENT' | null;
  semantic?: FieldSemantic;
  helpText?: string | null;
  min?: number | null;
  max?: number | null;
  sortOrder?: number;
}
export type ColumnMode = 'required' | 'optional' | 'hidden';
export interface SectionConfig { title: string; city: ColumnMode; outlet: ColumnMode; brand: ColumnMode; minRows: number }
export interface TemplateSections { DETAIL?: SectionConfig | null; SCHEDULE?: SectionConfig | null }

const blankToNull = (v: unknown) => (v === '' || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? null : v);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD').refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, 'Not a valid date');

function base(f: FormField): z.ZodType {
  switch (f.type) {
    case 'NUMBER': case 'CURRENCY': case 'PERCENT': {
      let s = z.coerce.number('Must be a number').min(f.min ?? (f.type === 'NUMBER' ? -1e15 : 0)).max(f.max ?? 1e15);
      return s;
    }
    case 'DATE': return isoDate;
    case 'MONTH': return z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use the format YYYY-MM');
    case 'SELECT': return z.string().refine((v) => !f.options?.length || f.options.includes(v), 'Not one of the options');
    case 'BOOLEAN': return z.boolean();
    case 'URL': return z.string().max(2000).regex(/^https?:\/\/\S+$/i, 'Must start with http:// or https://');
    case 'TEXTAREA': return z.string().trim().max(5000);
    default: return z.string().trim().max(500);
  }
}

/** Zod schema for a set of dynamic fields. A draft may be incomplete; a submission may not. */
export function fieldsSchema(fields: readonly FormField[], mode: 'draft' | 'submit') {
  const shape: Record<string, z.ZodType> = {};
  for (const f of fields) {
    if (f.type === 'FORMULA') continue;
    const inner = f.required && mode === 'submit'
      ? base(f).nullable().refine((v) => v !== null && v !== '', `${f.label} is required`)
      : base(f).nullable();
    shape[f.key] = z.preprocess(blankToNull, inner);
  }
  return z.object(shape); // unknown keys are stripped
}

export interface Totals { amount: number; vat: number; total: number; targetSales: number | null; avgSales: number | null; costRatio: number | null }

const semanticSum = (fields: readonly FormField[], rows: Scope[], s: FieldSemantic): number | null => {
  const keys = fields.filter((f) => f.semantic === s).map((f) => f.key);
  let sum: number | null = null;
  for (const r of rows) for (const k of keys) {
    const n = r[k] === null || r[k] === undefined || r[k] === '' ? null : Number(r[k]);
    if (n !== null && Number.isFinite(n)) sum = (sum ?? 0) + n;
  }
  return sum;
};

export const rowAmount = (fields: readonly FormField[], row: Scope) =>
  roundTo(semanticSum(fields.filter((f) => f.section === 'DETAIL'), [row], 'AMOUNT') ?? 0, 2);
export const rowSemantic = (fields: readonly FormField[], row: Scope, s: FieldSemantic) =>
  semanticSum(fields.filter((f) => f.section === 'DETAIL'), [row], s);

/** One implementation of the money totals, used for the live preview and for the stored value. */
export function computeTotals(fields: readonly FormField[], header: Scope, details: Scope[], vatRate: number): Totals {
  const hf = fields.filter((f) => f.section === 'HEADER');
  const df = fields.filter((f) => f.section === 'DETAIL');
  const h = [computeRow(hf, header, { VAT: vatRate })];
  const d = details.map((r) => computeRow(df, r, { VAT: vatRate }));
  const both = (s: FieldSemantic) => {
    const a = semanticSum(hf, h, s);
    const b = semanticSum(df, d, s);
    return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
  };
  const amount = roundTo(both('AMOUNT') ?? 0, 2);
  const vat = roundTo(amount * vatRate, 2);
  const targetSales = both('TARGET_SALES');
  // Rent is compared per month, as in the workbook; other types compare the full cost.
  const basis = fields.some((f) => f.semantic === 'MONTHLY_COST') ? both('MONTHLY_COST') ?? 0 : amount;
  return {
    amount, vat, total: roundTo(amount + vat, 2), targetSales, avgSales: both('AVG_SALES'),
    costRatio: targetSales ? roundTo(basis / targetSales, 6) : null,
  };
}
