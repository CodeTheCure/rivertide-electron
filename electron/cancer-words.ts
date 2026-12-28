/**
 * Helps local Whisper with cancer medicine names.
 * Pure functions, no Electron imports, so tests and the word test can use them.
 */

/** Generic names only. Spelling matters, these are written into people's notes. */
export const CANCER_WORDS: readonly string[] = [
  // chemotherapy
  'bendamustine', 'bleomycin', 'cabazitaxel', 'capecitabine', 'carboplatin', 'carfilzomib', 'chlorambucil',
  'cisplatin', 'cyclophosphamide', 'cytarabine', 'dacarbazine', 'daunorubicin', 'docetaxel', 'doxorubicin',
  'epirubicin', 'eribulin', 'etoposide', 'fludarabine', 'fluorouracil', 'gemcitabine', 'idarubicin',
  'ifosfamide', 'irinotecan', 'melphalan', 'mercaptopurine', 'methotrexate', 'mitomycin', 'mitoxantrone',
  'oxaliplatin', 'paclitaxel', 'pemetrexed', 'temozolomide', 'topotecan', 'trabectedin', 'vinblastine',
  'vincristine', 'vinorelbine',
  // antibodies and immunotherapy
  'atezolizumab', 'bevacizumab', 'blinatumomab', 'brentuximab', 'cemiplimab', 'cetuximab', 'daratumumab',
  'durvalumab', 'ipilimumab', 'nivolumab', 'obinutuzumab', 'panitumumab', 'pembrolizumab', 'pertuzumab',
  'ramucirumab', 'rituximab', 'trastuzumab',
  // targeted and hormone treatment
  'abemaciclib', 'abiraterone', 'afatinib', 'alectinib', 'anastrozole', 'apalutamide', 'axitinib',
  'bicalutamide', 'bortezomib', 'cabozantinib', 'crizotinib', 'dabrafenib', 'dasatinib', 'enzalutamide',
  'erlotinib', 'everolimus', 'exemestane', 'fulvestrant', 'gefitinib', 'goserelin', 'ibrutinib', 'imatinib',
  'lapatinib', 'lenalidomide', 'lenvatinib', 'letrozole', 'leuprolide', 'neratinib', 'nilotinib', 'niraparib',
  'olaparib', 'osimertinib', 'palbociclib', 'pazopanib', 'pomalidomide', 'regorafenib', 'ribociclib',
  'rucaparib', 'ruxolitinib', 'sorafenib', 'sunitinib', 'tamoxifen', 'thalidomide', 'trametinib', 'tucatinib',
  'vemurafenib', 'venetoclax', 'zanubrutinib',
  // side effects and support
  'aprepitant', 'dexamethasone', 'denosumab', 'filgrastim', 'granisetron', 'leucovorin', 'lorazepam',
  'metoclopramide', 'olanzapine', 'ondansetron', 'palonosetron', 'pegfilgrastim', 'prochlorperazine',
  'zoledronic acid',
  // words from appointments
  'lymphedema', 'metastasis', 'mucositis', 'neutropenia', 'thrombocytopenia',
];

/** Whisper reads about 224 tokens of prompt. Medicine names cost many tokens each. */
const PROMPT_MAX_CHARS = 400;

/**
 * The user's own words, newest first, as text for Whisper's `--prompt`.
 * Whisper copies the style of the prompt. A bare list made it drop "no", "like" and repeats
 * from real speech, so the words sit inside a sentence that sounds like someone talking.
 * That sentence turns simplified Chinese into traditional, so Chinese speakers get the bare list.
 */
export function buildSpeechPrompt(words: readonly string[], chinese = false): string {
  const seen = new Set<string>();
  const kept: string[] = [];
  let length = 0;
  for (const word of [...words].reverse()) {
    const clean = word.replace(/\s+/g, ' ').trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    if (length + clean.length + 2 > PROMPT_MAX_CHARS) break;
    seen.add(clean.toLowerCase());
    kept.push(clean);
    length += clean.length + 2;
  }
  if (kept.length === 0) return '';
  const list = kept.join(', ');
  if (chinese || /[\u4e00-\u9fff]/.test(list)) return `${list}.`;
  return `Yeah, so I'm, um, I'm on ${list}. And, like, you know, it's, it's been okay, I mean.`;
}

/** Folds spellings that sound alike, so "Phil Grastim" and "filgrastim" compare as equal. */
export function soundKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f').replace(/th/g, 't').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/w/g, 'v').replace(/y/g, 'i')
    .replace(/(?<=[a-z])h/g, '').replace(/(.)\1+/g, '$1');
}

const isVowel = (ch: string) => 'aeiou'.includes(ch);

/** Edit distance where swapping one vowel for another costs half. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = a[i - 1] === b[j - 1] ? 0 : isVowel(a[i - 1]) && isVowel(b[j - 1]) ? 0.5 : 1;
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + swap);
    }
    row = next;
  }
  return row[b.length];
}

export interface FixOptions {
  /** How alike one word must sound, 0 to 1. */
  one: number;
  /** The same for two or three words heard in place of one. */
  split: number;
  /** How far ahead of the next closest word it must be. */
  margin: number;
}

export const FIX_DEFAULTS: FixOptions = { one: 0.85, split: 0.85, margin: 0.1 };
const MIN_KEY = 7;
/** Never part of a medicine name that was heard as several words. */
const SMALL_WORDS = new Set(('a an and are as at be but by can do for from had has have he her him his i if in is it its me my no not of on or '
  + 'our out she so some that the their them then they this to up us was we were what when will with you your').split(' '));

const KNOWN = CANCER_WORDS.map((word) => ({ word, key: soundKey(word) })).filter((entry) => entry.key.length >= MIN_KEY);
const EXACT = new Set(CANCER_WORDS);

export interface WordFix { heard: string; word: string }

/**
 * Corrects near misses of the words above. Leaves the text alone when two known
 * words are close, since a wrong medicine is worse than a misspelled one.
 */
export function fixNearMisses(
  text: string,
  options: FixOptions = FIX_DEFAULTS,
): { text: string; fixes: WordFix[] } {
  const tokens = [...text.matchAll(/[A-Za-z][A-Za-z'’-]*/g)].map((m) => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }));
  const fixes: (WordFix & { start: number; end: number })[] = [];

  for (let i = 0; i < tokens.length; i++) {
    let best: { word: string; score: number; size: number } | null = null;
    for (let size = 1; size <= 3 && i + size <= tokens.length; size++) {
      const last = tokens[i + size - 1];
      if (size > 1 && !/^[ -]$/.test(text.slice(tokens[i + size - 2].end, last.start))) break;
      const heard = text.slice(tokens[i].start, last.end);
      if (EXACT.has(last.text.toLowerCase()) || EXACT.has(heard.toLowerCase())) { best = null; break; }
      const key = soundKey(heard);
      if (key.length < MIN_KEY - 1) continue;
      if (size > 1 && tokens.slice(i, i + size).some((t) => SMALL_WORDS.has(t.text.toLowerCase()))) continue;
      let top = { word: '', score: 0 };
      let second = 0;
      for (const entry of KNOWN) {
        const longest = Math.max(key.length, entry.key.length);
        if (Math.abs(key.length - entry.key.length) / longest > 0.35) continue;
        const score = 1 - distance(key, entry.key) / longest;
        if (score > top.score) { second = top.score; top = { word: entry.word, score }; }
        else if (score > second) second = score;
      }
      const needed = size === 1 ? options.one : options.split;
      // A different first sound is usually a different medicine, like clonazepam and lorazepam.
      if (top.score >= needed && soundKey(top.word)[0] === key[0] && top.score - second >= options.margin && (!best || top.score > best.score)) {
        best = { ...top, size };
      }
    }
    if (!best) continue;
    const start = tokens[i].start;
    const end = tokens[i + best.size - 1].end;
    fixes.push({ heard: text.slice(start, end), word: best.word, start, end });
    i += best.size - 1;
  }

  let out = text;
  for (const fix of [...fixes].reverse()) out = out.slice(0, fix.start) + fix.word + out.slice(fix.end);
  return { text: out, fixes: fixes.map(({ heard, word }) => ({ heard, word })) };
}
