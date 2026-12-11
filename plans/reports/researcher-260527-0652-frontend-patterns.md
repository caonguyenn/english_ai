# Frontend Implementation Patterns Research
**EnglishAI Platform** | React 18 + Vite + TypeScript
Report date: 2026-05-27 | v1

---

## Executive Summary

Five core frontend patterns required for the EnglishAI platform. Key insight: **separation of concerns is mandatory** — Cognito auth flow, Zustand stores, axios interceptors, React Router guards, and GSAP cleanup must never cross-pollinate. This report prioritizes security (memory-only AccessToken, HttpOnly RefreshToken) and production robustness (token refresh queue, interceptor cleanup).

---

## 1. Cognito Authentication Flow & Token Storage

**Recommended Pattern: Cognito SDK + Memory-Only AccessToken + HttpOnly Cookies**

### Flow
- `amazon-cognito-identity-js` (or Amplify Auth) handles signUp/confirmSignUp/signIn
- **AccessToken**: stored in JS memory variable (`let accessToken = null`), cleared on logout or page refresh
- **RefreshToken**: received from Cognito, immediately sent to backend via POST `/auth/callback` to set as HttpOnly cookie
- Backend stores cookie with `HttpOnly`, `Secure`, `SameSite=Strict` flags
- On token expiry: frontend calls backend endpoint to refresh; backend validates RefreshToken from cookie, calls Cognito, sets new HttpOnly cookie, returns new AccessToken to memory

### Gotchas
- **Never** use `localStorage` for AccessToken — XSS can steal it permanently
- **Never** keep RefreshToken in memory — it survives across requests; HttpOnly cookies prevent JS access entirely
- Cognito's default storage adapter uses `localStorage` — must override with custom in-memory adapter
- WS connections: send AccessToken in `Authorization` header during handshake (NOT in URL—tokens in URLs get logged by proxies)

### Security Wins
- XSS can steal in-memory token but only for **that session** (cleared on refresh)
- CSRF mitigated by `SameSite=Strict` cookie + Bearer header requirement for REST
- Refresh token inaccessible to JavaScript entirely

---

## 2. Zustand Auth Store

**Pattern: Minimal store with async token refresh & selector memoization**

```typescript
interface AuthState {
  accessToken: string | null;
  profile: StudentProfile | null;
  isAdmin: boolean;
  isLoading: boolean;
  setAccessToken: (token: string) => void;
  setProfile: (profile: StudentProfile) => void;
  refreshToken: () => Promise<void>;
  logout: () => void;
}

// Extract isAdmin from decoded JWT claims: cognito:groups
export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  profile: null,
  isAdmin: false,
  isLoading: false,

  setAccessToken: (token) => {
    const decoded = decodeJwt(token);
    set({
      accessToken: token,
      isAdmin: decoded['cognito:groups']?.includes('admin') ?? false,
    });
  },

  setProfile: (profile) => set({ profile }),

  refreshToken: async () => {
    try {
      set({ isLoading: true });
      const res = await fetch('/api/auth/refresh', { method: 'POST' });
      if (!res.ok) throw new Error('Token refresh failed');
      const { accessToken } = await res.json();
      get().setAccessToken(accessToken);
    } finally {
      set({ isLoading: false });
    }
  },

  logout: () => set({ accessToken: null, profile: null, isAdmin: false }),
}));

// Selector for selective subscriptions (avoids unnecessary re-renders)
export const selectIsAuthenticated = (state: AuthState) => !!state.accessToken;
export const selectIsAdmin = (state: AuthState) => state.isAdmin;
```

**Gotchas**
- Store does **not** persist to localStorage—lives in memory only (by design)
- Selector callbacks must be stable (`useCallback`) or memoized to prevent infinite re-renders in consuming components
- Do **not** store raw JWT in Zustand if you need it server-side on refresh—that's the backend's job

---

## 3. React Router v6 Protected Routes

**Pattern: ProtectedRoute wrapper + redirect to login on no auth**

```typescript
export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const accessToken = useAuthStore(selectIsAuthenticated);
  
  if (!accessToken) {
    return <Navigate to="/auth/login" replace />;
  }
  
  return <>{children}</>;
}

export function AdminRoute({ children }: { children: React.ReactNode }) {
  const { accessToken, isAdmin } = useAuthStore((state) => ({
    accessToken: state.accessToken,
    isAdmin: state.isAdmin,
  }));
  
  if (!accessToken) return <Navigate to="/auth/login" replace />;
  if (!isAdmin) return <Navigate to="/" replace />;
  
  return <>{children}</>;
}

// In App.tsx router config
<Routes>
  <Route path="/auth/login" element={<LoginPage />} />
  <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
  <Route path="/admin" element={<AdminRoute><AdminPanel /></AdminRoute>} />
</Routes>
```

**Gotchas**
- Selector must extract **both** `accessToken` and `isAdmin` in one call (prevents TOCTOU race where user state changes mid-check)
- Use `replace` on Navigate to prevent browser back button from landing on login
- This pattern only checks **client-side state**—backend must also validate token on every request

---

## 4. Axios Interceptor: Bearer Token + 401 Refresh Retry

**Pattern: Request interceptor attaches token; response interceptor queues 401s during refresh**

```typescript
let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: unknown) => void }> = [];

export function setupAxiosInterceptors(apiClient: AxiosInstance) {
  // Request: attach Bearer token
  apiClient.interceptors.request.use((config) => {
    const token = useAuthStore.getState().accessToken;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  // Response: handle 401 + retry
  apiClient.interceptors.response.use(
    (response) => response,
    async (error) => {
      const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

      if (error.response?.status === 401 && !originalRequest._retry) {
        originalRequest._retry = true;

        if (isRefreshing) {
          // Queue this request until refresh completes
          return new Promise((resolve, reject) => {
            failedQueue.push({ resolve, reject });
          }).then((token) => {
            originalRequest.headers!.Authorization = `Bearer ${token}`;
            return apiClient(originalRequest);
          });
        }

        isRefreshing = true;

        try {
          await useAuthStore.getState().refreshToken();
          const newToken = useAuthStore.getState().accessToken!;

          failedQueue.forEach(({ resolve }) => resolve(newToken));
          failedQueue = [];

          originalRequest.headers!.Authorization = `Bearer ${newToken}`;
          return apiClient(originalRequest);
        } catch (err) {
          failedQueue.forEach(({ reject }) => reject(err));
          failedQueue = [];

          useAuthStore.getState().logout();
          window.location.href = '/auth/login';

          return Promise.reject(err);
        } finally {
          isRefreshing = false;
        }
      }

      return Promise.reject(error);
    }
  );
}
```

**Gotchas**
- The `_retry` flag prevents infinite loops—only retry once
- Queue requests **while refreshing** to prevent duplicate refresh calls on concurrent 401s
- On final 401 (refresh failed), **must redirect to login**—don't silently fail
- Remove interceptors on unmount if creating per-component instances (use static global instance instead)

---

## 5. GSAP with React 18: Context Cleanup Pattern

**Pattern: `gsap.context()` for scoped animations + cleanup in useEffect**

```typescript
import gsap from 'gsap';
import { useEffect, useRef } from 'react';

export function AnimatedComponent() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      // All GSAP animations are scoped to this context
      gsap.to('[data-animate]', { duration: 0.6, opacity: 1, y: 0 });
      gsap.timeline()
        .to('.title', { duration: 0.4, x: 20 })
        .to('.subtitle', { duration: 0.3, opacity: 0.8 }, '<');
    }, containerRef); // Scope to ref element

    // Cleanup: kills all GSAP tweens & timelines in this context
    return () => ctx.revert();
  }, []);

  return (
    <div ref={containerRef}>
      <div className="title" style={{ opacity: 0, x: -20 }}>Title</div>
      <div className="subtitle" style={{ opacity: 0, y: 20 }} data-animate>Subtitle</div>
    </div>
  );
}
```

**Gotchas**
- **Always** use `gsap.context()` + `ctx.revert()` in useEffect cleanup—without it, tweens persist after unmount, breaking subsequent renders
- Never use CSS animations or Framer Motion alongside GSAP on the same element—conflicts cause jank
- `useGSAP` hook exists (npm package `usegsap`) but not required; plain context pattern is cleaner for Vite + TypeScript
- Ref must be stable; avoid creating new refs on every render

---

## Architecture Constraints

| Constraint | Why | Implication |
|---|---|---|
| AccessToken in memory only | XSS containment | Cleared on refresh/logout; no persistence |
| RefreshToken in HttpOnly cookie | CSRF + XSS defense | Backend-managed; JS can't access it |
| Bearer header for WS + REST | Logging security | Tokens in URLs are logged by proxies; headers are not |
| Zustand store lives in memory | Design alignment | No localStorage—auth state reset on hard refresh is intentional |
| GSAP context scoping required | Memory safety | Cleanup prevents leaked tweens and DOM pollution |

---

## Adoption Risk & Production Readiness

**Maturity**: Cognito (mature), axios (very stable), React Router v6 (stable GA), Zustand (1.4.5+ stable), GSAP (industry standard).

**Breaking Changes**: None foreseen in current versions. Token refresh design is forward-compatible with future Cognito improvements.

**Team Adoption Risk**: Low—patterns are standard SPA auth practices. Main risk is token refresh timing (if backend is slow, queued requests may timeout). Mitigate with shorter refresh timeouts and backend load testing.

---

## Unresolved Questions

1. **Backend token refresh endpoint design**: Does backend need special handling for concurrent refresh requests from multiple tabs? (If window 1 refreshes token, should window 2 use the new token immediately via cookie, or make its own refresh call?)
2. **GSAP license**: Does commercial build require special licensing? (Free for development; commercial use requires agreement—verify before deployment.)
3. **Zustand v5 migration**: Latest Zustand removes React batch wrapping. Does this affect auth state sync across tabs?

---

## Files Ready to Implement

- `frontend/src/services/api.ts` — axios instance + interceptors
- `frontend/src/store/authStore.ts` — Zustand auth store
- `frontend/src/hooks/useAuth.ts` — Cognito helpers (signUp, signIn, logout)
- `frontend/src/components/ProtectedRoute.tsx` — Router guards
- `frontend/src/components/AnimatedPage.tsx` — GSAP context example
