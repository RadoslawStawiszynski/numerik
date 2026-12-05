import {
  create,
  parseDependencies,
  derivativeDependencies,
  simplifyDependencies,
  evaluateDependencies,
  compileDependencies,
  sinDependencies, cosDependencies, tanDependencies, asinDependencies, acosDependencies,
  atanDependencies, atan2Dependencies, sinhDependencies, coshDependencies, tanhDependencies,
  expDependencies, logDependencies, log10Dependencies, log2Dependencies, sqrtDependencies,
  cbrtDependencies, absDependencies, signDependencies, floorDependencies, ceilDependencies,
  roundDependencies, powDependencies, minDependencies, maxDependencies,
  addDependencies, subtractDependencies, multiplyDependencies, divideDependencies,
  unaryMinusDependencies, unaryPlusDependencies, modDependencies, hypotDependencies,
  piDependencies, eDependencies, numberDependencies,
} from 'mathjs';
import type { MathNode } from 'mathjs';

const math = create(
  {
    parseDependencies, derivativeDependencies, simplifyDependencies, evaluateDependencies,
    compileDependencies,
    sinDependencies, cosDependencies, tanDependencies, asinDependencies, acosDependencies,
    atanDependencies, atan2Dependencies, sinhDependencies, coshDependencies, tanhDependencies,
    expDependencies, logDependencies, log10Dependencies, log2Dependencies, sqrtDependencies,
    cbrtDependencies, absDependencies, signDependencies, floorDependencies, ceilDependencies,
    roundDependencies, powDependencies, minDependencies, maxDependencies,
    addDependencies, subtractDependencies, multiplyDependencies, divideDependencies,
    unaryMinusDependencies, unaryPlusDependencies, modDependencies, hypotDependencies,
    piDependencies, eDependencies, numberDependencies,
  } as never,
  // predictable: sqrt(-1) -> NaN instead of a complex number
  { predictable: true, number: 'number' },
);

/** Functions available to the user (everything else is rejected before compilation). */
const ALLOWED_FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'exp', 'log',
  'ln', 'log10', 'lg', 'log2', 'sqrt', 'cbrt', 'abs', 'sign', 'sgn', 'floor', 'ceil', 'round',
  'pow', 'min', 'max', 'mod', 'hypot',
]);
const ALLOWED_CONSTANTS = new Set(['pi', 'PI', 'e', 'E']);
/** User-facing aliases rewritten to mathjs names. */
const ALIASES: Record<string, string> = { ln: 'log', lg: 'log10', sgn: 'sign', arctan: 'atan' };
const MAX_LENGTH = 200;

export class ParseError extends Error {}

export interface ParsedFunction {
  /** Canonical source text. */
  source: string;
  /** Evaluates f(x); returns NaN where undefined. */
  f: (x: number) => number;
  /** Symbolic derivative, if mathjs could produce one. */
  derivative: ((x: number) => number) | null;
  /** LaTeX of f and (when available) of f'. */
  tex: string;
  derivativeTex: string | null;
}

function validate(node: MathNode): void {
  node.traverse((n: MathNode, _path: string, parent: MathNode | null) => {
    switch (n.type) {
      case 'ConstantNode': {
        const v = (n as unknown as { value: unknown }).value;
        if (typeof v !== 'number') throw new ParseError('Only numeric constants are allowed');
        break;
      }
      case 'SymbolNode': {
        const name = (n as unknown as { name: string }).name;
        const isCallee =
          parent?.type === 'FunctionNode' &&
          (parent as unknown as { fn: MathNode }).fn === n;
        if (isCallee) {
          if (!ALLOWED_FUNCTIONS.has(name)) throw new ParseError(`Unknown function: ${name}`);
        } else if (name !== 'x' && !ALLOWED_CONSTANTS.has(name)) {
          throw new ParseError(`Unknown symbol: ${name}`);
        }
        break;
      }
      case 'OperatorNode':
      case 'ParenthesisNode':
      case 'FunctionNode':
        break;
      default:
        throw new ParseError(`Unsupported expression element: ${n.type}`);
    }
  });
}

function rewriteAliases(node: MathNode): MathNode {
  return node.transform((n: MathNode) => {
    if (n.type === 'SymbolNode') {
      const s = n as unknown as { name: string };
      const alias = ALIASES[s.name];
      if (alias) return new math.SymbolNode(alias);
      if (s.name === 'PI') return new math.SymbolNode('pi');
      if (s.name === 'E') return new math.SymbolNode('e');
    }
    return n;
  });
}

function toNumberFn(node: MathNode): (x: number) => number {
  const code = node.compile();
  const scope: { x: number } = { x: 0 };
  return (x: number) => {
    scope.x = x;
    try {
      const v: unknown = code.evaluate(scope);
      return typeof v === 'number' ? v : NaN;
    } catch {
      return NaN;
    }
  };
}

function safeTex(node: MathNode): string {
  try {
    return node.toTex({ parenthesis: 'auto' });
  } catch {
    return node.toString();
  }
}

/**
 * Symbolic derivative via mathjs, cross-checked against central differences because
 * functions such as abs/sign/floor yield misleading symbolic derivatives.
 */
function symbolicDerivative(node: MathNode, f: (x: number) => number): { fn: (x: number) => number; tex: string } | null {
  let fn: (x: number) => number;
  let tex: string;
  try {
    const d = math.derivative(node, 'x') as MathNode;
    fn = toNumberFn(d);
    tex = safeTex(d);
  } catch {
    return null;
  }
  for (const x0 of [0.37, 1.21, -0.83]) {
    if (!Number.isFinite(f(x0))) continue;
    const h = 1e-5;
    const num = (f(x0 + h) - f(x0 - h)) / (2 * h);
    const sym = fn(x0);
    if (Number.isFinite(num) && Number.isFinite(sym) && Math.abs(num - sym) > 1e-3 * (1 + Math.abs(num))) return null;
  }
  return { fn, tex };
}

/** Parses a user-typed expression in x. Throws ParseError with a readable message. */
export function parseFunction(input: string): ParsedFunction {
  const source = input.trim();
  if (!source) throw new ParseError('Empty expression');
  if (source.length > MAX_LENGTH) throw new ParseError('Expression too long');
  let node: MathNode;
  try {
    // decimal comma is common in Polish input
    node = math.parse(source.replace(/(\d),(\d)/g, '$1.$2'));
  } catch (err) {
    throw new ParseError(err instanceof Error ? err.message : 'Syntax error');
  }
  validate(node);
  node = rewriteAliases(node);
  const f = toNumberFn(node);
  // sanity check: must be evaluable at all (catches e.g. wrong arity)
  try {
    node.compile().evaluate({ x: 1 });
  } catch (err) {
    throw new ParseError(err instanceof Error ? err.message : 'Cannot evaluate');
  }

  const sym = symbolicDerivative(node, f);
  return { source, f, derivative: sym?.fn ?? null, tex: safeTex(node), derivativeTex: sym?.tex ?? null };
}

export function tryParse(input: string): { ok: true; fn: ParsedFunction } | { ok: false; error: string } {
  try {
    return { ok: true, fn: parseFunction(input) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
