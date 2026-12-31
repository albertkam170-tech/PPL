import { describe, expect, it } from 'vitest';
import { computeRow, computeTotals, fieldsSchema, parseFormula, validateFormulas, type FormField } from './index';

const f = (key: string, formula: string) => ({ key, type: 'FORMULA', formula });
describe('formula', () => {
  it('respects precedence, unary minus and chained dependencies', () => {
    expect(computeRow([f('a', '1+2*3-4/2'), f('b', '-(a)*2'), f('c', 'b+a')], {})).toEqual({ a: 5, b: -10, c: -5 });
  });
  it('matches workbook rows', () => {
    // Listing_NOO row 24, Rental Space row 26, SE row 23
    expect(computeRow([f('t', 'fee*sku'), f('i', 't*(1+VAT)')], { fee: 250000, sku: 5 }, { VAT: 0.11 })).toMatchObject({ t: 1250000, i: 1387500 });
    expect(computeRow([f('r', 'cost/avg')], { cost: 1250000, avg: 176445500 }).r).toBeCloseTo(0.007084, 6);
    expect(computeRow([f('avg', 'AVG(a,b,c)'), f('u', 'n*umk'), f('d', 'hk*25'), f('t', 'u+d'), f('r', 't/avg')], { a: 25e7, b: 25e7, c: 25e7, n: 2, umk: 2e6, hk: 35000 })).toMatchObject({ t: 4875000, r: 0.0195 });
  });
  it('gives blank for missing values and division by zero; AVG ignores blanks', () => {
    expect(computeRow([f('x', 'a/b'), f('y', 'a+q'), f('z', 'AVG(a,q)')], { a: 4, b: 0 })).toMatchObject({ x: null, y: null, z: 4 });
  });
  it('rejects code, bad syntax, cycles and unknown fields', () => {
    for (const s of ['process.exit()', 'a;b', 'constructor("x")', '1+', '(1', '1 2', '']) expect(() => parseFormula(s)).toThrow();
    expect(validateFormulas([f('a', 'b'), f('b', 'a')])[0]).toMatch(/itself/);
    expect(validateFormulas([f('a', 'nope+VAT')])).toEqual(['a: unknown field "nope"']);
  });
});
describe('form', () => {
  const F = (x: Partial<FormField> & { key: string }): FormField => ({ label: x.key, section: 'DETAIL', type: 'CURRENCY', required: false, semantic: 'NONE', ...x });
  it('allows incomplete drafts but not incomplete submissions, and drops unknown or calculated keys', () => {
    const fs = [F({ key: 'fee', required: true }), F({ key: 'tot', type: 'FORMULA', formula: 'fee*2' }), F({ key: 'k', type: 'SELECT', options: ['A'] })];
    expect(fieldsSchema(fs, 'draft').parse({ fee: '', tot: 99, evil: 1 })).toEqual({ fee: null, k: null });
    expect(fieldsSchema(fs, 'submit').safeParse({ fee: '' }).success).toBe(false);
    expect(fieldsSchema(fs, 'submit').safeParse({ fee: 0, k: 'B' }).success).toBe(false);
    expect(fieldsSchema(fs, 'submit').parse({ fee: 0 })).toEqual({ fee: 0, k: null });
  });
  it('compares monthly rent, not the whole contract, with target sales', () => {
    const fs = [F({ key: 'm', semantic: 'MONTHLY_COST' }), F({ key: 'n', type: 'NUMBER' }), F({ key: 't', type: 'FORMULA', formula: 'm*n', semantic: 'AMOUNT' }), F({ key: 's', semantic: 'TARGET_SALES' })];
    expect(computeTotals(fs, {}, [{ m: 1250000, n: 12, s: 150000000 }], 0.11)).toEqual({ amount: 15000000, vat: 1650000, total: 16650000, targetSales: 150000000, avgSales: null, costRatio: 0.008333 });
  });
});
