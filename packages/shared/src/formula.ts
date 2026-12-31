/**
 * Small arithmetic language for calculated form fields.
 * Grammar: + - * / ( ), numbers, field keys, and AVG SUM MIN MAX ROUND.
 * It never uses eval(). A missing operand or a division by zero gives null,
 * which the UI shows as blank, like IFERROR(...,"") in the source workbook.
 */
export type Scope = Record<string, unknown>;
type Node =
  | { t: 'num'; v: number }
  | { t: 'ref'; k: string }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'neg'; a: Node }
  | { t: 'fn'; n: string; args: Node[] };

const FUNCTIONS = new Set(['AVG', 'SUM', 'MIN', 'MAX', 'ROUND']);
const MAX_LENGTH = 500;
const MAX_DEPTH = 50;

function tokenize(src: string): string[] {
  if (src.length > MAX_LENGTH) throw new Error('Formula is too long');
  const out: string[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|([-+*/(),]))/y;
  let i = 0;
  while (i < src.length) {
    if (!src.slice(i).trim()) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`Unexpected character "${src.slice(i).trim()[0]}" in formula`);
    out.push((m[1] ?? m[2] ?? m[3])!);
    i = re.lastIndex;
  }
  return out;
}

export function parseFormula(src: string): Node {
  const tk = tokenize(src);
  let p = 0;
  let depth = 0;
  const expect = (s: string) => {
    if (tk[p] !== s) throw new Error(`Expected "${s}" in formula`);
    p++;
  };
  const expr = (): Node => {
    if (++depth > MAX_DEPTH) throw new Error('Formula is nested too deeply');
    let a = term();
    while (tk[p] === '+' || tk[p] === '-') a = { t: 'bin', op: tk[p++]!, a, b: term() };
    depth--;
    return a;
  };
  const term = (): Node => {
    let a = factor();
    while (tk[p] === '*' || tk[p] === '/') a = { t: 'bin', op: tk[p++]!, a, b: factor() };
    return a;
  };
  const factor = (): Node => {
    const t = tk[p];
    if (t === undefined) throw new Error('Formula ends unexpectedly');
    if (t === '-') {
      p++;
      return { t: 'neg', a: factor() };
    }
    if (t === '(') {
      p++;
      const n = expr();
      expect(')');
      return n;
    }
    if (/^\d/.test(t)) {
      p++;
      return { t: 'num', v: Number(t) };
    }
    if (/^[A-Za-z_]/.test(t)) {
      p++;
      if (tk[p] !== '(') return { t: 'ref', k: t };
      const n = t.toUpperCase();
      if (!FUNCTIONS.has(n)) throw new Error(`Unknown function ${t}`);
      p++;
      const args: Node[] = [expr()];
      while (tk[p] === ',') {
        p++;
        args.push(expr());
      }
      expect(')');
      return { t: 'fn', n, args };
    }
    throw new Error(`Unexpected "${t}" in formula`);
  };
  const root = expr();
  if (p !== tk.length) throw new Error(`Unexpected "${tk[p]}" in formula`);
  return root;
}

export function formulaRefs(src: string): string[] {
  const refs = new Set<string>();
  const walk = (n: Node): void => {
    if (n.t === 'ref') refs.add(n.k);
    else if (n.t === 'bin') { walk(n.a); walk(n.b); }
    else if (n.t === 'neg') walk(n.a);
    else if (n.t === 'fn') n.args.forEach(walk);
  };
  walk(parseFormula(src));
  return [...refs];
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function run(n: Node, get: (k: string) => number | null): number | null {
  switch (n.t) {
    case 'num': return n.v;
    case 'ref': return get(n.k);
    case 'neg': { const a = run(n.a, get); return a === null ? null : -a; }
    case 'bin': {
      const a = run(n.a, get);
      const b = run(n.b, get);
      if (a === null || b === null) return null;
      if (n.op === '+') return a + b;
      if (n.op === '-') return a - b;
      if (n.op === '*') return a * b;
      return b === 0 ? null : a / b;
    }
    case 'fn': {
      const xs = n.args.map((x) => run(x, get));
      if (n.n === 'ROUND') {
        const [v, d] = xs;
        return v == null ? null : roundTo(v, d ?? 0);
      }
      const ys = xs.filter((x): x is number => x !== null);
      if (!ys.length) return null;
      if (n.n === 'MIN') return Math.min(...ys);
      if (n.n === 'MAX') return Math.max(...ys);
      const s = ys.reduce((a, b) => a + b, 0);
      return n.n === 'SUM' ? s : s / ys.length;
    }
  }
}

export const roundTo = (v: number, d: number) => {
  const f = 10 ** d;
  return Math.round((v + Number.EPSILON * Math.sign(v)) * f) / f;
};

export interface FormulaField { key: string; type: string; formula?: string | null }

/** Returns a copy of the row in which every FORMULA field is recalculated. */
export function computeRow<T extends FormulaField>(fields: readonly T[], row: Scope, constants: Scope = {}): Scope {
  const out: Scope = { ...row };
  const formulas = new Map(fields.filter((f) => f.type === 'FORMULA' && f.formula).map((f) => [f.key, f.formula!]));
  const done = new Set<string>();
  const busy = new Set<string>();
  const get = (k: string): number | null => {
    const src = formulas.get(k);
    if (src !== undefined && !done.has(k)) {
      if (busy.has(k)) throw new Error(`Formula field "${k}" refers to itself`);
      busy.add(k);
      const v = run(parseFormula(src), get);
      out[k] = v === null ? null : roundTo(v, 6);
      busy.delete(k);
      done.add(k);
    }
    return k in constants ? num(constants[k]) : num(out[k]);
  };
  for (const k of formulas.keys()) get(k);
  return out;
}

/** Design-time check used when a template is saved. Returns readable problems. */
export function validateFormulas(fields: readonly FormulaField[], constants: string[] = ['VAT']): string[] {
  const errs: string[] = [];
  const keys = new Set([...fields.map((f) => f.key), ...constants]);
  for (const f of fields) {
    if (f.type !== 'FORMULA') continue;
    if (!f.formula) { errs.push(`${f.key}: formula is empty`); continue; }
    try {
      for (const r of formulaRefs(f.formula)) if (!keys.has(r)) errs.push(`${f.key}: unknown field "${r}"`);
    } catch (e) { errs.push(`${f.key}: ${(e as Error).message}`); }
  }
  if (!errs.length) {
    try { computeRow(fields, {}); } catch (e) { errs.push((e as Error).message); }
  }
  return errs;
}
