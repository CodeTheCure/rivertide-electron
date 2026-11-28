/**
 * Free, key-less public quotes API used by the dashboard insight card.
 * DummyJSON allows browser/Electron origins, so no proxy or key is needed.
 * Any failure returns null and the card falls back to the local pool.
 *
 * The public feed mixes news, politics, jokes and trivia with famous quotes,
 * which reads badly in an encouragement card. Rather than keyword-guessing at
 * runtime, the feed is filtered against a hand-reviewed set of quote ids that
 * are actual "keep going" lines — perseverance, effort, courage, patience.
 * Those ids are stable in this dataset; anything that no longer matches its
 * expected shape is dropped, and the local pool covers the gap.
 */
const QUOTE_LIST_ENDPOINT = 'https://dummyjson.com/quotes?limit=0&select=quote,author';
const TIMEOUT_MS = 8000;
const MAX_LENGTH = 220;

/** Hand-reviewed ids: endurance, effort, courage, patience — nothing else. */
const CURATED_IDS = new Set<number>([
  11, 22, 44, 53, 77, 119, 141, 191, 206, 219, 239, 249, 296, 330, 346, 359,
  367, 410, 413, 435, 453, 465, 468, 472, 480, 513, 517, 530, 535, 578, 589,
  598, 600, 619, 640, 660, 713, 726, 774, 781, 792, 819, 823, 838, 889, 912,
  937, 1048, 1073, 1091, 1124, 1129, 1154, 1186, 1231, 1253, 1329, 1393, 1401,
  1407,
]);

export interface RemoteQuote {
  text: string;
  attribution?: string;
}

interface DummyJsonQuote {
  id?: unknown;
  quote?: unknown;
  author?: unknown;
}

interface DummyJsonList {
  quotes?: unknown;
}

/** Session cache: the feed is fetched once, filtered, then reused. */
let pool: RemoteQuote[] | null = null;
let inflight: Promise<RemoteQuote[]> | null = null;
let lastShown = '';

function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function toQuote(raw: DummyJsonQuote): RemoteQuote | null {
  if (typeof raw.quote !== 'string') return null;
  const text = cleanText(raw.quote);
  if (text.length < 20 || text.length > MAX_LENGTH) return null;
  const author = typeof raw.author === 'string' ? raw.author.trim().slice(0, 80) : '';
  return { text, attribution: author || undefined };
}

async function loadPool(): Promise<RemoteQuote[]> {
  if (pool) return pool;
  if (inflight) return inflight;

  inflight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(QUOTE_LIST_ENDPOINT, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as DummyJsonList;
      const rows = Array.isArray(data.quotes) ? (data.quotes as DummyJsonQuote[]) : [];

      const seen = new Set<string>();
      const picked: RemoteQuote[] = [];
      for (const row of rows) {
        if (typeof row.id !== 'number' || !CURATED_IDS.has(row.id)) continue;
        const quote = toQuote(row);
        if (!quote || seen.has(quote.text)) continue;
        seen.add(quote.text);
        picked.push(quote);
      }

      if (picked.length > 0) pool = picked;
      return picked;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
      inflight = null;
    }
  })();

  return inflight;
}

/** Returns a random curated quote, avoiding an immediate repeat. */
export async function fetchRandomQuote(): Promise<RemoteQuote | null> {
  const quotes = await loadPool();
  if (quotes.length === 0) return null;

  const fresh = quotes.length > 1 ? quotes.filter((q) => q.text !== lastShown) : quotes;
  const quote = fresh[Math.floor(Math.random() * fresh.length)] ?? quotes[0];
  lastShown = quote.text;
  return quote;
}
