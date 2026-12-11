import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { gsap } from 'gsap';
import { api, getStreak, getAchievements, getVocabulary, getStudentProfile } from '../services/api';
import { useAuthStore } from '../store/authStore';
import AppShell from '../components/layout/AppShell';
import { AchievementsGrid } from '../components/gamification/AchievementsGrid';
import { RecommendedPractice } from '../components/dashboard/RecommendedPractice';
import { ContinueLearningHero } from '../components/dashboard/ContinueLearningHero';
import { TodayGoal } from '../components/dashboard/TodayGoal';
import { SkillProgressList } from '../components/dashboard/SkillProgressList';
import { RecentActivityList } from '../components/dashboard/RecentActivityList';
import { VocabularyGrowthWidget } from '../components/vocab/VocabularyGrowthWidget';
import type {
  ModuleWithProgress, SessionResponse, Streak, Achievement, VocabularyWord, LearningProfile,
} from '../types';

interface ProgressResponse {
  xp_total: number;
  weak_areas: string[];
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function Dashboard() {
  const profile = useAuthStore((s) => s.profile);
  const containerRef = useRef<HTMLDivElement>(null);
  const sid = profile?.id;

  const { data: modulesData, isLoading: modLoading } = useQuery<ModuleWithProgress[]>({
    queryKey: ['modules'],
    queryFn: async () => (await api.get<ModuleWithProgress[]>('/modules')).data,
    enabled: !!profile,
    staleTime: 5 * 60 * 1000,
  });

  const { data: history, isLoading: histLoading } = useQuery<SessionResponse[]>({
    queryKey: ['history', sid],
    queryFn: async () => (await api.get<SessionResponse[]>(`/students/${sid}/history`)).data,
    enabled: !!sid,
  });

  const { data: progress } = useQuery<ProgressResponse>({
    queryKey: ['progress', sid],
    queryFn: async () => (await api.get<ProgressResponse>(`/students/${sid}/progress`)).data,
    enabled: !!sid,
  });

  const { data: learning } = useQuery<LearningProfile>({
    queryKey: ['learning-profile', sid],
    queryFn: () => getStudentProfile(sid!) as Promise<LearningProfile>,
    enabled: !!sid,
  });

  const { data: streak } = useQuery<Streak>({
    queryKey: ['streak', sid],
    queryFn: () => getStreak(sid!) as Promise<Streak>,
    enabled: !!sid,
  });

  const { data: achievements } = useQuery<Achievement[]>({
    queryKey: ['achievements', sid],
    queryFn: () => getAchievements(sid!) as Promise<Achievement[]>,
    enabled: !!sid,
  });

  const { data: vocab } = useQuery<VocabularyWord[]>({
    queryKey: ['vocabulary', sid],
    queryFn: () => getVocabulary(sid!) as Promise<VocabularyWord[]>,
    enabled: !!sid,
  });

  const currentModule = modulesData?.find((m) => m.id === profile?.current_module_id);
  const focusAreas = [...(learning?.weaknesses ?? []), ...(progress?.weak_areas ?? [])];

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from('[data-animate]', { duration: 0.3, opacity: 0, y: 12, ease: 'expo.out', stagger: 0.06 });
    }, containerRef);
    return () => ctx.revert();
  }, []);

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <AppShell pageTitle="Dashboard">
      <div ref={containerRef}>
        <header data-animate style={{ marginBottom: 32 }}>
          <div className="eyebrow" style={{ marginBottom: 8 }}>{today}</div>
          <h1 className="display-lg">
            {greeting()}, {profile?.name ?? profile?.email?.split('@')[0] ?? 'there'}
          </h1>
        </header>

        <div className="layout-main-aside">
          <div>
            <div data-animate className="section">
              <ContinueLearningHero module={currentModule} isLoading={modLoading} />
            </div>

            {profile && (
              <div data-animate className="section">
                <RecommendedPractice studentId={profile.id} focusAreas={focusAreas} />
              </div>
            )}

            <div data-animate className="section split-2">
              <SkillProgressList profile={learning} />
              <RecentActivityList history={history} isLoading={histLoading} />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
            <div data-animate><TodayGoal history={history} streak={streak} /></div>
            <div data-animate>
              <VocabularyGrowthWidget
                totalWords={vocab?.length ?? 0}
                masteredWords={vocab?.filter((v) => v.mastery_score >= 80).length ?? 0}
              />
            </div>
            {achievements && achievements.length > 0 && (
              <div data-animate>
                <div className="eyebrow" style={{ marginBottom: 12 }}>Achievements</div>
                <AchievementsGrid achievements={achievements} />
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
