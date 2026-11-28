/**
 * Local insight pool for the dashboard card.
 *
 * Remote quotes come from a free public quotes API at runtime; this list is the
 * offline fallback and the instant first render, so the card is never empty.
 *
 * Keep the tone narrow: short lines about endurance, effort and keeping going.
 * No trivia, no general quotes — those read oddly next to a remote quote.
 */
export interface Insight {
  id: string;
  text: string;
  attribution?: string;
}

export const INSIGHTS: Insight[] = [
  { id: 'next-sentence', text: "You don't need a perfect day. You need a next sentence." },
  { id: 'first-draft', text: 'Your first draft is allowed to be a first draft.' },
  { id: 'small-steady', text: 'Small and steady beats big and someday.' },
  { id: 'start-before-ready', text: 'Start before you feel ready. Clarity tends to arrive mid-sentence.' },
  { id: 'ordinary-repetition', text: 'Progress hides in the ordinary repetitions.' },
  { id: 'fix-later', text: 'Speak it once, fix it later — momentum writes better than hesitation.' },
  { id: 'pace-of-kindness', text: 'The voice you use with yourself sets the pace of everything else.' },
  { id: 'breath-first', text: 'If the sentence is heavy, take one slow breath before you carry it.' },
  { id: 'today-counts', text: "Today's effort doesn't have to be impressive. It just has to count." },
  { id: 'keep-showing-up', text: 'Showing up on the hard days is what makes the easy ones look easy.' },
  { id: 'unfinished', text: 'Unfinished is not failed. Unfinished is still in motion.' },
  { id: 'slow-counts', text: 'Slow progress is still progress. Keep the pen moving.' },
  { id: 'rough-day', text: 'A rough day is a rough day — not proof that you cannot do this.' },
  { id: 'one-more', text: 'When you want to stop, try one more sentence. Then decide.' },
  {
    id: 'spacing-effect',
    text: 'Ten minutes a day beats one long session. Spacing practice out is one of the most reliable ways to make a skill stick.',
  },
  { id: 'carry-the-thread', text: 'You do not have to feel strong to carry the thread forward.' },
];
