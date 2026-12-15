/**
 * Minimal, sandboxed expression compiler for panel model files.
 *
 * Panel JSON files come from third parties, so formulas are NEVER passed to eval / new Function.
 * The compiler accepts only: numbers, whitelisted variable names, + - * / ^, comparisons,
 * && || !, parentheses and a fixed list of math functions. There are no loops, no property
 * access, no strings and no way to reach globals. Expression length, nesting and node count are
 * capped so every expression finishes in bounded time.
 *
 * Trigonometric functions work in DEGREES (sin, cos, tan take degrees; asin, acos, atan, atan2
 * return degrees), which is the natural unit for tilt / azimuth / incidence angles.
 */

export type CompiledExpr = (env: Float64Array) => number;

export const MAX_EXPR_LENGTH = 600;
const MAX_NODES = 400;
const MAX_DEPTH = 40;
const MAX_TABLE_POINTS = 64;

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

type Tok =
  | { k: 'num'; v: number }
  | { k: 'id'; v: string }
  | { k: 'op'; v: string }
  | { k: 'end' };

export class ExprError extends Error {}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    const numMatch = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
    if (numMatch) {
      out.push({ k: 'num', v: Number(numMatch[0]) });
      i += numMatch[0].length;
      continue;
    }
    const idMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (idMatch) {
      out.push({ k: 'id', v: idMatch[0] });
      i += idMatch[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) {
      out.push({ k: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/^(),[]<>!'.includes(c)) {
      out.push({ k: 'op', v: c });
      i++;
      continue;
    }
    throw new ExprError(`Unexpected character "${c}"`);
  }
  out.push({ k: 'end' });
  return out;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

interface FnDef {
  arity: number;
  fn: (...a: number[]) => number;
}

const FUNCTIONS: Record<string, FnDef> = {
  sin: { arity: 1, fn: (x) => Math.sin(x * DEG2RAD) },
  cos: { arity: 1, fn: (x) => Math.cos(x * DEG2RAD) },
  tan: { arity: 1, fn: (x) => Math.tan(x * DEG2RAD) },
  asin: { arity: 1, fn: (x) => Math.asin(clamp(x, -1, 1)) * RAD2DEG },
  acos: { arity: 1, fn: (x) => Math.acos(clamp(x, -1, 1)) * RAD2DEG },
  atan: { arity: 1, fn: (x) => Math.atan(x) * RAD2DEG },
  atan2: { arity: 2, fn: (y, x) => Math.atan2(y, x) * RAD2DEG },
  abs: { arity: 1, fn: Math.abs },
  sqrt: { arity: 1, fn: (x) => Math.sqrt(Math.max(0, x)) },
  exp: { arity: 1, fn: (x) => Math.exp(clamp(x, -50, 50)) },
  log: { arity: 1, fn: (x) => Math.log(Math.max(1e-12, x)) },
  pow: { arity: 2, fn: (a, b) => Math.pow(a, b) },
  min: { arity: 2, fn: Math.min },
  max: { arity: 2, fn: Math.max },
  clamp: { arity: 3, fn: clamp },
};

/** Names that cannot be used as variables / parameters. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  ...Object.keys(FUNCTIONS),
  'interp',
  'if',
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

/**
 * @param src       expression text
 * @param slots     variable name -> slot index in the env array. ONLY these names are accepted.
 */
export function compileExpression(src: string, slots: ReadonlyMap<string, number>): CompiledExpr {
  if (typeof src !== 'string') throw new ExprError('Expression must be a string');
  if (src.length === 0) throw new ExprError('Expression is empty');
  if (src.length > MAX_EXPR_LENGTH) throw new ExprError(`Expression longer than ${MAX_EXPR_LENGTH}`);

  const toks = tokenize(src);
  let pos = 0;
  let nodes = 0;
  let depth = 0;

  const peek = () => toks[pos];
  const isOp = (v: string) => {
    const t = toks[pos];
    return t.k === 'op' && t.v === v;
  };
  const eatOp = (v: string) => {
    if (!isOp(v)) throw new ExprError(`Expected "${v}"`);
    pos++;
  };
  const node = () => {
    if (++nodes > MAX_NODES) throw new ExprError('Expression too complex');
  };
  const enter = () => {
    if (++depth > MAX_DEPTH) throw new ExprError('Expression nested too deeply');
  };
  const leave = () => {
    depth--;
  };

  const parseOr = (): CompiledExpr => {
    let left = parseAnd();
    while (isOp('||')) {
      pos++;
      const l = left;
      const r = parseAnd();
      node();
      left = (e) => (l(e) !== 0 || r(e) !== 0 ? 1 : 0);
    }
    return left;
  };
  const parseAnd = (): CompiledExpr => {
    let left = parseCmp();
    while (isOp('&&')) {
      pos++;
      const l = left;
      const r = parseCmp();
      node();
      left = (e) => (l(e) !== 0 && r(e) !== 0 ? 1 : 0);
    }
    return left;
  };
  const parseCmp = (): CompiledExpr => {
    let left = parseAdd();
    for (;;) {
      const t = peek();
      if (t.k !== 'op' || !['<', '>', '<=', '>=', '==', '!='].includes(t.v)) break;
      pos++;
      const l = left;
      const r = parseAdd();
      node();
      switch (t.v) {
        case '<':
          left = (e) => (l(e) < r(e) ? 1 : 0);
          break;
        case '>':
          left = (e) => (l(e) > r(e) ? 1 : 0);
          break;
        case '<=':
          left = (e) => (l(e) <= r(e) ? 1 : 0);
          break;
        case '>=':
          left = (e) => (l(e) >= r(e) ? 1 : 0);
          break;
        case '==':
          left = (e) => (l(e) === r(e) ? 1 : 0);
          break;
        default:
          left = (e) => (l(e) !== r(e) ? 1 : 0);
      }
    }
    return left;
  };
  const parseAdd = (): CompiledExpr => {
    let left = parseMul();
    while (isOp('+') || isOp('-')) {
      const plus = isOp('+');
      pos++;
      const l = left;
      const r = parseMul();
      node();
      left = plus ? (e) => l(e) + r(e) : (e) => l(e) - r(e);
    }
    return left;
  };
  const parseMul = (): CompiledExpr => {
    let left = parseUnary();
    while (isOp('*') || isOp('/')) {
      const mul = isOp('*');
      pos++;
      const l = left;
      const r = parseUnary();
      node();
      left = mul ? (e) => l(e) * r(e) : (e) => l(e) / r(e);
    }
    return left;
  };
  const parseUnary = (): CompiledExpr => {
    enter();
    try {
      if (isOp('-')) {
        pos++;
        const x = parseUnary();
        node();
        return (e) => -x(e);
      }
      if (isOp('+')) {
        pos++;
        return parseUnary();
      }
      if (isOp('!')) {
        pos++;
        const x = parseUnary();
        node();
        return (e) => (x(e) === 0 ? 1 : 0);
      }
      return parsePow();
    } finally {
      leave();
    }
  };
  const parsePow = (): CompiledExpr => {
    const base = parsePrimary();
    if (isOp('^')) {
      pos++;
      const exp = parseUnary(); // right associative, allows 2^-1
      node();
      return (e) => Math.pow(base(e), exp(e));
    }
    return base;
  };

  /** Numeric literal array: [1, 2.5, -3]. Used only as interp() table arguments. */
  const parseNumberTable = (): number[] => {
    eatOp('[');
    const vals: number[] = [];
    for (;;) {
      let sign = 1;
      if (isOp('-')) {
        sign = -1;
        pos++;
      }
      const t = peek();
      if (t.k !== 'num') throw new ExprError('Tables may contain only numbers');
      pos++;
      vals.push(sign * t.v);
      if (vals.length > MAX_TABLE_POINTS) throw new ExprError('Table too long');
      if (isOp(',')) {
        pos++;
        continue;
      }
      break;
    }
    eatOp(']');
    return vals;
  };

  const parsePrimary = (): CompiledExpr => {
    const t = peek();
    if (t.k === 'num') {
      pos++;
      node();
      const v = t.v;
      return () => v;
    }
    if (t.k === 'op' && t.v === '(') {
      pos++;
      enter();
      const inner = parseOr();
      leave();
      eatOp(')');
      return inner;
    }
    if (t.k === 'id') {
      pos++;
      const name = t.v;
      if (isOp('(')) {
        pos++;
        node();
        if (name === 'interp') {
          const x = parseOr();
          eatOp(',');
          const xs = parseNumberTable();
          eatOp(',');
          const ys = parseNumberTable();
          eatOp(')');
          if (xs.length !== ys.length || xs.length < 2) {
            throw new ExprError('interp tables must have equal length (>= 2)');
          }
          for (let i = 1; i < xs.length; i++) {
            if (!(xs[i] > xs[i - 1])) throw new ExprError('interp x table must be increasing');
          }
          const n = xs.length;
          return (e) => {
            const v = x(e);
            if (!(v > xs[0])) return ys[0];
            if (v >= xs[n - 1]) return ys[n - 1];
            let i = 1;
            while (i < n - 1 && v > xs[i]) i++;
            const f = (v - xs[i - 1]) / (xs[i] - xs[i - 1]);
            return ys[i - 1] + f * (ys[i] - ys[i - 1]);
          };
        }
        if (name === 'if') {
          const c = parseOr();
          eatOp(',');
          const a = parseOr();
          eatOp(',');
          const b = parseOr();
          eatOp(')');
          return (e) => (c(e) !== 0 ? a(e) : b(e));
        }
        const def = Object.prototype.hasOwnProperty.call(FUNCTIONS, name) ? FUNCTIONS[name] : null;
        if (!def) throw new ExprError(`Unknown function "${name}"`);
        const args: CompiledExpr[] = [];
        if (!isOp(')')) {
          for (;;) {
            args.push(parseOr());
            if (isOp(',')) {
              pos++;
              continue;
            }
            break;
          }
        }
        eatOp(')');
        if (args.length !== def.arity) {
          throw new ExprError(`${name}() takes ${def.arity} argument(s)`);
        }
        const fn = def.fn;
        if (args.length === 1) {
          const [a] = args;
          return (e) => fn(a(e));
        }
        if (args.length === 2) {
          const [a, b] = args;
          return (e) => fn(a(e), b(e));
        }
        const [a, b, c] = args;
        return (e) => fn(a(e), b(e), c(e));
      }
      if (!slots.has(name)) throw new ExprError(`Unknown variable "${name}"`);
      const idx = slots.get(name) as number;
      node();
      return (e) => e[idx];
    }
    throw new ExprError('Unexpected end of expression');
  };

  const root = parseOr();
  if (peek().k !== 'end') throw new ExprError('Unexpected trailing input');
  return root;
}
