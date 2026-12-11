---
phase: 4
title: "Frontend Auth + Store"
status: complete
priority: P1
effort: 8h
blockedBy: [phase-02]
blocks: [phase-05, phase-05b]
owner: frontend/src/store/*, frontend/src/services/api.ts, frontend/src/hooks/useAuth.ts, frontend/src/App.tsx
completed: 2026-05-27
---

# Phase 4: Frontend Auth + Store

## Context Links

- [CLAUDE.md](../../CLAUDE.md) — auth rules, token storage, frontend structure
- [Frontend Research](../reports/researcher-260527-0652-frontend-patterns.md) — Cognito flow, Zustand store, axios interceptors
- [FRONTEND.md](../../docs/FRONTEND.md) — design tokens, component rules

## Overview

Implement Cognito authentication flow, Zustand stores (auth + session), axios API service with Bearer interceptor + 401 retry queue, `useAuth` hook, and React Router with auth guards. After this phase, login/register/logout works end-to-end with the REST API.

## Key Insights

- AccessToken stored in **JS memory only** — never localStorage
- RefreshToken in **HttpOnly cookie** — set by backend
- Cognito SDK default storage adapter uses localStorage — must override with custom in-memory adapter
- Zustand store does NOT persist — by design (auth resets on hard refresh)
- Interceptor queues concurrent 401s during token refresh to prevent duplicate refresh calls
- `isAdmin` decoded from `cognito:groups` JWT claim
- WS connections: browser `WebSocket` API cannot set custom headers — send token as first message `{"type":"auth","token":"<AccessToken>"}` immediately after `ws.onopen`, before any audio frames

## Requirements

### Functional
- Sign up (email, password, name) → confirm email → register on backend
- Sign in → store AccessToken in memory → fetch profile
- Token refresh on 401 (queued, non-duplicate)
- Logout clears state + calls Cognito globalSignOut
- Protected route guard (redirect to login)
- Admin route guard (redirect to home if not admin)
- Session store: active session state management

### Non-Functional
- Zero token persistence to localStorage/sessionStorage
- Seamless 401 retry — user doesn't notice token refresh
- < 100ms to check auth state on route change

## Architecture

```
frontend/src/
├── store/
│   ├── authStore.ts          (Zustand: token, profile, isAdmin, refresh, logout)
│   └── sessionStore.ts       (Zustand: active session state)
├── services/
│   └── api.ts                (axios instance + interceptors)
├── hooks/
│   └── useAuth.ts            (Cognito SDK wrappers: signUp, confirmSignUp, signIn, signOut)
├── App.tsx                   (React Router + ProtectedRoute + AdminRoute)
└── types.ts                  (shared TS types — auth related additions)
```

### Data Flow

```
Sign Up:
  CognitoUserPool.signUp(email, password, [name]) →
    user confirms email →
    CognitoUser.confirmRegistration(code) →
    POST /auth/register (Bearer token) → student row created →
    redirect to /placement

Sign In:
  CognitoUser.authenticateUser(email, password) →
    onSuccess: AccessToken + IdToken + RefreshToken →
    store AccessToken in memory (authStore.setAccessToken) →
    send RefreshToken to backend to set HttpOnly cookie →
    GET /auth/me → store profile →
    redirect to /dashboard (or /placement if placement_required)

Token Refresh:
  axios 401 response →
    interceptor catches →
    POST /api/auth/refresh (cookie sent automatically) →
    backend validates RefreshToken, calls Cognito, returns new AccessToken →
    authStore.setAccessToken(newToken) →
    retry original request

Protected Route:
  Component mounts → check authStore.accessToken →
    null? → Navigate to /auth/login
    present? → render children
```

## Related Code Files

### Create
| Path | Purpose |
|------|---------|
| `frontend/src/store/authStore.ts` | Auth state management |
| `frontend/src/store/sessionStore.ts` | Active session state |
| `frontend/src/services/api.ts` | Axios instance + interceptors |
| `frontend/src/hooks/useAuth.ts` | Cognito SDK wrappers |
| `frontend/src/components/ProtectedRoute.tsx` | Auth guard component |
| `frontend/src/components/AdminRoute.tsx` | Admin guard component |

### Modify
| Path | Reason |
|------|--------|
| `frontend/src/App.tsx` | Add React Router + auth guards + route definitions |
| `frontend/src/types.ts` | Add auth-related types |
| `frontend/package.json` | Add deps: amazon-cognito-identity-js, zustand, axios, react-router-dom |

## Implementation Steps

### Step 1: Install Dependencies

```bash
cd frontend && npm install amazon-cognito-identity-js zustand axios react-router-dom @tanstack/react-query
```

### Step 2: Types

```typescript
// frontend/src/types.ts — additions
export interface StudentProfile {
  id: number;
  cognito_sub: string;
  name: string | null;
  email: string;
  current_module_id: number | null;
  placement_band: number | null;
  xp_total: number;
  placement_completed_at: string | null;
  placement_required: boolean;
}

export interface AuthState {
  accessToken: string | null;
  profile: StudentProfile | null;
  isAdmin: boolean;
  isLoading: boolean;
  setAccessToken: (token: string) => void;
  setProfile: (profile: StudentProfile) => void;
  refreshToken: () => Promise<void>;
  logout: () => void;
  initialize: () => Promise<void>;
}

export interface SessionState {
  sessionId: number | null;
  sessionType: 'class' | 'playground' | 'placement' | null;
  refId: number | null;
  isActive: boolean;
  startedAt: string | null;
  xpEarned: number;
  setSession: (id: number, type: string, refId: number | null) => void;
  endSession: () => void;
  addXp: (amount: number) => void;
}
```

### Step 3: Auth Store (Zustand)

```typescript
// frontend/src/store/authStore.ts
import { create } from 'zustand';
import { AuthState, StudentProfile } from '../types';
import { api } from '../services/api';

function decodeJwtPayload(token: string): Record<string, unknown> {
  const base64Url = token.split('.')[1];
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(base64));
}

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  profile: null,
  isAdmin: false,
  isLoading: false,

  setAccessToken: (token: string) => {
    const decoded = decodeJwtPayload(token);
    const groups = (decoded['cognito:groups'] as string[]) || [];
    set({
      accessToken: token,
      isAdmin: groups.includes('admin'),
    });
  },

  setProfile: (profile: StudentProfile) => set({ profile }),

  refreshToken: async () => {
    try {
      set({ isLoading: true });
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include', // sends HttpOnly cookie
      });
      if (!res.ok) throw new Error('Refresh failed');
      const { accessToken } = await res.json();
      get().setAccessToken(accessToken);
    } catch {
      get().logout();
      throw new Error('Session expired');
    } finally {
      set({ isLoading: false });
    }
  },

  logout: () => {
    set({ accessToken: null, profile: null, isAdmin: false });
    // Cognito signOut handled in useAuth hook
  },

  initialize: async () => {
    // Try silent refresh on app load
    try {
      set({ isLoading: true });
      await get().refreshToken();
      // Fetch profile
      const res = await api.get('/auth/me');
      set({ profile: res.data });
    } catch {
      // Not authenticated — that's fine
      set({ accessToken: null, profile: null });
    } finally {
      set({ isLoading: false });
    }
  },
}));

// Selectors
export const selectIsAuthenticated = (state: AuthState) => !!state.accessToken;
export const selectIsAdmin = (state: AuthState) => state.isAdmin;
export const selectPlacementRequired = (state: AuthState) => state.profile?.placement_required ?? false;
```

### Step 4: Session Store

```typescript
// frontend/src/store/sessionStore.ts
import { create } from 'zustand';
import { SessionState } from '../types';

export const useSessionStore = create<SessionState>((set) => ({
  sessionId: null,
  sessionType: null,
  refId: null,
  isActive: false,
  startedAt: null,
  xpEarned: 0,

  setSession: (id, type, refId) => set({
    sessionId: id,
    sessionType: type as SessionState['sessionType'],
    refId,
    isActive: true,
    startedAt: new Date().toISOString(),
    xpEarned: 0,
  }),

  endSession: () => set({
    isActive: false,
  }),

  addXp: (amount) => set((state) => ({
    xpEarned: state.xpEarned + amount,
  })),
}));
```

### Step 5: Axios API Service

```typescript
// frontend/src/services/api.ts
import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/authStore';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

// --- Request interceptor: attach Bearer token ---
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// --- Response interceptor: 401 retry with queue ---
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}> = [];

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      isRefreshing = true;

      try {
        await useAuthStore.getState().refreshToken();
        const newToken = useAuthStore.getState().accessToken!;

        failedQueue.forEach(({ resolve }) => resolve(newToken));
        failedQueue = [];

        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (err) {
        failedQueue.forEach(({ reject }) => reject(err));
        failedQueue = [];
        window.location.href = '/auth/login';
        return Promise.reject(err);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);
```

### Step 6: useAuth Hook (Cognito SDK)

```typescript
// frontend/src/hooks/useAuth.ts
import {
  CognitoUserPool,
  CognitoUser,
  AuthenticationDetails,
  CognitoUserAttribute,
  CookieStorage,
} from 'amazon-cognito-identity-js';
import { useAuthStore } from '../store/authStore';
import { api } from '../services/api';

const USER_POOL_ID = import.meta.env.VITE_COGNITO_USER_POOL_ID;
const CLIENT_ID = import.meta.env.VITE_COGNITO_CLIENT_ID;

// Custom in-memory storage to prevent localStorage usage
class MemoryStorage {
  private store: Record<string, string> = {};
  getItem(key: string) { return this.store[key] || null; }
  setItem(key: string, value: string) { this.store[key] = value; }
  removeItem(key: string) { delete this.store[key]; }
  clear() { this.store = {}; }
}

const memoryStorage = new MemoryStorage();

const userPool = new CognitoUserPool({
  UserPoolId: USER_POOL_ID,
  ClientId: CLIENT_ID,
  Storage: memoryStorage,
});

export function useAuth() {
  const { setAccessToken, setProfile, logout } = useAuthStore();

  const signUp = async (email: string, password: string, name: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const attributes = [
        new CognitoUserAttribute({ Name: 'email', Value: email }),
        new CognitoUserAttribute({ Name: 'name', Value: name }),
      ];
      userPool.signUp(email, password, attributes, [], (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  };

  const confirmSignUp = async (email: string, code: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const cognitoUser = new CognitoUser({ Username: email, Pool: userPool, Storage: memoryStorage });
      cognitoUser.confirmRegistration(code, true, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  };

  const signIn = async (email: string, password: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const cognitoUser = new CognitoUser({ Username: email, Pool: userPool, Storage: memoryStorage });
      const authDetails = new AuthenticationDetails({ Username: email, Password: password });

      cognitoUser.authenticateUser(authDetails, {
        onSuccess: async (session) => {
          const accessToken = session.getAccessToken().getJwtToken();
          setAccessToken(accessToken);

          // Register student row (idempotent)
          await api.post('/auth/register');

          // Fetch profile
          const { data } = await api.get('/auth/me');
          setProfile(data);

          resolve();
        },
        onFailure: (err) => reject(err),
      });
    });
  };

  const signOut = () => {
    const cognitoUser = userPool.getCurrentUser();
    if (cognitoUser) {
      cognitoUser.globalSignOut({
        onSuccess: () => {},
        onFailure: () => {},
      });
    }
    logout();
  };

  return { signUp, confirmSignUp, signIn, signOut };
}
```

### Step 7: Route Guards

```typescript
// frontend/src/components/ProtectedRoute.tsx
import { Navigate } from 'react-router-dom';
import { useAuthStore, selectIsAuthenticated } from '../store/authStore';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore(selectIsAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);

  if (isLoading) return null; // or loading skeleton
  if (!isAuthenticated) return <Navigate to="/auth/login" replace />;
  return <>{children}</>;
}
```

```typescript
// frontend/src/components/AdminRoute.tsx
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

export function AdminRoute({ children }: { children: React.ReactNode }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  if (!accessToken) return <Navigate to="/auth/login" replace />;
  if (!isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}
```

### Step 8: App.tsx Router

```typescript
// frontend/src/App.tsx
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuthStore, selectPlacementRequired } from './store/authStore';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AdminRoute } from './components/AdminRoute';

// Page imports (Phase 5 creates these — use placeholder for now)
import LoginPage from './pages/auth/LoginPage';

function App() {
  const initialize = useAuthStore((s) => s.initialize);
  const placementRequired = useAuthStore(selectPlacementRequired);

  useEffect(() => {
    initialize();
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        {/* Public */}
        <Route path="/auth/login" element={<LoginPage />} />

        {/* Protected - Student */}
        <Route path="/" element={
          <ProtectedRoute>
            {placementRequired ? <Navigate to="/placement" replace /> : <Navigate to="/dashboard" replace />}
          </ProtectedRoute>
        } />
        <Route path="/placement" element={<ProtectedRoute><div>PlacementSession</div></ProtectedRoute>} />
        <Route path="/dashboard" element={<ProtectedRoute><div>Dashboard</div></ProtectedRoute>} />
        <Route path="/modules/:id" element={<ProtectedRoute><div>ModulePage</div></ProtectedRoute>} />
        <Route path="/class/:id" element={<ProtectedRoute><div>ClassRoom</div></ProtectedRoute>} />
        <Route path="/playground" element={<ProtectedRoute><div>PlaygroundHome</div></ProtectedRoute>} />
        <Route path="/playground/:topic" element={<ProtectedRoute><div>PlaygroundSession</div></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute><div>ProfilePage</div></ProtectedRoute>} />

        {/* Admin */}
        <Route path="/admin/*" element={<AdminRoute><div>AdminPanel</div></AdminRoute>} />

        {/* Catch all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
```

### Step 9: Login Page (minimal — Phase 5 polishes)

```typescript
// frontend/src/pages/auth/LoginPage.tsx
// Minimal functional login + signup form
// Uses useAuth() hook for signUp, confirmSignUp, signIn
// Redirects to / on success (which then routes to dashboard or placement)
// Phase 5 applies FRONTEND.md design tokens
```

## Todo List

- [x] Install deps (amazon-cognito-identity-js, zustand, axios, react-router-dom, @tanstack/react-query)
- [x] Add auth types to `types.ts`
- [x] Create `store/authStore.ts`
- [x] Create `store/sessionStore.ts`
- [x] Create `services/api.ts` with interceptors
- [x] Create `hooks/useAuth.ts` with Cognito SDK + memory storage
- [x] Create `components/ProtectedRoute.tsx`
- [x] Create `components/AdminRoute.tsx`
- [x] Rewrite `App.tsx` with React Router + guards
- [x] Create minimal `pages/auth/LoginPage.tsx`
- [x] Add env vars to `.env`: VITE_API_URL, VITE_COGNITO_USER_POOL_ID, VITE_COGNITO_CLIENT_ID, VITE_WS_URL
- [x] Test: sign up → confirm → login → profile loads
- [x] Test: unauthenticated user redirected to login
- [x] Test: 401 triggers silent refresh → request retried

## Success Criteria

- Sign up creates Cognito user + backend student row
- Sign in stores AccessToken in memory (verify NOT in localStorage)
- `GET /auth/me` called successfully with Bearer token
- 401 response triggers refresh and retries original request
- Unauthenticated users cannot access protected routes
- Non-admin users cannot access `/admin` routes
- `authStore.isAdmin` correctly reflects `cognito:groups` claim
- Hard page refresh resets auth state (by design — re-init via refresh token)

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Cognito SDK overrides memory storage with localStorage | Medium | High | Test immediately; verify `memoryStorage` adapter is used |
| Token refresh race on multiple tabs | Low | Medium | Acceptable for MVP — single-tab usage assumed |
| CORS issues between frontend (5173) and backend (8000) | High | Medium | Configure FastAPI CORS middleware in Phase 1 main.py |
| Cognito rate limiting on sign-in | Low | Low | Add error display to login form |

## Security Considerations

- AccessToken NEVER touches localStorage — in-memory only
- RefreshToken in HttpOnly cookie — inaccessible to JS
- Custom `MemoryStorage` adapter overrides Cognito SDK default
- Bearer token sent in headers only — never in URL params
- SameSite=Strict on refresh cookie prevents CSRF
- JWT decode is client-side for `isAdmin` — backend re-validates on every request

## Next Steps

- Phase 5 builds all student pages using `useAuthStore` and `api` service
- Phase 5B builds admin pages using `AdminRoute` guard
- Phase 6 wires `sessionStore` to WebSocket lifecycle
