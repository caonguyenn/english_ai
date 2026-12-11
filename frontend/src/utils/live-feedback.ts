/**
 * In-session feedback computed only from the student's own transcript (no live scoring API exists).
 * Grammar/pronunciation are scored after the session by the analysis pipeline.
 */
export type FeedbackTone = 'good' | 'tip' | 'neutral';
export interface FeedbackRow { skill: 'Fluency' | 'Vocabulary' | 'Grammar' | 'Pronunciation'; status: string; tone: FeedbackTone }

const tokens = (text: string) => text.toLowerCase().match(/[a-z']+/g) ?? [];

export function usedTargetWords(targets: string[], userTexts: string[]): Set<string> {
  const said = new Set(userTexts.flatMap(tokens));
  return new Set(targets.filter((w) => tokens(w).every((t) => said.has(t))));
}

export function liveFeedback(userTexts: string[], targets: string[] = []) {
  const turns = userTexts.filter((t) => tokens(t).length > 0);
  const words = turns.flatMap(tokens);
  const avg = turns.length ? words.length / turns.length : 0;
  const recent = words.slice(-60);
  const variety = recent.length ? new Set(recent).size / recent.length : 0;

  const fluency: FeedbackRow = turns.length === 0 ? { skill: 'Fluency', status: 'Say hello to start', tone: 'neutral' }
    : avg >= 12 ? { skill: 'Fluency', status: 'Good', tone: 'good' }
      : avg >= 6 ? { skill: 'Fluency', status: 'Keep going', tone: 'neutral' }
        : { skill: 'Fluency', status: 'Try longer answers', tone: 'tip' };
  const vocabulary: FeedbackRow = words.length < 15 ? { skill: 'Vocabulary', status: 'Warming up', tone: 'neutral' }
    : variety >= 0.55 ? { skill: 'Vocabulary', status: 'Good range', tone: 'good' }
      : { skill: 'Vocabulary', status: 'Try more variety', tone: 'tip' };
  const rows: FeedbackRow[] = [
    fluency, vocabulary,
    { skill: 'Grammar', status: 'After session', tone: 'neutral' },
    { skill: 'Pronunciation', status: 'Coming soon', tone: 'neutral' },
  ];

  const used = usedTargetWords(targets, userTexts);
  const pending = targets.filter((w) => !used.has(w));
  const takeaway = pending.length > 0 ? `Try using: ${pending.slice(0, 3).join(', ')}.`
    : vocabulary.tone === 'tip' ? 'Swap repeated words for more descriptive ones (e.g. scenic, relaxing, refreshing).'
      : fluency.tone === 'tip' ? 'Add a reason or an example to each answer — aim for two or three sentences.'
        : 'Nice flow — ask your coach a question back to keep the conversation going.';

  return { rows, turns: turns.length, words: words.length, used, takeaway };
}
