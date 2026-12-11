import { create } from 'zustand';
import type { AuthState, StudentProfile } from '../types';

function decodeJwtPayload(token: string): Record<string, unknown> {
  const base64Url = token.split('.')[1];
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(base64)) as Record<string, unknown>;
}

// Deferred import of api to break the authStore <-> api circular reference.
// api.ts calls useAuthStore.getState() in its interceptor (side-effect only),
// so importing it here after module initialisation is safe.
async function getProfile(token: string): Promise<StudentProfile> {
  const { api } = await import('../services/api');
  const res = await api.get<StudentProfile>('/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.data;
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRefresh(expSeconds: number) {
  if (refreshTimer) clearTimeout(refreshTimer);
  // Refresh 60s before expiry
  const refreshIn = Math.max(0, (expSeconds * 1000) - Date.now() - 60_000);
  refreshTimer = setTimeout(async () => {
    try {
      const { refreshAccessToken } = await import('../services/api');
      await refreshAccessToken(); // sets the new token (and re-schedules) via setAccessToken
    } catch {
      // If refresh fails, let the 401 interceptor handle logout
    }
  }, refreshIn);
}

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  profile: null,
  isAdmin: false,
  isLoading: true, // true until initialize() settles — guards must not redirect before the cookie refresh

  setAccessToken: (token: string) => {
    const decoded = decodeJwtPayload(token);
    const groups = (decoded['cognito:groups'] as string[] | undefined) ?? [];
    const exp = decoded.exp as number | undefined;
    set({ accessToken: token, isAdmin: groups.includes('admin') });
    if (exp) scheduleRefresh(exp);
  },

  setProfile: (profile: StudentProfile) => set({ profile }),

  logout: async () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    set({ accessToken: null, profile: null, isAdmin: false });
    const { queryClient } = await import('../lib/query-client');
    queryClient.clear();
  },

  initialize: async () => {
    // Try to refresh from HttpOnly cookie on load
    const token = get().accessToken;
    if (token) {
      // Dev-login path: token already in memory
      set({ isLoading: true });
      try {
        const profile = await getProfile(token);
        set({ profile });
      } catch {
        set({ accessToken: null, profile: null });
      } finally {
        set({ isLoading: false });
      }
      return;
    }

    // Production path: refresh from cookie
    set({ isLoading: true });
    try {
      const { refreshAccessToken } = await import('../services/api');
      const accessToken = await refreshAccessToken();
      const profile = await getProfile(accessToken);
      set({ profile });
    } catch {
      // 401 or no cookie — stay logged out
      set({ accessToken: null, profile: null });
    } finally {
      set({ isLoading: false });
    }
  },
}));

// Selectors
export const selectIsAuthenticated = (state: AuthState): boolean => !!state.accessToken;
export const selectIsAdmin = (state: AuthState): boolean => state.isAdmin;
export const selectPlacementRequired = (state: AuthState): boolean =>
  state.profile?.placement_required ?? false;
