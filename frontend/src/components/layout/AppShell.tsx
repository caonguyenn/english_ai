import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import type { ModuleWithProgress } from '../../types';
import Sidebar from './Sidebar';
import TopBar from './TopBar';

interface AppShellProps {
  children: React.ReactNode;
  pageTitle?: string;
  /** 'dark' = AI-conversation surface (see docs/DESIGN.md). */
  theme?: 'light' | 'dark';
  /** Full-height content without TopBar/padding (conversation screens). */
  fullBleed?: boolean;
}

export default function AppShell({ children, pageTitle = '', theme = 'light', fullBleed = false }: AppShellProps) {
  const profile = useAuthStore((s) => s.profile);

  const { data: modulesData } = useQuery<ModuleWithProgress[]>({
    queryKey: ['modules'],
    queryFn: async () => {
      const res = await api.get<ModuleWithProgress[]>('/modules');
      return res.data;
    },
    enabled: !!profile,
    staleTime: 5 * 60 * 1000,
  });

  const currentModule = modulesData?.find(
    (m) => m.id === profile?.current_module_id,
  );

  return (
    <>
      <Sidebar
        profile={profile}
        currentModuleXp={currentModule?.xp_earned ?? 0}
        moduleXpThreshold={currentModule?.xp_threshold ?? 500}
      />

      {/* Main content */}
      <div
        {...(theme === 'dark' ? { 'data-theme': 'dark' } : {})}
        style={{ marginLeft: 240, minHeight: '100vh', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column' }}
      >
        {!fullBleed && <TopBar pageTitle={pageTitle} />}

        <main className={fullBleed ? 'full-bleed' : undefined} style={fullBleed
          ? { height: '100vh', display: 'flex', flexDirection: 'column', minWidth: 0 }
          : { flex: 1, padding: 32, maxWidth: 1200, width: '100%', margin: '0 auto', boxSizing: 'border-box' }}
        >
          {children}
        </main>
      </div>

      {/* Mobile: simple bottom bar */}
      <style>{`
        @media (max-width: 768px) {
          aside.app-sidebar { border: none !important; padding: 0 !important; width: 0 !important; }
          aside.app-sidebar > *:not(.mobile-tabbar) { display: none !important; }
          div[style*="margin-left: 240px"] { margin-left: 0 !important; }
          main:not(.full-bleed) { padding: 16px !important; padding-bottom: 80px !important; }
          main.full-bleed { height: calc(100vh - 64px) !important; }
        }
      `}</style>
    </>
  );
}
