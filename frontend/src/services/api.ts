import axios from 'axios';
import type { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/authStore';

const API_BASE_URL = `${(import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'}/api/v1`;

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

// ── Request interceptor: attach Bearer token ──────────────────────────────────
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ── Response interceptor: refresh on 401 (single-flight via refreshAccessToken) ─
api.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    const axiosError = error as {
      response?: { status: number };
      config?: InternalAxiosRequestConfig & { _retried?: boolean };
    };
    const originalRequest = axiosError.config;
    // /auth/* failures are handled by their callers (a 401 from /auth/refresh on page load just
    // means "logged out" — redirecting here would reload-loop the login page). Retry at most once.
    if (
      axiosError.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retried ||
      originalRequest.url?.startsWith('/auth/')
    ) {
      return Promise.reject(error);
    }

    try {
      const newToken = await refreshAccessToken();
      originalRequest._retried = true;
      originalRequest.headers.Authorization = `Bearer ${newToken}`;
      return api.request(originalRequest);
    } catch {
      void useAuthStore.getState().logout();
      if (window.location.pathname !== '/auth/login') window.location.href = '/auth/login';
      return Promise.reject(error);
    }
  },
);

let refreshPromise: Promise<string> | null = null;

/** Exchange the HttpOnly refresh cookie for a new access token. Single-flight: concurrent
 *  callers (401 interceptor, scheduled timer, app init) share one request. */
export function refreshAccessToken(): Promise<string> {
  refreshPromise ??= api
    .post<{ access_token: string; expires_in: number }>('/auth/refresh', {}, { withCredentials: true })
    .then(({ data }) => {
      useAuthStore.getState().setAccessToken(data.access_token);
      return data.access_token;
    })
    .finally(() => { refreshPromise = null; });
  return refreshPromise;
}

// ── Feedback + Memory (Phase 2) ──────────────────────────────────────────────
export const getSessionAnalysis = (sessionId: string) =>
  api.get(`/sessions/${sessionId}/analysis`).then(r => r.data);

export const getStudentProfile = (studentId: string) =>
  api.get(`/students/${studentId}/profile`).then(r => r.data);

export const getStudentMemories = (studentId: string) =>
  api.get(`/students/${studentId}/memories`).then(r => r.data);

// ── Gamification (Phase 3) ────────────────────────────────────────────────────
export const getStreak = (studentId: string) =>
  api.get(`/students/${studentId}/streak`).then(r => r.data)

export const getAchievements = (studentId: string) =>
  api.get(`/students/${studentId}/achievements`).then(r => r.data)

// ── Adaptive Grammar (Phase 4) ────────────────────────────────────────────────
export const getGrammarWeaknesses = (studentId: string) =>
  api.get(`/students/${studentId}/grammar-weaknesses`).then(r => r.data)

export const generateGrammarExercise = (studentId: string) =>
  api.post(`/students/${studentId}/grammar-exercises`).then(r => r.data)

export const answerGrammarExercise = (exerciseId: string, selected: string) =>
  api.post(`/grammar-exercises/${exerciseId}/answer`, { selected }).then(r => r.data)

// ── Adaptive Vocab (Phase 5) ──────────────────────────────────────────────────
export const getVocabulary = (studentId: string) =>
  api.get(`/students/${studentId}/vocabulary`).then(r => r.data)

export const getWordUnlocks = (studentId: string) =>
  api.get(`/students/${studentId}/word-unlocks`).then(r => r.data)

// ── Mock Test (Phase 7) ───────────────────────────────────────────────────────
export const getMockTestResult = (sessionId: string) =>
  api.get(`/sessions/${sessionId}/mock-result`).then(r => r.data)

export const createMockTestSession = () =>
  api.post('/sessions', { session_type: 'mock_test' }).then(r => r.data)

// ── 4-Stage Lessons (Phase 6) ─────────────────────────────────────────────────
export const getClassStages = (classId: string) =>
  api.get(`/classes/${classId}/stages`).then(r => r.data)

export const patchSessionStage = (sessionId: string, stage: number) =>
  api.patch(`/sessions/${sessionId}/stage`, { stage }).then(r => r.data)

// ── Auth session cookie (review fixes) ────────────────────────────────────────
export const storeRefreshToken = (refreshToken: string): Promise<void> =>
  api.post('/auth/session', { refresh_token: refreshToken }, { withCredentials: true }).then(() => {})

export const logoutSession = (): Promise<void> =>
  api.post('/auth/logout', {}, { withCredentials: true }).then(() => {})
