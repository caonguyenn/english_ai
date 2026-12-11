import {
  Bike, Bird, Briefcase, FlaskConical, HeartPulse, Leaf, MessageCircle, Newspaper, Plane, Users, UtensilsCrossed,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { PlaygroundTopic } from '../../types';

/**
 * Presentation data for playground topics, keyed by slug.
 * The API's description / difficulty_band are nullable and currently unseeded, so these
 * act as fallbacks; API values win when present.
 */
export const THEMES = ['Everyday life', 'The wider world', 'Ideas & issues', 'More topics'] as const;
export type Theme = (typeof THEMES)[number];

interface CatalogEntry {
  icon: LucideIcon;
  theme: Theme;
  blurb: string;
  band: number;
  starter: string;
}

const CATALOG: Record<string, CatalogEntry> = {
  'family-relationships': { icon: Users, theme: 'Everyday life', band: 4, blurb: 'The people closest to you — family habits, friendships and how they change.', starter: 'Who in your family are you most like, and how?' },
  'food-culture': { icon: UtensilsCrossed, theme: 'Everyday life', band: 4, blurb: 'Favourite dishes, eating out and the traditions behind what we cook.', starter: 'Describe a meal that reminds you of home.' },
  'health-wellbeing': { icon: HeartPulse, theme: 'Everyday life', band: 5, blurb: 'Sleep, exercise, stress and the routines that keep you well.', starter: 'What does a healthy week look like for you?' },
  'sports-hobbies': { icon: Bike, theme: 'Everyday life', band: 4, blurb: 'What you do for fun, and why it matters to you.', starter: 'Tell me about a hobby you picked up recently.' },
  'travel-places': { icon: Plane, theme: 'The wider world', band: 5, blurb: 'Trips you have taken, places you dream of and getting around.', starter: 'Where would you go tomorrow if you could?' },
  'nature-environment': { icon: Leaf, theme: 'The wider world', band: 6, blurb: 'Climate, cities and green spaces — and what we owe the planet.', starter: 'Should individuals or governments do more for the environment?' },
  'animals-wildlife': { icon: Bird, theme: 'The wider world', band: 5, blurb: 'Pets, wild animals and our place alongside them.', starter: 'Is it right to keep animals in zoos?' },
  'technology-science': { icon: FlaskConical, theme: 'Ideas & issues', band: 6, blurb: 'Gadgets, AI and discoveries that shape how we live.', starter: 'Which invention has changed your daily life the most?' },
  'current-events': { icon: Newspaper, theme: 'Ideas & issues', band: 7, blurb: 'Discuss the news, share opinions and back them up.', starter: 'What story in the news caught your attention this week?' },
  'work-career': { icon: Briefcase, theme: 'Ideas & issues', band: 6, blurb: 'Jobs, ambitions, interviews and the future of work.', starter: 'What would your ideal job look like in ten years?' },
};

export interface TopicView {
  topic: PlaygroundTopic;
  icon: LucideIcon;
  theme: Theme;
  blurb: string;
  band: number;
  minutes: number;
  starter: string;
}

export function viewOf(topic: PlaygroundTopic): TopicView {
  const c = CATALOG[topic.slug];
  const band = topic.difficulty_band ?? c?.band ?? 0;
  return {
    topic,
    icon: c?.icon ?? MessageCircle,
    theme: c?.theme ?? 'More topics',
    blurb: topic.description || c?.blurb || 'Open conversation — follow wherever it goes.',
    band,
    // shortcut: rough guide for a focused talk; replace with real session-length stats when available.
    minutes: band >= 6 ? 10 : band >= 5 ? 8 : 5,
    starter: c?.starter ?? 'What comes to mind first when you think about this topic?',
  };
}

/** 1–3 level meter derived from the band. */
export const levelOf = (band: number): 1 | 2 | 3 => (band >= 6 ? 3 : band >= 5 ? 2 : 1);
export const LEVEL_NAMES = { 1: 'Foundation', 2: 'Intermediate', 3: 'Advanced' } as const;

/** Same pick for everyone all day; prefers topics at or below the student's band. */
export function dailyPick(views: TopicView[], studentBand: number | null, date = new Date()): TopicView | undefined {
  const fitting = studentBand != null ? views.filter((v) => v.band <= studentBand) : [];
  const pool = fitting.length > 0 ? fitting : views;
  if (pool.length === 0) return undefined;
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  return pool[day % pool.length];
}
