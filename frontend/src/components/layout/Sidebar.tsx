import { NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, BookOpen, MessagesSquare, User, MessageCircle, AudioLines } from 'lucide-react';
import type { StudentProfile } from '../../types';

interface SidebarProps {
  profile: StudentProfile | null;
  currentModuleXp?: number;
  moduleXpThreshold?: number;
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/modules', label: 'My Modules', icon: BookOpen },
  { to: '/playground', label: 'Speaking Playground', icon: MessagesSquare },
  { to: '/conversation', label: 'AI Conversation', icon: AudioLines },
  { to: '/profile', label: 'Profile', icon: User },
] as const;

/** Navy sidebar on every light page (dark token scope); collapses to a tab bar < 768px. */
export default function Sidebar({ profile, currentModuleXp = 0, moduleXpThreshold = 500 }: SidebarProps) {
  const { pathname } = useLocation();
  // Live conversations live under /playground/:topic and /class/:id; highlight "AI Conversation" there.
  const inConversation = /^\/(playground\/[^/]+|class\/)/.test(pathname);
  const activeFor = (to: string, isActive: boolean) => isActive || (to === '/conversation' && inConversation);
  const xpPct = moduleXpThreshold > 0 ? Math.min((currentModuleXp / moduleXpThreshold) * 100, 100) : 0;

  return (
    <aside className="app-sidebar" data-theme="dark" style={{
      width: 240, position: 'fixed', top: 0, left: 0, height: '100vh',
      background: 'var(--navy)', padding: '24px 16px',
      display: 'flex', flexDirection: 'column', zIndex: 100,
    }}>
      {/* Logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 36, padding: '0 8px' }}>
        <span aria-hidden style={{
          width: 32, height: 32, borderRadius: 10, background: 'var(--yellow)', color: 'var(--navy)',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <MessageCircle size={18} strokeWidth={2.25} />
        </span>
        <span style={{ fontFamily: 'var(--font-display)', fontSize: 21, fontWeight: 600, color: '#fff' }}>EnglishAI</span>
      </div>

      <nav aria-label="Primary" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/playground'}
            style={({ isActive: routeActive }) => { const isActive = activeFor(to, routeActive); return {
              display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px',
              borderRadius: 'var(--radius-md)', textDecoration: 'none',
              fontSize: 14, fontWeight: isActive ? 600 : 500, fontFamily: 'var(--font-body)',
              color: isActive ? 'var(--navy)' : 'var(--text-secondary)',
              background: isActive ? 'var(--yellow)' : 'transparent',
              transition: 'background 150ms, color 150ms',
            }; }}
          >
            <Icon size={18} strokeWidth={1.75} />
            {label}
          </NavLink>
        ))}
      </nav>

      {profile && (
        <div style={{ border: '1px solid var(--border-default)', borderRadius: 'var(--radius-md)', padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="badge" style={{ background: 'transparent', border: '1px solid var(--border-strong)', color: '#fff' }}>
              {profile.placement_band !== null ? `IELTS ${profile.placement_band}` : 'Placement pending'}
            </span>
            <span className="num" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{profile.xp_total.toLocaleString()} XP</span>
          </div>
          <div
            className="progress progress-sm" role="progressbar" aria-label="Module XP"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(xpPct)}
          >
            <div className="progress-fill" style={{ width: `${xpPct}%` }} />
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
            {currentModuleXp} / {moduleXpThreshold} XP this module
          </div>
        </div>
      )}

      {/* Mobile tab bar — the aside chrome is hidden below 768px (see AppShell) */}
      <nav className="mobile-tabbar" aria-label="Primary mobile">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/playground'} className={({ isActive }) => (activeFor(to, isActive) ? 'active' : '')}>
            <Icon size={20} strokeWidth={1.75} />
            {label.replace('Speaking ', '').replace('AI ', '')}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
