---
phase: 5b
title: "Admin UI"
status: complete
priority: P2
effort: 6h
blockedBy: [phase-04]
blocks: [phase-06]
owner: frontend/src/pages/admin/*, frontend/src/components/admin/*
completed: 2026-05-27
---

# Phase 5B: Admin UI

## Context Links

- [CLAUDE.md](../../CLAUDE.md) — admin API routes
- [Brainstorm](../reports/brainstorm-260527-0310-implementation-roadmap.md) — admin auth pattern, scope
- [Phase 2](./phase-02-rest-api-admin-routes.md) — admin REST endpoints
- [Phase 4](./phase-04-frontend-auth-store.md) — AdminRoute guard, isAdmin from JWT

## Overview

Build admin pages for student management: list/search, view detail, edit XP/module/band, view session history with transcripts + skill scores, and view level-up audit log. Design is minimal and functional — no FRONTEND.md luxury tokens. Clean data tables, simple forms.

## Key Insights

- Admin routes guarded by `AdminRoute` component (from Phase 4) — checks `cognito:groups`
- Admin UI is a separate route tree (`/admin/*`) — completely independent of student pages
- No fancy animations or GSAP here — functional data-dense UI
- Paginated tables with search/filter
- Edit form for XP, module, placement band only (no password, no email changes)
- Payment fields: **deferred** — no subscription columns

## Requirements

### Functional
- `/admin` — Student list with search (name, email), filter (module, band range), pagination
- `/admin/students/:id` — Student detail: profile view + edit form (XP, module, band)
- `/admin/students/:id/sessions` — Session history with transcripts + skill scores
- `/admin/students/:id/audit-log` — Level-up audit log (reason, evidence, timestamps)
- Navigation between admin views

### Non-Functional
- Table renders 20 rows without jank
- Search debounced (300ms)
- Responsive: stacks to single column on mobile (but admin is desktop-primary)

## Architecture

```
frontend/src/
├── pages/
│   └── admin/
│       ├── AdminLayout.tsx          (admin nav + content wrapper)
│       ├── StudentList.tsx          (search, filter, paginated table)
│       ├── StudentDetail.tsx        (profile + edit form)
│       ├── StudentSessions.tsx      (session history table)
│       └── StudentAuditLog.tsx      (level-up history)
└── components/
    └── admin/
        ├── AdminNav.tsx             (admin sidebar/breadcrumb nav)
        ├── DataTable.tsx            (reusable paginated table)
        ├── SearchBar.tsx            (debounced search input)
        └── EditStudentForm.tsx      (XP, module, band edit)
```

### Data Flow

```
/admin (StudentList):
  search input (debounced 300ms) + filters → 
    GET /admin/students?q={q}&module_id={}&band_min={}&band_max={}&limit=20&offset={page*20} →
    render table rows

/admin/students/:id (StudentDetail):
  GET /admin/students/{id} → render profile card + edit form
  form submit → PUT /admin/students/{id} { xp_total, current_module_id, placement_band }

/admin/students/:id/sessions:
  GET /admin/students/{id}/sessions?limit=20&offset={} → render session table
  expand row → show transcript_json + skill_scores

/admin/students/:id/audit-log:
  GET /admin/students/{id}/audit-log → render timeline
```

## Related Code Files

### Create
| Path | Purpose |
|------|---------|
| `frontend/src/pages/admin/AdminLayout.tsx` | Admin layout wrapper |
| `frontend/src/pages/admin/StudentList.tsx` | Student search + table |
| `frontend/src/pages/admin/StudentDetail.tsx` | Student profile + edit |
| `frontend/src/pages/admin/StudentSessions.tsx` | Session history |
| `frontend/src/pages/admin/StudentAuditLog.tsx` | Audit log view |
| `frontend/src/components/admin/AdminNav.tsx` | Admin navigation |
| `frontend/src/components/admin/DataTable.tsx` | Reusable table |
| `frontend/src/components/admin/SearchBar.tsx` | Debounced search |
| `frontend/src/components/admin/EditStudentForm.tsx` | Edit form |

### Modify
| Path | Reason |
|------|--------|
| `frontend/src/App.tsx` | Replace admin placeholder with nested routes |

## Implementation Steps

### Step 1: Admin Layout

```typescript
// frontend/src/pages/admin/AdminLayout.tsx
import { Outlet, NavLink } from 'react-router-dom';
import { AdminNav } from '../../components/admin/AdminNav';

export default function AdminLayout() {
  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-base)' }}>
      <AdminNav />
      <main style={{ flex: 1, padding: '32px', marginLeft: '200px' }}>
        <Outlet />
      </main>
    </div>
  );
}
```

### Step 2: Admin Nav

```typescript
// frontend/src/components/admin/AdminNav.tsx
// Simple sidebar: 200px fixed
// Links: Students (main view), Back to App (→ /dashboard)
// Minimal styling: bg-surface, border-right
```

### Step 3: DataTable Component

```typescript
// frontend/src/components/admin/DataTable.tsx
interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onRowClick?: (row: T) => void;
  isLoading?: boolean;
}

// Renders:
// - Table with header row
// - Body rows (clickable if onRowClick)
// - Pagination footer: "Showing X-Y of Z" + Prev/Next buttons
// - Loading state: rows replaced with skeleton bars
```

### Step 4: SearchBar Component

```typescript
// frontend/src/components/admin/SearchBar.tsx
import { useState, useEffect } from 'react';

interface SearchBarProps {
  placeholder?: string;
  onSearch: (query: string) => void;
  debounceMs?: number;
}

// Debounced input: fires onSearch after 300ms of no typing
// Shows clear button when text present
// Styled per FRONTEND.md input spec (bg-elevated, border-default)
```

### Step 5: Student List Page

```typescript
// frontend/src/pages/admin/StudentList.tsx
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { DataTable } from '../../components/admin/DataTable';
import { SearchBar } from '../../components/admin/SearchBar';

export default function StudentList() {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') || '';
  const page = parseInt(searchParams.get('page') || '0');
  const moduleFilter = searchParams.get('module_id');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-students', q, page, moduleFilter],
    queryFn: () => api.get('/admin/students', {
      params: { q, offset: page * 20, limit: 20, module_id: moduleFilter },
    }),
  });

  // Columns: Name, Email, Module, Band, XP, Created
  // Row click → navigate to /admin/students/:id
  // Filters: module dropdown, band range inputs
}
```

### Step 6: Student Detail Page

```typescript
// frontend/src/pages/admin/StudentDetail.tsx
// Layout:
//   Top: breadcrumb (Students > {name})
//   Left card: Profile info (read-only: name, email, cognito_sub, created_at)
//   Right card: Edit form (XP, current module dropdown, placement band)
//   Bottom tabs: Sessions | Audit Log (or separate routes)

// Edit form:
//   XP total: number input
//   Current module: dropdown (from GET /modules)
//   Placement band: number input (0.0 - 9.0, step 0.5)
//   Save button → PUT /admin/students/{id}
//   Success toast on save
```

### Step 7: Edit Student Form

```typescript
// frontend/src/components/admin/EditStudentForm.tsx
interface EditStudentFormProps {
  student: AdminStudent;
  modules: Module[];
  onSave: (data: { xp_total: number; current_module_id: number; placement_band: number }) => void;
  isSaving: boolean;
}

// Validation:
//   xp_total >= 0
//   current_module_id must be valid module
//   placement_band between 0.0 and 9.0
// Shows validation errors inline
```

### Step 8: Student Sessions Page

```typescript
// frontend/src/pages/admin/StudentSessions.tsx
// Table columns: Date, Type, Class/Topic, Duration, XP Awarded, Scores
// Expandable rows: click to show transcript_json (formatted) + skill_scores list
// Pagination: 20 per page

// Transcript display:
//   Render as conversation (simplified — just text, no audio)
//   AI lines: prefix "AI:" 
//   Student lines: prefix "Student:"
//   No fancy styling — readable data view

// Skill scores display:
//   Table: Skill | Score | Notes | Recorded At
```

### Step 9: Student Audit Log Page

```typescript
// frontend/src/pages/admin/StudentAuditLog.tsx
// Timeline view:
//   Each entry:
//     Date + time
//     "Promoted from {from_module} to {to_module}"
//     Reason text (italic)
//     Evidence JSON (formatted, collapsible)
//     Session link (if applicable)

// Simple vertical timeline with dots + connecting line
// No GSAP — pure CSS transitions for expand/collapse
```

### Step 10: Admin Routes in App.tsx

```typescript
// In App.tsx, replace admin placeholder:
<Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
  <Route index element={<StudentList />} />
  <Route path="students/:id" element={<StudentDetail />} />
  <Route path="students/:id/sessions" element={<StudentSessions />} />
  <Route path="students/:id/audit-log" element={<StudentAuditLog />} />
</Route>
```

## Todo List

- [x] Create `components/admin/DataTable.tsx`
- [x] Create `components/admin/SearchBar.tsx`
- [x] Create `components/admin/AdminNav.tsx`
- [x] Create `components/admin/EditStudentForm.tsx`
- [x] Create `pages/admin/AdminLayout.tsx`
- [x] Create `pages/admin/StudentList.tsx`
- [x] Create `pages/admin/StudentDetail.tsx`
- [x] Create `pages/admin/StudentSessions.tsx`
- [x] Create `pages/admin/StudentAuditLog.tsx`
- [x] Update `App.tsx` with nested admin routes
- [x] Test: admin user sees student list with search working
- [x] Test: edit student XP/module saves correctly
- [x] Test: non-admin user gets redirected from /admin
- [x] Test: session history shows transcript + scores

## Success Criteria

- Admin user can access `/admin` and see paginated student list
- Search by name/email filters results (debounced)
- Module and band filters narrow results
- Clicking student row navigates to detail page
- Edit form saves XP, module, band changes (reflected on reload)
- Session history shows expandable transcripts + skill scores
- Audit log shows level-up timeline with evidence
- Non-admin users redirected to `/` when accessing `/admin`

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Large student lists slow to render | Low | Low | Paginated (20/page), no client-side filtering of full dataset |
| Transcript JSON is huge (display issues) | Medium | Low | Truncate in table, full view in expanded section with max-height scroll |
| Admin edits break student state | Low | Medium | Backend validates constraints; frontend shows validation errors |

## Security Considerations

- `AdminRoute` guard checks `isAdmin` from JWT (client-side only — UI routing gate, not security boundary)
- Backend `require_admin` dependency re-validates on every admin API call
- **Red Team Fix #7:** 403 responses from admin API endpoints must redirect to `/` rather than rendering raw error — prevents revealing admin page structure to non-admins. Implement in `api.ts` interceptor: `if (error.response?.status === 403 && path.startsWith('/admin')) navigate('/')`
- Edit form constraints: XP >= 0, valid module_id (from modules list), band 0-9 — frontend validation only; backend enforces these too (Phase 2)

## Next Steps

- Phase 6 (Integration) may add real-time session monitoring for admins (future)
- Phase 7 (Polish) does NOT touch admin pages — they remain functional/minimal
