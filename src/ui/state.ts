export type Route = 'int' | 'roots';

export interface Parsed {
  route: Route;
  params: URLSearchParams;
}

/** Hash format: `#/int?f=sin(x)&a=0` — works on GitHub Pages without server rewrites. */
export function parseHash(hash: string): Parsed {
  const h = hash.replace(/^#\/?/, '');
  const [path = '', query = ''] = h.split('?', 2);
  const route: Route = path === 'roots' ? 'roots' : 'int';
  return { route, params: new URLSearchParams(query) };
}

export function buildHash(route: Route, params: URLSearchParams): string {
  const q = params.toString();
  return `#/${route}${q ? `?${q}` : ''}`;
}

export function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : fallback;
}

export function pickInt(value: string | null, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
