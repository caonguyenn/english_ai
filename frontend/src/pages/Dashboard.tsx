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
import { Mascot } from '../components/mascot/Mascot';
import { Card } from '../components/ui/Card';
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

  const today = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const name = profile?.name ?? profile?.email?.split('@')[0] ?? 'there';

  return (
    <AppShell pageTitle="Dashboard">
      <div ref={containerRef} style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <header data-animate style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <div className="eyebrow" style={{ marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 12 }}>{today}</div>
            <h1 className="display-lg" style={{ marginBottom: 6 }}>{greeting()},<br />{name}</h1>
            <p className="lead">Keep your English sharp. Let's make progress today.</p>
          </div>
          <Mascot expression="excited" size={150} className="hide-mobile" label="Your coach says hi" />
        </header>

        <div data-animate className="grid-2-1">
          <ContinueLearningHero module={currentModule} totalModules={modulesData?.length ?? 0} isLoading={modLoading} />
          <TodayGoal history={history} streak={streak} />
        </div>

        <div data-animate className="split-2">
          <SkillProgressList profile={learning} />
          {profile && <RecommendedPractice studentId={profile.id} focusAreas={focusAreas} />}
        </div>

        <div data-animate className="grid-2-1">
          <RecentActivityList history={history} isLoading={histLoading} />
          <Card as="section" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 24 }}>
            <VocabularyGrowthWidget
              totalWords={vocab?.length ?? 0}
              masteredWords={vocab?.filter((v) => v.mastery_score >= 80).length ?? 0}
            />
            {achievements && achievements.length > 0 && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 10 }}>Achievements</div>
                <AchievementsGrid achievements={achievements} />
              </div>
            )}
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
