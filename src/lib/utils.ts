/**
 * Minimal class-name joiner (shadcn's `cn`, without pulling in clsx +
 * tailwind-merge — this project has no shadcn/CLI and only needs conditional
 * string composition).
 *
 * Accepts strings, numbers, arrays, and plain objects of `{ cls: condition }`.
 */
export type ClassValue =
  | string
  | number
  | null
  | undefined
  | false
  | ClassValue[]
  | { [key: string]: unknown };

export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];

  const walk = (v: ClassValue) => {
    if (!v && v !== 0) return;
    if (typeof v === 'string' || typeof v === 'number') {
      const s = String(v).trim();
      if (s) out.push(s);
      return;
    }
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (typeof v === 'object') {
      for (const [k, cond] of Object.entries(v)) {
        if (cond) out.push(k);
      }
    }
  };

  inputs.forEach(walk);
  return out.join(' ');
}