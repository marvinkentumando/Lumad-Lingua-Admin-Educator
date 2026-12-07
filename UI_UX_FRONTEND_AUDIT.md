# Lumad Lingua Web Application — Full UI/UX & Frontend Audit Report

- **Audit Date**: 2026-12-07
- **Scope**: Complete UI/UX, Accessibility (WCAG 2.2 AA), Responsive Design, Role-Based Workflows (Admin & Educator), and Frontend Architecture Audit
- **Verification Basis**:
  - **Confirmed CLI / Runtime Verification (Read-Only)**:
    - `npm run lint` (`tsc --noEmit`): **Passed** (exit code `0`).
    - `npm test -- --run`: **Passed** (`34/34` unit/integration tests passing in `tests/*.test.ts`).
    - `curl -sI http://localhost:3000`: **HTTP `200 OK`** confirmed (Vite/Express dev server active).
  - **Static Code Inspection**: Complete inspection of `index.html`, `src/main.tsx`, `src/index.css`, `src/App.tsx`, all `37` modules in `src/components/`, and supporting modules in `src/lib/`, `src/types/`, and `src/shared/`. Automated headless browser/Playwright/axe-core DOM rendering checks were not available in this CLI environment, so visual rendering, computed focus order, and responsive viewport reflow findings below are derived from static code inspection unless noted as CLI-verified.

---

## A. Executive Summary

- **Overall Frontend Quality**: **Good functional foundation with moderate-to-high UX, accessibility, and architectural debt.** The application delivers a rich dual-role curriculum, learner-monitoring, audio-asset, and NLP sentiment console with consistent custom surface tokens (`brand-card`, `brand-modal`, `brand-input`, `brand-btn-*`), lazy-loaded route views wrapped in an `ErrorBoundary` + `Suspense`, and solid role-scoped Firestore filtering (`educatorScopedDb` + `EDUCATOR_RESTRICTED_SECTIONS`).
- **General Usability**: Core workflows work well for happy paths, but multi-step workflows suffer from **silent error swallowing** in inline reorder/lock actions, **unsaved-changes data loss** when closing drawers or switching views, **missing pagination/sorting** on several high-volume tables, **unusable keyboard-only desktop sidebar expansion**, and **empty-state vs. zero-percent metric conflation** across telemetry cards.
- **Major Strengths**:
  1. Strong role-aware architecture (`admin` vs. `educator` + Admin "Educator Preview" mode) with route guarding in `src/App.tsx`.
  2. Thoughtful domain tooling: interactive lesson study preview (`LessonStudyModal`), activity simulator (`ActivityPreviewModal`), flashcard auto-detection & CSV imports across 5 entities, Supabase Storage audio waveform & batch auto-match (`AudioRecordingsView`), and curriculum health diagnostics (`CurriculumHealthModal`).
  3. Consistent typography (`Fredoka`, `Nunito`, `DM Mono`), warm cream/forest/gold design system in `src/index.css`, `prefers-reduced-motion` support, and responsive table/card fallbacks on key views (`UsersView`, `EducatorLearnersView`, `AuditLogsView`).
- **Major Weaknesses**:
  1. **Critical/High silent failure & data-loss gaps**: Reordering/lock toggles in `UnitsView` and `LessonsView` swallow promise rejections; `SlideOverDrawer` and `SettingsView` discard unsaved edits without confirmation; non-atomic `Promise.all` reorders risk duplicate ordering numbers.
  2. **Accessibility (WCAG 2.2 AA) gaps**: Desktop `Sidebar` expands only on mouse hover and collapsed icon buttons omit `aria-label` (leaving icon-only buttons without accessible names); multiple modals (`VocabularyView` Dart export, `SentimentDashboardView` bulk/benchmark modals) lack `role="dialog"`, `aria-modal`, `Escape` handlers, and focus traps; 14+ inputs/labels lack `htmlFor` or `aria-label`; light-mode `text-gold-700`/`text-semantic-green` small text and dark-mode toggle thumb fail contrast minimums.
  3. **Misleading zero metrics**: `0%` is displayed for Avg Mastery, Pass Rate, and Classroom averages even when `0` learner progress records or `0` quiz/pronunciation attempts exist.
  4. **Frontend scaling & duplication**: `SentimentDashboardView.tsx` is a `4,515`-line monolith; audio playback/SpeechSynthesis logic is duplicated across `6` components; `bg-forest-950/60` references an undefined CSS token (no dark backdrop scrim).

---

## B. Application Inventory

### 1. Entry Points & Routing Architecture
Routing is managed via client-side hash URLs (`#/section_id`) in `src/App.tsx` using `window.history.pushState`, `hashchange`, and `popstate` (plus query parameters for `?mode=...&oobCode=...` Firebase auth actions).

| Route / Entry State | Component | Access | Purpose |
|---|---|---|---|
| Unauthenticated / Blocked | `src/components/SignInView.tsx` | Public | Email/password & Google OAuth sign-in, password reset request |
| `?mode=resetPassword\|verifyEmail\|recoverEmail` | `src/components/AuthActionView.tsx` | Public / Tokenized | Custom Firebase `oobCode` handler |
| Authenticated (`mustChangePassword === true`) | `src/components/ForcePasswordChangeView.tsx` | Authenticated Staff | Enforced temporary password replacement before console access |
| `#/overview` | `src/components/OverviewView.tsx` | Admin, Educator | Role-specific summary dashboard, support queue, curriculum health / recent audit feed |
| `#/analytics_dashboard` | `src/components/AnalyticsDashboardView.tsx` | Admin, Educator | Cohort/learner mastery, quiz telemetry, pronunciation scores, XP correlation, CSV export |
| `#/users` | `src/components/UsersView.tsx` | **Admin only** | Unified directory (learners, educators, admins, progress-only orphans), provisioning, roles, bulk actions |
| `#/learners` | `src/components/EducatorLearnersView.tsx` | Educator (and Admin Preview) | Classroom-enrolled learner monitoring & support triage |
| `#/classrooms` | `src/components/EducatorClassroomsView.tsx` | Admin (governance) / Educator (full) | Classroom management, join codes, roster enrollment, curriculum/progress overview |
| `#/learning_units` | `src/components/UnitsView.tsx` | Admin (R/W), Educator (Read-only) | Unit catalog, ordering, lock states, CSV import |
| `#/lessons` | `src/components/LessonsView.tsx` | Admin (R/W), Educator (Read-only) | Lesson catalog, ordering, flashcards & study simulation, CSV import |
| `#/learning_activities` | `src/components/ActivitiesView.tsx` | Admin (R/W), Educator (Read-only) | Interactive activity CRUD (multiple choice, arrangement, listening, pronunciation), live preview |
| `#/vocabulary` | `src/components/VocabularyView.tsx` | Admin (R/W), Educator (Read-only) | Mansaka dictionary CRUD, audio/TTS preview, CSV import, Flutter `.dart` code export |
| `#/audio_recordings` | `src/components/AudioRecordingsView.tsx` | Admin (R/W), Educator (Read-only) | Supabase Storage audio library, waveform playback, upload, archive/trash, batch auto-match |
| `#/system_settings` | `src/components/SettingsView.tsx` | **Admin only** | Telemetry toggles, active pronunciation/sentiment model config, Apify server token vault |
| `#/sentiment_dashboard` | `src/components/SentimentDashboardView.tsx` | **Admin only** | Live Facebook/Apify scraping logs, model evaluation benchmarks, simulator, dictionaries, datasets |
| `#/audit_logs` | `src/components/AuditLogsView.tsx` | **Admin only** | Paginated audit trail with action/module/status/search filters and expandable JSON details |

### 2. Shared Layout, Modals & Supporting Modules
- **Layout Shell**: `src/App.tsx`, `src/components/Sidebar.tsx`, `src/components/TopNavbar.tsx`, `src/components/NotificationCenter.tsx`, `src/components/GlobalSearchModal.tsx`, `src/components/ErrorBoundary.tsx`, `src/components/SkeletonLoaders.tsx`.
- **Shared Overlays & Dialogs**: `src/components/SlideOverDrawer.tsx`, `src/components/ConfirmDialog.tsx`, `src/components/AccountModal.tsx`, `src/components/DataPortabilityModal.tsx`, `src/components/CurriculumHealthModal.tsx`.
- **Domain Modals & Widgets**: `src/components/LessonStudyModal.tsx`, `src/components/LessonFlashcardsModal.tsx`, `src/components/ActivityPreviewModal.tsx`, `src/components/AudioAssetSelect.tsx`, `src/components/AudioWaveformVisualizer.tsx`, plus 5 CSV import modals (`UnitsCsvImportModal.tsx`, `LessonsCsvImportModal.tsx`, `ActivitiesCsvImportModal.tsx`, `FlashcardsCsvImportModal.tsx`, `VocabularyCsvImportModal.tsx`).
- **Frontend Libs (`src/lib/`)**: `learningAnalytics.ts`, `educatorLearnerHelpers.ts`, `curriculumHealth.ts`, `firestoreService.ts`, `authService.ts`, `audioHelpers.ts`, `audioCatalog.ts`, `audioBatchMatch.ts`, `csvExport.ts`, `csvVocabulary.ts`, `csvActivities.ts`, `csvFlashcards.ts`, `mansakaClassifier.ts`, `sentimentEvaluation.ts`, `apifyPostHelpers.ts`, `facebookService.ts`, `lessonFlashcards.ts`, `vocabularyCache.ts`, `auditHelpers.ts`, `emailTemplates.ts`, `firebase.ts`, `supabaseClient.ts`, `supabaseStorage.ts`.

---

## C. Screen-by-Screen Audit

### 1. Application Shell (Sidebar & Top Navbar)
- **File paths**: `src/components/Sidebar.tsx`, `src/components/TopNavbar.tsx`, `src/components/GlobalSearchModal.tsx`, `src/components/NotificationCenter.tsx`, `src/App.tsx`
- **Purpose**: Persistent primary navigation, role preview switching, theme toggle, notifications, global search (`Ctrl+K`), data portability, and account menu.
- **Strengths**: Clean sticky header, unread notification filtering/marking, `Ctrl+K` global search across curriculum/users/classrooms, mobile drawer `Escape` close, and role-scoped nav groups.
- **Visual problems**: Section group headers (`Console`, `Curriculum`, `Language & Audio`, `Learners & Teaching`, `System`, `Teaching`, `Curriculum Reference`) are defined in `Sidebar.tsx:78-218` but never rendered (`Sidebar.tsx:263-318`), leaving only subtle horizontal borders that make `12` admin items feel flat when expanded. `index.html:6` and `src/main.tsx:8` display `"Lumad Lingua Admin"` even for Educator accounts.
- **Usability problems**: Desktop sidebar starts collapsed (`collapsed = true` at `Sidebar.tsx:51`) and **only expands on `onMouseEnter`** (`Sidebar.tsx:327-328`) with no pin/collapse toggle button; navigating to another control immediately collapses labels again. Sub-filters passed via `handleNavigate` (e.g., unit → lessons, learner → analytics) live in `App.tsx` React state rather than hash/URL query params, so page refresh or browser Back/Forward resets filter context. Mobile role preview switcher is buried inside the Account dropdown (`TopNavbar.tsx:251-279`).
- **Accessibility problems**:
  - **CRITICAL/HIGH**: When `isCollapsed` is true (`Sidebar.tsx:274-302`), the `<button>` omits text (`{!isCollapsed && ...}`) and only sets `title={item.label}`, providing **no `aria-label`**—screen readers announce unnamed buttons.
  - Active sidebar items omit `aria-current="page"` (`Sidebar.tsx:271-294`).
  - `TopNavbar.tsx:227-326` renders `role="menu"` and `role="menuitem"` without arrow-key keyboard navigation or returning focus to the trigger button on `Escape`.
  - Desktop sidebar has no keyboard control to expand labels (`Sidebar.tsx:326-334`).
- **Responsive issues**: `hidden sm:inline-flex` hides `Export & Import` on `<640px` (`TopNavbar.tsx:169`) and places it in the user dropdown (`TopNavbar.tsx:281-294`), though the role preview switcher disappears from the main bar below `md` (`768px`).
- **Technical issues**: `App.tsx` (`3,138` lines) centralizes auth, real-time subscriptions, CRUD handlers, seed logic, audit logging, and routing in a single monolithic root component.
- **Recommended improvements**: Add a visible collapse/pin toggle button in `Sidebar.tsx`, add `aria-label={item.label}` when collapsed + `aria-current="page"` on active items, render subtle group headings when expanded, support URL search params for cross-view filters, and sync `<title>` with active role/section.

### 2. Auth Flows (Sign In, Auth Action, Force Password Change)
- **File paths**: `src/components/SignInView.tsx`, `src/components/AuthActionView.tsx`, `src/components/ForcePasswordChangeView.tsx`
- **Purpose**: Staff authentication, self-service password reset / email verification handling, and first-login forced password rotation.
- **Strengths**: Clean split/centered cards, Google + Email/Password flows, password visibility toggles with `aria-label`, clear inline `role="alert"` error banners, and password strength rules in `ForcePasswordChangeView`.
- **Visual problems**: Low-risk polish only; `SignInView` brand imagery relies on `/assets/aistudio/Untitled_Design__4__64ed2115.png` (verified present in `public/assets/aistudio/`).
- **Usability problems**: `SignInView` password reset mode swaps inline without a persistent link back to normal sign-in state if a user enters an invalid email before switching; raw Firebase auth errors should consistently map to friendly remediation steps.
- **Accessibility problems**: Standard labels and alerts are generally well wired; ensure password-strength checklist items in `ForcePasswordChangeView` announce state changes or use `aria-describedby` linked to the password input.
- **Responsive issues**: Responsive single-column layout fits mobile cleanly (`max-w-md`, `p-4`).
- **Technical issues**: `App.tsx` handles URL `oobCode` parsing cleanly without requiring a heavy router.
- **Recommended improvements**: Link password requirement checklists via `aria-describedby` and ensure consistent focus placement on mode switch (Sign In ↔ Reset Password).

### 3. Overview Dashboard (`#/overview`)
- **File path**: `src/components/OverviewView.tsx`
- **Purpose**: Executive landing dashboard tailored separately for Admins (curriculum counts, learner averages, support queue, curriculum health quick-audit, recent audit logs) and Educators (active classrooms, enrolled learners, support queue, classroom health, curriculum reference summary).
- **Strengths**: Role-adaptive layout, one-click navigation into target sections, embedded `Curriculum Health` CTA for Admins (`App.tsx:2746-2748`), and direct refresh on audit preview.
- **Visual problems**: Compact and well spaced, though `0%` metric display looks identical to actual zero performance when empty.
- **Usability problems**:
  - **Empty vs. Zero Conflation (`OverviewView.tsx:71-77, 112-120, 137-145`)**: `masteryAvg`, `classMasteryAvg`, and `classMastery` evaluate to `0` (`0%`) when `progressForLearners.length === 0`, `cohort.length === 0`, or `classLearners.length === 0`. Admins/Educators cannot distinguish an unassessed/empty cohort from failing `0%` learners.
  - `needingSupport` (`OverviewView.tsx:122-130`) hard-caps at `6` rows; counts/deep-links should communicate `"Showing top 6 of N"`.
- **Accessibility problems**: Verify clickable summary cards/rows use native `<button>` elements rather than clickable `<div>` containers and consistently use `tabular-nums`.
- **Responsive issues**: Stat grid stacks cleanly (`grid-cols-1` → `sm:grid-cols-2` → `xl:grid-cols-4`).
- **Technical issues**: Computes all unit/classroom/learner aggregations inside `useMemo` on every `db` snapshot update—efficient at small-to-medium scale, though `App.tsx` passes full `db` snapshots.
- **Recommended improvements**: Render `—` with `"No progress data"` helper text when denominators are `0`; show total at-risk count alongside the top-6 support queue.

### 4. Analytics & Mastery Dashboard (`#/analytics_dashboard`)
- **File path**: `src/components/AnalyticsDashboardView.tsx`, helper `src/lib/learningAnalytics.ts`
- **Purpose**: Deep learning analytics covering Mastery Tiers, Unit Progress & Review Needs, Quiz Performance, Pronunciation Accuracy, XP-vs-Mastery Correlation, Per-Learner Mastery Breakdown, and Per-Lesson Telemetry, plus single-learner drill-down (`initialFocusUserId`) and CSV export.
- **Strengths**: Rich descriptive statistics (`mean`, `median`, `SD`, Pearson `r`), classroom & unit filtering, educator classroom scoping, focused learner banner, and CSV export with formula-injection sanitization (`sanitizeCsvCell`).
- **Visual problems**:
  - **Hardcoded light-mode Recharts colors (`AnalyticsDashboardView.tsx:555-625` and charts through line `1021`)**: Gridlines (`#E0CFA8`), axes (`#7A5C3A`), primary bars (`#1E3A22`), and tooltip styling use static light-mode hex codes, reducing legibility against dark-mode `#0E1B10` surfaces.
- **Usability problems**:
  - **Empty vs. Zero Conflation (`learningAnalytics.ts:408-445, 517-605, 747-789`)**: Returns `0%` for `avgMasteryPct`, `overallCompletionRatePct`, `passRatePct`, `perfectRatePct`, and `masteryDistribution` even when `progressRecordCount === 0` or `quizPerformance.stats.count === 0` / `pronunciationAnalytics.stats.count === 0`.
  - **No Date Range Filter**: Telemetry spans all-time data without `7d / 30d / Term / Custom` filtering.
  - **Unpaginated Tables**: Both `Learner Mastery & Support Breakdown` and `Per-Lesson Completion Telemetry` render all rows without pagination or column sorting.
- **Accessibility problems**: Recharts SVGs lack `role="img"`/`aria-label` or screen-reader data-table equivalents for charts (`Unit Progress`, `XP Correlation`, `Quiz/Pronunciation` histograms).
- **Responsive issues**: Charts use `ResponsiveContainer` with `initialDimension`, preventing zero-width collapse, though dense X-axis labels on narrow mobile widths (`<400px`) can clip/rotate awkwardly without interval control.
- **Technical issues**: `learningAnalytics.ts` recomputes full arrays across all progress/quiz/pronunciation events on filter changes; lacks memoized indexing for large (>1,000 learner) datasets.
- **Recommended improvements**: Introduce theme-aware chart palette tokens (light/dark), return `null` (display `—`) when attempt/progress denominators are `0`, add pagination + sorting to both telemetry tables, add date-range presets, and provide `<figcaption>`/`sr-only` data summaries for each chart.

### 5. User Management (`#/users`, Admin Only)
- **File path**: `src/components/UsersView.tsx`
- **Purpose**: Unified account governance across learners (`users`), staff/portal directory (`admins`), and orphaned `user_progress` records—supporting account provisioning, role switching, suspension, password resets, classroom enrollment viewing, and bulk role updates.
- **Strengths**: Unified deduplicated dataset merging 3 collections, self-demotion guardrails (`isCurrentUser`), bulk role update bar, separate mobile card view (`lg:hidden`) vs desktop table (`hidden lg:block`), paginated directory, and progress inspection deep-link.
- **Visual problems**: Inline role `<select>` (`UsersView.tsx:1140-1158`) omits `.brand-input` class, missing `select.brand-input option` dark-mode styling (`src/index.css:230`), causing unreadable `<option>` popups in dark mode on desktop browsers.
- **Usability problems**:
  - `UsersView.tsx:1196` gates the `Inspect Progress` button behind `user.role === 'learner' && user.hasLearnerProfile`, omitting `hasProgressOnly` orphan records that *do* have progress telemetry.
  - No column sorting (Name, XP, Streak, Role, Status) and no CSV export for the user directory.
  - Inline role `<select>` triggers immediate Firestore mutation on `onChange` (`UsersView.tsx:1143-1145`) without confirmation when promoting to `Administrator` or switching role, though self-change is blocked.
- **Accessibility problems**: `aria-label={`Change role for ${user.name}`}` is properly provided and desktop/mobile views handle smaller viewports well, though `SlideOverDrawer` lacks focus trapping.
- **Responsive issues**: Well handled via breakpoint split (`hidden lg:block` table / `lg:hidden` cards).
- **Technical issues**: `UsersView.tsx:234-250` creates a synthetic row for `currentUserId` when missing from `users`/`admins` **without setting `status: 'active'`** (relying on fallback `user.status === 'suspended' ? 'Suspended' : 'Active'`). `UsersView.tsx` is `1,494` lines and combines table, mobile cards, provisioning/edit drawer, bulk bar, and delete dialogs in one file.
- **Recommended improvements**: Add `brand-input` or dark-mode `<option>` styling to inline role `<select>`, enable `Inspect Progress` for `hasProgressOnly` learners, confirm Admin promotions, add column sorting + CSV export, and extract the User Drawer & Provisioning form into subcomponents.

### 6. Educator Learners (`#/learners`) & Classrooms (`#/classrooms`)
- **File paths**: `src/components/EducatorLearnersView.tsx`, `src/components/EducatorClassroomsView.tsx`, `src/lib/educatorLearnerHelpers.ts`
- **Purpose**: Educator monitoring of enrolled learners (`EducatorLearnersView`) and class/cohort management, join codes, roster enrollment, and Admin governance view (`EducatorClassroomsView`).
- **Strengths**: Clear summary KPIs, search + classroom/school-year/support filters, pagination + responsive card fallback in `EducatorLearnersView`, clear at-risk flags (`mastery < 50 || streak === 0`), classroom archive/restore, join code sharing, and instant learner lookup by UID/email.
- **Visual problems**: `EducatorClassroomsView.tsx:1243, 1283` and `EducatorLearnersView` use `text-gold-700` on light `#FFFDF8` / tinted backgrounds (paired with `dark:text-gold-400`), which drops below `4.5:1` contrast in light mode for small `11px–12px` join codes and labels.
- **Usability problems**:
  - **Zero vs. No-Data Conflation**: `EducatorClassroomsView.tsx:810-818` sets `avgMastery = 0` when `enrolled.length === 0`; `EducatorLearnersView.tsx:137-140` sets `avgMastery = 0` when `allLearnerRows.length === 0`.
  - No CSV export or column sorting on `EducatorLearnersView`.
  - `EducatorClassroomsView.tsx` (`1,747` lines) packs classroom list, create/edit drawer, roster manager modal/drawer, and curriculum reference into one component without pagination if an admin/educator manages >30 classrooms.
- **Accessibility problems**: Verify `EducatorClassroomsView` custom modals/drawers restore focus cleanly; join-code copy feedback should use polite `aria-live` status announcements consistently.
- **Responsive issues**: Classroom cards (`grid-cols-1 lg:grid-cols-2`) and learner cards (`lg:hidden`) adapt well; verify roster enrollment tables inside drawers scroll horizontally without clipping action buttons.
- **Technical issues**: `EducatorClassroomsView.tsx` is oversized (`1,747` lines) and mixes educator operational mode with `adminGovernanceOnly` mode via branching flags.
- **Recommended improvements**: Show `—` for empty classroom/cohort averages, darken light-mode `gold-700` text accents to `gold-800`, add learner CSV export + sorting, and split `EducatorClassroomsView` roster drawer into its own module.

### 7. Learning Units (`#/learning_units`)
- **File paths**: `src/components/UnitsView.tsx`, `src/components/UnitsCsvImportModal.tsx`
- **Purpose**: Manage curriculum units, ordering (`unitNumber`), lock/unlock availability (`isUnlocked`), bulk CSV import, and drill-down into Unit Lessons.
- **Strengths**: Clean unit cards showing lesson/activity counts, quick filter pills (`all`, `unlocked`, `locked`), search, and dedicated `UnitsCsvImportModal` with dry-run validation.
- **Visual problems**: `UnitsCsvImportModal.tsx:322` uses low-contrast light-mode status colors (`text-gold-700` / `text-semantic-green`).
- **Usability problems**:
  - **CRITICAL / HIGH — Silently Swallowed Errors**: `handleToggleLock` (`UnitsView.tsx:124-130`) and `handleMoveUnit` (`UnitsView.tsx:134-160`) wrap `onUpdate` in empty `catch {}` blocks commented `// Error surfaced via parent alert banner`. However, `App.tsx:1552-1586` (`handleUpdate`) **never** calls `setError(...)`—it throws to callers! Failures on lock toggle or reorder disappear completely silently.
  - **Non-Atomic Reorder (`UnitsView.tsx:149-154`)**: Fires `Promise.all` with two separate `onUpdate` calls; partial failure leaves two units with identical `unitNumber`.
  - Reordering disables silently when searching or filtering without inline explanation.
  - No unsaved-changes confirmation when closing the edit `SlideOverDrawer`.
- **Accessibility problems**: Up/Down move buttons and lock toggle buttons should expose clear disabled/state announcements; drawer lacks focus trap.
- **Responsive issues**: Responsive card grid; no major horizontal overflow on card list.
- **Technical issues**: Needs atomic batch reorder in `firestoreService.ts` and proper error banner/toast propagation in `UnitsView`.
- **Recommended improvements**: Surface catch errors via `onNotify`/error state, convert dual `onUpdate` swap into a single Firestore `writeBatch`, add unsaved-changes guard on drawer close, and add a tooltip/hint explaining why reorder controls hide during active filtering.

### 8. Lessons, Study Preview & Flashcard Builder (`#/lessons`)
- **File paths**: `src/components/LessonsView.tsx`, `src/components/LessonStudyModal.tsx`, `src/components/LessonFlashcardsModal.tsx`, `src/components/LessonsCsvImportModal.tsx`, `src/components/FlashcardsCsvImportModal.tsx`
- **Purpose**: Manage lessons within units, lesson ordering, XP rewards, interactive multi-step Lesson Study simulator (`LessonStudyModal`), curated flashcard authoring + preview (`LessonFlashcardsModal`), and CSV imports.
- **Strengths**: Rich 3-step `LessonStudyModal` (Overview → Flip Flashcards → Interactive Practice Quiz), smart auto-detection of flashcards from vocabulary & activities, and live flip preview inside `LessonFlashcardsModal`.
- **Visual problems**: `LessonStudyModal.tsx:415-424, 452, 465` uses hardcoded light colors (`text-forest-500`, `text-gold-800`, `bg-gold-100`) and `LessonStudyModal.tsx:589, 978` / `LessonsCsvImportModal.tsx:335` have inconsistent dark/light tint tokens.
- **Usability problems**:
  - **Silently Swallowed Error & Non-Atomic Reorder (`LessonsView.tsx:153-181`)**: Identical empty `catch {}` bug as `UnitsView` and non-atomic `Promise.all` swap of `lessonOrder`.
  - `LessonFlashcardsModal` edits a complex multi-card deck + CSV append/replace without unsaved-changes warning on Backdrop/Close click (`Cancel` / `X`).
  - No pagination if curriculum scales past 50+ lessons.
- **Accessibility problems**:
  - `LessonStudyModal.tsx:446-475` stepper/tab buttons lack `role="tablist"`, `role="tab"`, and `aria-selected`; similarly `LessonFlashcardsModal` right-pane tabs lack ARIA tablist semantics.
  - `LessonStudyModal` (`fixed inset-0` overlay) and `LessonFlashcardsModal` (`1,315` lines) lack `Escape` key closing and focus trapping.
- **Responsive issues**: `LessonFlashcardsModal` two-pane editor + preview works on desktop but becomes cramped on small laptops/tablets (`<1024px`).
- **Technical issues**: Duplicate Web Speech API / `<audio>` playback code inside both `LessonStudyModal` and `LessonFlashcardsModal`.
- **Recommended improvements**: Fix silent `catch {}` and make reorder atomic, wire `role="tablist"`/`role="tab"`/`aria-selected` + `Escape`/focus trap on study & flashcard modals, add dirty-state confirm before discarding flashcard edits, and consolidate audio playback into a shared hook/service.

### 9. Learning Activities & Live Preview (`#/learning_activities`)
- **File paths**: `src/components/ActivitiesView.tsx`, `src/components/ActivityPreviewModal.tsx`, `src/components/ActivitiesCsvImportModal.tsx`
- **Purpose**: Author and test interactive learning exercises (`multipleChoice`, `wordArrangement`, `listening`, `pronunciation`) with distractors, audio linking (`AudioAssetSelect`), CSV import, and mobile-like interactive preview (`ActivityPreviewModal`).
- **Strengths**: Type-specific conditional editors, inline target validation (e.g., pronunciation required fields), interactive answer testing in `ActivityPreviewModal`, and scoped `"Delete Filtered"` vs `"Delete All"` modal (`ActivitiesView.tsx:1164-1215`).
- **Visual problems**: `ActivityPreviewModal.tsx:150, 200` uses `text-gold-700` (paired with `dark:text-gold-400`) and `text-semantic-green` (`~2.6:1` on light `#FFFDF8`).
- **Usability problems**:
  - **No Pagination**: `ActivitiesView.tsx` renders the entire filtered list at once—degrading DOM performance as activities grow across multiple units.
  - **No Reordering UI**: While `activityOrder` exists in the schema, there is no Up/Down reorder button (unlike Units and Lessons), forcing manual numeric editing in the drawer.
  - `ActivityPreviewModal.tsx:104` applies `select-none` across the entire modal wrapper, preventing users/admins from copying Mansaka/English prompt text during QA checks.
- **Accessibility problems**: `ActivitiesView.tsx:1165` (`deleteAllOpen`) and `ActivityPreviewModal.tsx:100` render `role="dialog"`/`aria-modal="true"` without focus trapping or explicit `Escape` key handler in `ActivityPreviewModal`.
- **Responsive issues**: Word-arrangement token chips wrap properly, though long forms inside `SlideOverDrawer` (`max-w-xl`) require heavy vertical scrolling on mobile.
- **Technical issues**: `ActivitiesView.tsx` (`1,300` lines) duplicates audio playback/TTS logic and form validation could use schema-level typing instead of ad-hoc checks.
- **Recommended improvements**: Add pagination and reorder controls to `ActivitiesView`, remove global `select-none` from `ActivityPreviewModal` (keep only on interactive drag/tap tokens if needed), fix `text-semantic-green` → `text-semantic-green-dark`, and add focus trap + `Escape` support.

### 10. Mansaka Dictionary / Vocabulary (`#/vocabulary`)
- **File paths**: `src/components/VocabularyView.tsx`, `src/components/VocabularyCsvImportModal.tsx`
- **Purpose**: Manage Mansaka vocabulary dictionary entries (headword, pronunciation, part of speech, English translation, example sentences, multiple audio recordings), CSV bulk import, and Flutter `.dart` code export.
- **Strengths**: Multi-recording audio selector (`AudioAssetSelect`), category/POS filtering, CSV import preview, and practical Flutter Dart repository code generator (`VocabularyView.tsx:1443-1494`).
- **Visual problems**:
  - **Broken Scrim (`VocabularyView.tsx:1444`)**: Uses `bg-forest-950/60`, which is **undefined** in `src/index.css:42-51` (`forest-50` to `forest-900` only). As a result, the Flutter export modal opens over a completely transparent un-dimmed backdrop.
  - `VocabularyView.tsx:886` (`hover:bg-gold-50/50`) is not included in the `.dark` override list in `src/index.css:249-255` (which only maps `bg-gold-50`, `bg-gold-50/60`, `bg-gold-50/70`), causing an overly bright hover flash in dark mode.
- **Usability problems**: No column sorting or CSV export button on the main vocabulary table (despite having CSV import and Dart export).
- **Accessibility problems**:
  - **Flutter Export Modal (`VocabularyView.tsx:1443-1494`)**: Missing `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` key dismissal, backdrop-click close, focus trap, and `aria-label` on the close (`X`) button (`VocabularyView.tsx:1456-1462`).
- **Responsive issues**: Code `<pre>` inside the Flutter modal handles scrolling (`max-h-96 overflow-auto`), though footer action text + buttons (`VocabularyView.tsx:1471-1491`) omit `flex-wrap` and can crowd narrow mobile screens.
- **Technical issues**: `VocabularyView.tsx` (`1,498` lines) includes yet another inline audio/TTS player implementation.
- **Recommended improvements**: Replace `bg-forest-950/60` with `bg-forest-900/60`, add full dialog ARIA + `Escape` + close `aria-label` to the Flutter modal, add `flex-wrap` to modal footer, add table sorting/CSV export, and fix `.dark` `hover:bg-gold-50/50`.

### 11. Audio Recordings Library (`#/audio_recordings`)
- **File paths**: `src/components/AudioRecordingsView.tsx`, `src/components/AudioAssetSelect.tsx`, `src/components/AudioWaveformVisualizer.tsx`
- **Purpose**: Manage Supabase Storage pronunciation clips—waveform auditioning, recording/uploading, soft-archiving/restoring, usage cross-referencing (words, activities, flashcards), and batch auto-matching (`autoMatchOpen`).
- **Strengths**: Live waveform canvas visualizer (`AudioWaveformVisualizer`), usage impact notice on delete (`AudioRecordingsView.tsx:2299-2305`), archive/restore safety, and intelligent filename/folder batch auto-matching (`AudioRecordingsView.tsx:2315-2475`).
- **Visual problems**: `AudioWaveformVisualizer.tsx:96` uses `text-gold-700 dark:text-gold-400` (low contrast in light mode); `AudioRecordingsView.tsx:2277` uses `text-gold-600` on decorative icon (acceptable only because `aria-hidden="true"` is set).
- **Usability problems**: Extremely large single file (`2,479` lines) handling upload, waveform, list, linking drawer, batch auto-match modal, and archive views; bulk operations lack granular progress feedback on large batches.
- **Accessibility problems**:
  - `AudioRecordingsView.tsx:1965`: Word-search `<input>` inside the upload/linking drawer lacks an associated `<label>` or `aria-label`.
  - Auto-match modal (`AudioRecordingsView.tsx:2315-2475`) has `role="dialog"`/`aria-modal="true"`/`aria-labelledby`, but lacks an `Escape` listener and focus trap.
- **Responsive issues**: Auto-match candidate rows wrap cleanly (`flex-wrap`); `AudioWaveformVisualizer` should be verified on `<360px` screens for control button wrap.
- **Technical issues**: Duplicated audio decoding/HTML5 `<audio>` lifecycle management alongside `AudioAssetSelect` and `VocabularyView`.
- **Recommended improvements**: Add `aria-label` to the drawer search input, add `Escape`/focus-trap support to the auto-match modal, extract upload & auto-match sub-modals into standalone files, and share a unified audio player context/hook.

### 12. System Settings (`#/system_settings`, Admin Only)
- **File path**: `src/components/SettingsView.tsx`
- **Purpose**: Configure app-wide telemetry toggles, active pronunciation algorithm, default sentiment classification algorithm, and server-side Apify token failover vault.
- **Strengths**: Never exposes write-only secrets back to the browser (`maskedToken`), supports primary + failover tokens with promote/remove actions, detects ephemeral serverless storage (`ephemeralRuntime`), and clearly tracks dirty state (`isDirty` at line `684`).
- **Visual problems**:
  - **Dark-Mode Switch Contrast Failure (`SettingsView.tsx:472-482`)**: Active `<button role="switch">` sets `dark:bg-gold-500` (`#FFC200`) with a `bg-white` (`#FFFFFF`) thumb, yielding `~1.67:1` contrast (fails WCAG 2.2 AA 1.4.11 Non-text Contrast `3:1`).
- **Usability problems**:
  - **Unsaved Changes Lost on Navigation (`SettingsView.tsx:684`)**: Although `isDirty` tracks pending configuration edits, navigating away via `Sidebar` or `TopNavbar` discards edits without any confirmation prompt.
- **Accessibility problems**:
  - `SettingsView.tsx:597-617`: The `<label htmlFor="apify-token-input">` points to the token field, leaving the adjacent `#apify-token-label` `<input>` (`SettingsView.tsx:608`) without any `<label htmlFor>` or `aria-label`.
- **Responsive issues**: `sm:grid-cols-12` grid stacks cleanly to 1 column on mobile.
- **Technical issues**: Manages both Firestore settings (`onSave`) and REST server token endpoints (`/api/admin/apify-tokens`), creating two different save lifecycles inside one card (`Add` saves token immediately while top switches require clicking bottom `Save Settings`).
- **Recommended improvements**: Darken switch thumb in dark mode (e.g., `dark:bg-forest-900` when checked on `gold-500`), add `aria-label` or `<label htmlFor="apify-token-label">`, lift or register `isDirty` guard with `App.tsx` navigation, and clarify visually that Token `Add/Remove` applies immediately vs. bottom `Save Settings`.

### 13. Sentiment Dashboard (`#/sentiment_dashboard`, Admin Only)
- **File path**: `src/components/SentimentDashboardView.tsx`
- **Purpose**: Real-time Facebook/Apify scraping logs, sentiment classifier evaluation & confusion matrix, interactive live tester/simulator, keyword dictionary editor + bulk importer, and custom ground-truth benchmark dataset manager.
- **Strengths**: Comprehensive NLP tooling (multi-model comparison, confusion matrix, Mansaka language classification diagnostics, template CSV downloads, debounced/deduplicated post processing).
- **Visual problems**:
  - **CRITICAL / HIGH — Widespread Contrast Failures (`SentimentDashboardView.tsx:1957, 1986, 2020, 2223, 2226, 2664, 2672, 2726, 2734, 2802, 2804, 2811, 2909, 3086, 3089, 3102, 3105, 3234, 3236, 3435-3450, 3613-3628, 4213, 4237, 4286, 4419`)**: Extensive use of `text-semantic-green` (`#3DAF5C`, `~2.6:1` on cream/white) and `text-gold-700` (`#B88500`, `~3.1:1` on cream/white) for normal-sized text, table headers, KPI labels, and buttons in light mode.
  - **Broken Modal Backdrop (`SentimentDashboardView.tsx:4180, 4353`)**: Uses undefined `bg-forest-950/60`, resulting in zero backdrop dimming on both the Bulk Keyword Modal and Add Benchmark Sentence Modal.
  - Dark-mode Recharts strokes/fills and `bg-white/70` light overlays need systematic harmonization.
- **Usability problems**:
  - **Unpaginated Large Tables**: Live Logs renders up to `250` rows and Benchmark Table renders all ground-truth rows without pagination.
  - High UI density (`5` distinct tools inside one view) makes navigation within the dashboard heavier than needed.
- **Accessibility problems**:
  - **Missing Tab Semantics (`SentimentDashboardView.tsx:1776`)**: Header tab strip lacks `role="tablist"`, `role="tab"`, and `aria-selected`.
  - **11+ Unassociated Labels (`SentimentDashboardView.tsx:4206, 4249, 4279, 4382, 4396, 4410`, plus simulator/dataset controls)**: Multiple `<label>` elements omit `htmlFor` and do not wrap their `<textarea>`/`<input>`.
  - **Broken Dialog ARIA (`SentimentDashboardView.tsx:4179, 4352`)**: Both custom modals lack `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` handlers, focus traps, and close `aria-label` (at `4193-4200`).
- **Responsive issues**:
  - **Mobile Horizontal Overflow (`SentimentDashboardView.tsx:1776`)**: Top tab strip uses `inline-flex items-center gap-1` without `flex-wrap` or `overflow-x-auto`, overflowing off small mobile viewports (`<640px`).
- **Technical issues**: **CRITICAL architectural bottleneck**: `SentimentDashboardView.tsx` is `4,515` lines (`206 KB`) combining 5 tabs, 2 modals, Firestore listeners, Apify polling, and `localStorage` persistence in one file—hindering maintainability, code splitting, and testability.
- **Recommended improvements**: Decompose into `5` tab subcomponents + `2` modal components; fix `bg-forest-950/60` → `bg-forest-900/60`; replace `text-semantic-green`/`text-gold-700` on light backgrounds with `text-semantic-green-dark`/`text-gold-800`; make tab strip `overflow-x-auto max-w-full` with proper ARIA `tablist`; associate all `<label htmlFor>` attributes; paginate logs & benchmarks.

### 14. Audit Log (`#/audit_logs`, Admin Only)
- **File path**: `src/components/AuditLogsView.tsx`
- **Purpose**: Paginated, filterable activity log of all admin & educator mutations, security events, and failures with expandable JSON metadata (`Inspect`).
- **Strengths**: Cursor-based server pagination (`Load More` + client page controls), action/module/status/search filters, responsive mobile card fallback, and clear status badges (`success` / `failed`).
- **Visual problems**: Clean overall; `hover:bg-gold-50/70` is covered in `src/index.css:253` for dark mode.
- **Usability problems**: Lacks date-range filtering and CSV/JSON export for compliance reporting.
- **Accessibility problems**: `Inspect` row-expansion button (`AuditLogsView.tsx:375`) omits `aria-expanded={isExpanded}`.
- **Responsive issues**: Good desktop table vs. mobile card split; expanded JSON payload `<pre>` should enforce `overflow-x-auto` so long strings don't stretch narrow cards.
- **Technical issues**: Merges live local audit events with Firestore paged logs cleanly in `App.tsx`.
- **Recommended improvements**: Add `aria-expanded={isExpanded}` and `aria-controls` on `Inspect` buttons, plus date filter and CSV export.

### 15. Shared Utility Modals (`AccountModal`, `DataPortabilityModal`, `CurriculumHealthModal`, `GlobalSearchModal`, `ConfirmDialog`, `SlideOverDrawer`)
- **File paths**: `src/components/AccountModal.tsx`, `src/components/DataPortabilityModal.tsx`, `src/components/CurriculumHealthModal.tsx`, `src/components/GlobalSearchModal.tsx`, `src/components/ConfirmDialog.tsx`, `src/components/SlideOverDrawer.tsx`
- **Summary Findings**:
  - `AccountModal.tsx:307-314`: Display Name `<input>` has `placeholder="Your full name"` and heading `<h3>Display Name</h3>` above it, **without** a `<label htmlFor>` or `aria-label`.
  - `SlideOverDrawer.tsx`: Correctly implements `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` close, and initial focus (`panelRef.current?.focus()`), **but** lacks a keyboard focus trap (pressing `Tab` escapes into the page behind the backdrop) and lacks an `onBeforeClose` / `hasUnsavedChanges` confirmation hook.
  - `ConfirmDialog.tsx`: Supports error alerts and loading disabled states well; minor polish—also lacks a focus trap and focus restoration back to the trigger element on close.
  - `CurriculumHealthModal.tsx`: High-value admin feature for detecting empty units/lessons and missing audio links; ensure all jump links properly close modal and route cleanly.
  - `DataPortabilityModal.tsx`: Full JSON backup export/import + sample data seeding; destructive overwrite/seed flows properly require confirmation, though `text-gold-700` accents should be tightened for light-mode AA contrast.

---

## D. Role-Based Workflow Audit

### 1. Administrator Workflows
| Workflow | Path / Screens | Efficiency & Accuracy Assessment | Gaps / Friction |
|---|---|---|---|
| **User Onboarding & Role Governance** | `Users` → Provision User → Role/Status Update → `Audit Log` | Strong: Server-backed provisioning sets `mustChangePassword` & rollback on email failure; unified view includes orphan progress docs. | Cannot inspect progress for `hasProgressOnly` orphans (`UsersView.tsx:1196`); inline role `<select>` lacks confirmation on Admin elevation and breaks dark-mode `<option>` styling; no CSV export. |
| **Curriculum Authoring (Unit → Lesson → Flashcard → Activity)** | `Learning Units` → `Lessons` → `Activities` + `Curriculum Health` | Strong drill-down buttons (`Open Lessons` → `Open Activities`), CSV imports across all 4 entities, and interactive study/activity previews. | **Silent failures** if lock toggle or reorder fails (`UnitsView`/`LessonsView`); non-atomic reorder risk; filter context lost on browser refresh; no pagination or reordering UI in `ActivitiesView`; closing drawers loses edits without prompt. |
| **Dictionary & Audio Sync** | `Vocabulary` ↔ `Audio Recordings` (Upload / Batch Auto-Match) | Very Strong: Batch Auto-Match links recordings to vocabulary by exact filename/folder/prefix; delete warns about linked words/activities. | Dart Export modal (`VocabularyView`) has invisible backdrop (`bg-forest-950/60`) and missing dialog ARIA/Escape; duplicated audio player code causes slight behavioral variance across views. |
| **Learning Analytics & System Tuning** | `Analytics & Mastery` / `System Settings` / `Sentiment Dashboard` | Rich telemetry & configurable classifier/Apify tokens. | Analytics shows `0%` instead of `—` on zero data and lacks date-range filters; `SettingsView` loses unsaved changes on route switch; `SentimentDashboardView` suffers from contrast issues, mobile tab overflow, and monolithic UI density. |

### 2. Educator Workflows
| Workflow | Path / Screens | Efficiency & Accuracy Assessment | Gaps / Friction |
|---|---|---|---|
| **Role Scoping & Access Protection** | `Sidebar`, `TopNavbar`, `App.tsx` | Solid: `EDUCATOR_RESTRICTED_SECTIONS` blocks `#/users`, `#/system_settings`, `#/sentiment_dashboard`, `#/audit_logs` both in nav and on direct URL hash access, redirecting to `#/overview`. Firestore data is scoped via `educatorScopedDb`. | Browser `<title>` (`index.html:6`) and `ErrorBoundary` fallback (`src/main.tsx:8`) still say `"Lumad Lingua Admin"`, which feels off-brand for educators. |
| **Classroom Setup & Student Enrollment** | `My Classrooms` → Create Class / Share Join Code / Lookup Student | Efficient: Lookup by exact UID/email blocks staff/suspended accounts (`lookupLearnerByIdentifier`); join code generation handles collision avoidance (`generateUniqueJoinCode`). | Empty classrooms display `0% Avg Mastery` (`EducatorClassroomsView.tsx:810-818`), misleading educators before students join or finish a lesson; join-code text uses low-contrast `text-gold-700` in light mode. |
| **At-Risk Learner Triage & Progress Inspection** | `Overview` → `My Learners` → `Inspect Progress` (`Analytics & Mastery`) | Very Good: Clear support flags (`mastery < 50%` or `0-day streak`), classroom/school-year filters, pagination, and deep-link to single-learner mastery breakdown. | `Overview` shows top 6 at-risk learners without clearly stating `"X total need support"`; `My Learners` lacks column sorting & CSV export; `Analytics` lacks date filtering to measure week-over-week progress. |
| **Curriculum Reference Lookup** | `Learning Units`, `Lessons` (Study Preview), `Activities` (Preview), `Dictionary`, `Audio` | Good: Read-only mode hides destructive/create actions cleanly while retaining Study Preview & Activity Preview for teaching prep. | Empty-database or filtered sub-states reset on full page reload because filters are not persisted in URL hash query params. |

---

## E. Design System Assessment

1. **Color Palette (`src/index.css:5-81`)**:
   - Cohesive dual-theme palette (`--cream-bg: #FEF8ED` / `.dark #071008`, `--cream-surface: #FFFDF8` / `.dark #0E1B10`, Forest greens `#030A04`–`#E8F4EA`, Gold `#4A2E00`–`#FFFDF5`, Semantic accents).
   - **Token Bugs**:
     - `bg-forest-950/60` is used in 3 modals (`VocabularyView.tsx:1444`, `SentimentDashboardView.tsx:4180, 4353`) even though `--color-forest-950` is **not defined** in `@theme`.
     - Light-mode small text frequently uses `text-gold-700` (`#B88500`, `~3.1:1`) and `text-semantic-green` (`#3DAF5C`, `~2.6:1`) against `#FFFDF8` instead of `text-gold-800`/`text-gold-900` and `text-semantic-green-dark` (`#227B3B`, `~5.2:1`).
     - Dark-mode `.dark` overrides (`src/index.css:249-363`) cover many utility classes globally, while leaving gaps on unmapped opacity classes (`hover:bg-gold-50/50`) and native `<select>` without `.brand-input`.
     - `SettingsView.tsx:474-479` switch thumb (`bg-white`) on `dark:bg-gold-500` yields `~1.67:1` contrast.
2. **Typography (`src/index.css:38-40, 95-101`, `index.html:21`)**:
   - `Fredoka` (`display`), `Nunito` (`sans`), and `DM Mono` (`mono`) give distinctive warmth and clear numeric alignment when paired with `.tabular-nums`. However, `tabular-nums` is applied inconsistently across tables and metric cards.
3. **Spacing, Cards, Modals & Buttons (`src/index.css:105-212`)**:
   - Tactile 3D-bevel `.brand-card` (`20px` radius), `.brand-modal` (`28px` radius), `.brand-btn-primary`, `.brand-btn-gold`, `.brand-btn-secondary`, and `.brand-btn-danger` create strong visual identity and clear hierarchy.
   - Note: `SentimentDashboardView.tsx:4181, 4354` and `VocabularyView.tsx:1445` use `.brand-card` instead of `.brand-modal` for modal dialogs.
4. **Tables & Forms**:
   - Tables have responsive padding and hover states, plus dedicated mobile card layouts on `UsersView`, `EducatorLearnersView`, and `AuditLogsView`. Missing: standardized shared `<DataTable>` / `<Pagination>` / `<EmptyState>` primitives (pagination and table chrome are re-implemented manually per file).
   - Forms share `.brand-input`, though required-field `*` indicators, inline validation patterns, and `<label htmlFor>` discipline vary significantly between newer views (`AccountModal` / `ForcePasswordChangeView`) and older/dense ones (`SentimentDashboardView`).

---

## F. Responsive & Accessibility Report

### Responsive Breakpoints Audit (Static Inspection)
- **Large & Standard Desktop (`1280px–1440px+`)**: `max-w-[1440px]` container (`App.tsx:2610`), sticky `TopNavbar`, `w-20` → `w-64` hover sidebar. Well balanced, except mouse-hover-only sidebar expansion causes horizontal layout jitter when moving toward main content edges.
- **Small Laptop (`1024px–1279px`)**: `lg:` triggers desktop sidebar; `TopNavbar` hides email string and `Export & Import` text label below `xl:` (`TopNavbar.tsx:172, 215`), keeping header clean. Two-pane `LessonFlashcardsModal` and dense charts become tight around `1024px`.
- **Tablet (`640px–1023px`)**: Mobile slide-out sidebar (`lg:hidden`) works via hamburger menu (`TopNavbar.tsx:98-105`); `UsersView`, `EducatorLearnersView`, and `AuditLogsView` switch to card grids (`lg:hidden`). `ActivitiesView` and `VocabularyView` tables rely on horizontal scrolling wrappers.
- **Mobile (`320px–639px`)**:
  - **Confirmed Overflow Defect**: `SentimentDashboardView.tsx:1776` top tab strip lacks `flex-wrap` or `overflow-x-auto`, overflowing off-screen on narrow phones.
  - `VocabularyView.tsx:1471-1491` Flutter modal footer lacks `flex-wrap`.
  - Role preview switcher moves into Account dropdown below `md:` (`TopNavbar.tsx:251-279`).

### WCAG 2.2 AA Accessibility Findings
| WCAG Criterion | Finding | Location(s) |
|---|---|---|
| **1.1.1 / 4.1.2 Name, Role, Value** | Collapsed desktop sidebar buttons have no accessible text (`<span>` hidden, only `title` set, no `aria-label`). | `Sidebar.tsx:274-302` |
| **4.1.2 Name, Role, Value** | Missing `aria-current="page"` on active sidebar nav item; missing `aria-expanded` on Audit Log `Inspect` toggle; missing `role="tablist"`/`role="tab"`/`aria-selected` on Sentiment & LessonStudy tabs. | `Sidebar.tsx:271`, `AuditLogsView.tsx:375`, `SentimentDashboardView.tsx:1776`, `LessonStudyModal.tsx:446` |
| **4.1.2 / 2.1.2 Modals & Dialogs** | Custom modals missing `role="dialog"`, `aria-modal="true"`, `Escape` close, focus trap, or close `aria-label`; `SlideOverDrawer` lacks focus trap. | `VocabularyView.tsx:1443`, `SentimentDashboardView.tsx:4179, 4352`, `SlideOverDrawer.tsx` |
| **1.3.1 / 3.3.2 Form Labels** | 14+ inputs/controls lack `<label htmlFor>` or `aria-label`. | `AccountModal.tsx:307`, `SettingsView.tsx:608`, `AudioRecordingsView.tsx:1965`, `SentimentDashboardView.tsx:4206+` |
| **1.4.3 Contrast (Minimum)** | Light-mode `text-semantic-green` (`~2.6:1`) and `text-gold-700` (`~3.1:1`) fail `4.5:1` on small text/labels across multiple modules. | `SentimentDashboardView.tsx` (20+ places), `ActivityPreviewModal.tsx:150, 200`, `EducatorClassroomsView.tsx:1243`, `LessonsCsvImportModal.tsx:335`, `UnitsCsvImportModal.tsx:322` |
| **1.4.11 Non-text Contrast** | Dark-mode switch thumb (`bg-white`) on `dark:bg-gold-500` (`#FFC200`) = `~1.67:1` (< `3:1`). | `SettingsView.tsx:474-479` |
| **2.1.1 Keyboard** | Desktop sidebar cannot be expanded via keyboard (hover-only `onMouseEnter`); `TopNavbar` menu lacks arrow-key navigation. | `Sidebar.tsx:327-328`, `TopNavbar.tsx:227-326` |
| **1.1.1 / 1.3.1 Charts** | Recharts visualizations have no accessible text summary or tabular alternative. | `AnalyticsDashboardView.tsx:550+`, `SentimentDashboardView.tsx` |
| **2.3.3 Motion** | Properly supported via `@media (prefers-reduced-motion: reduce)`. | `src/index.css:369-376` |

---

## G. Technical Frontend Findings

1. **Component Monoliths**:
   - `SentimentDashboardView.tsx` (`4,515` lines), `App.tsx` (`3,138` lines), `AudioRecordingsView.tsx` (`2,479` lines), `EducatorClassroomsView.tsx` (`1,747` lines), `VocabularyView.tsx` (`1,498` lines), `UsersView.tsx` (`1,494` lines), `AnalyticsDashboardView.tsx` (`1,440` lines), `LessonFlashcardsModal.tsx` (`1,315` lines), `ActivitiesView.tsx` (`1,300` lines), `LessonStudyModal.tsx` (`1,265` lines). These exceed modular boundaries, mixing UI rendering, CSV parsing, storage calls, and analytics state.
2. **Code Duplication**:
   - **6 independent audio / Web Speech API playback implementations** (`VocabularyView`, `AudioAssetSelect`, `AudioRecordingsView`, `LessonFlashcardsModal`, `LessonStudyModal`, `ActivityPreviewModal`) risk audio overlap when switching modals/tabs or inconsistent browser fallback handling.
   - **5 structurally parallel CSV import modals** (`UnitsCsvImportModal`, `LessonsCsvImportModal`, `ActivitiesCsvImportModal`, `FlashcardsCsvImportModal`, `VocabularyCsvImportModal`) duplicate modal chrome, dropzone handling, and summary previews.
   - **3 separate pagination & filter bar implementations** across `UsersView`, `EducatorLearnersView`, and `AuditLogsView` (while `ActivitiesView`, `AnalyticsDashboardView` tables, and `SentimentDashboardView` tables omit pagination altogether).
3. **State & Error Handling**:
   - `App.tsx:1552-1586` (`handleUpdate`) throws errors rather than calling `setError(...)`, causing empty `catch {}` blocks in `UnitsView.tsx:127, 155` and `LessonsView.tsx:176` to fail silently.
   - Reordering two entities via `Promise.all` (`UnitsView.tsx:149-154`, `LessonsView.tsx:170-175`) is non-atomic.
   - Dirty state is untracked across `SlideOverDrawer` forms and not guarded on route transition in `SettingsView.tsx:684`.
   - Sub-filters (`unitFilterForLessons`, `lessonFilterForActivities`, `analyticsFocusUserId`) live only in React state instead of URL query parameters.
4. **Loading, Error & Empty States**:
   - `App.tsx` properly wraps lazy views in `ErrorBoundary` + `Suspense` with skeleton loaders (`SkeletonLoaders.tsx` used in `AuditLogsView`), and uses `ConfirmDialog` consistently for single-item deletes.
   - Main gap: Distinguishing `"No data available"` from `0%` in telemetry computations (`learningAnalytics.ts`, `OverviewView`, `EducatorClassroomsView`, `EducatorLearnersView`).
5. **Assets, CSS & Static Hygiene**:
   - Verified `/public/assets/aistudio/Untitled_Design__4__64ed2115.png` exists on disk.
   - Static scan confirmed **zero** uses of `window.alert`, `window.confirm`, `window.prompt`, `window.open`, or `dangerouslySetInnerHTML` across `src/`.
   - Broken CSS class `bg-forest-950/60` (`VocabularyView.tsx:1444`, `SentimentDashboardView.tsx:4180, 4353`) and unmapped `hover:bg-gold-50/50` (`VocabularyView.tsx:886`) remain in `src/index.css`.
   - Note on `npm run lint`: `"lint": "tsc --noEmit"` runs TypeScript type-checking (`package.json:12`), but ESLint (`eslint`) is not configured in `package.json`, so unused imports, hook rules, and a11y lints (`eslint-plugin-jsx-a11y`) are not automatically checked.

---

## H. Prioritized Issue Tracker

| ID | Module / Page | Issue | Severity | Evidence | Recommended Fix |
|---|---|---|---|---|---|
| **AUD-01** | Curriculum (`UnitsView`, `LessonsView`) | Silent error swallowing on quick lock/unlock and unit/lesson reorder; `handleUpdate` throws instead of setting global alert, while views catch & ignore. | **CRITICAL** | `UnitsView.tsx:124-160`, `LessonsView.tsx:153-181`, `App.tsx:1552-1586` | Catch errors and invoke `onNotify` / inline error banner + restore optimistic state; make reorder swap an atomic Firestore `writeBatch`. |
| **AUD-02** | Navigation (`Sidebar`) | Collapsed desktop icon buttons have no accessible name (`aria-label` missing, label hidden) and sidebar cannot be expanded via keyboard (hover-only). | **CRITICAL** | `Sidebar.tsx:51-52, 274-302, 326-334` | Always render `aria-label={item.label}`, add `aria-current="page"`, and add a keyboard-accessible expand/pin toggle button. |
| **AUD-03** | Modals (`VocabularyView`, `SentimentDashboardView`, `SlideOverDrawer`) | Missing `bg-forest-950` CSS token leaves 3 modal backdrops transparent; Flutter/Bulk/Benchmark modals lack `role="dialog"`, `aria-modal`, `Escape`, and close `aria-label`; `SlideOverDrawer` lacks focus trap. | **HIGH** | `src/index.css:42-51`, `VocabularyView.tsx:1444-1462`, `SentimentDashboardView.tsx:4179-4201, 4352-4376`, `SlideOverDrawer.tsx` | Replace `bg-forest-950/60` with `bg-forest-900/60`; create/use a shared `<Modal>` wrapper with ARIA dialog attributes, `Escape`, focus trap, and focus restoration. |
| **AUD-04** | Analytics & Telemetry (`learningAnalytics`, `Overview`, `Classrooms`, `Learners`) | `0%` displayed when `0` progress records, `0` enrolled learners, or `0` quiz/pronunciation attempts exist (conflating empty/unassessed with 0% mastery). | **HIGH** | `learningAnalytics.ts:408-445, 517-605, 747-789`, `OverviewView.tsx:71-77, 112-120`, `EducatorClassroomsView.tsx:810-818`, `EducatorLearnersView.tsx:135-144` | Return `null` for rates when denominator is `0` and render `—` with `"No attempts yet"` / `"No learners"` helper copy. |
| **AUD-05** | Forms & Inputs (`AccountModal`, `SettingsView`, `AudioRecordingsView`, `SentimentDashboardView`) | 14+ inputs and controls lack `<label htmlFor>` or `aria-label` association. | **HIGH** | `AccountModal.tsx:307-314`, `SettingsView.tsx:608`, `AudioRecordingsView.tsx:1965`, `SentimentDashboardView.tsx:4206, 4249, 4279, 4382, 4396, 4410` | Add explicit `htmlFor`/`id` pairs or `aria-label` attributes on every input, select, and textarea. |
| **AUD-06** | Visual Contrast (`SentimentDashboardView`, `SettingsView`, `ActivityPreviewModal`, etc.) | Light-mode `text-semantic-green` (~2.6:1) and `text-gold-700` (~3.1:1) fail WCAG 4.5:1 text contrast; `SettingsView` dark toggle thumb (`bg-white` on `gold-500`) = ~1.67:1 (< 3:1). | **HIGH** | `SentimentDashboardView.tsx:1957-4419`, `SettingsView.tsx:472-482`, `ActivityPreviewModal.tsx:150, 200`, `EducatorClassroomsView.tsx:1243` | Use `text-semantic-green-dark` and `text-gold-800` on light surfaces; use `dark:bg-forest-900` on checked toggle thumb in `SettingsView`. |
| **AUD-07** | Responsive & Tabs (`SentimentDashboardView`, `LessonStudyModal`) | `SentimentDashboardView` tab bar overflows horizontally on mobile (`<640px`); both tab strips lack `role="tablist"`/`role="tab"`/`aria-selected`. | **HIGH** | `SentimentDashboardView.tsx:1776-1820`, `LessonStudyModal.tsx:446-475` | Add `overflow-x-auto max-w-full` (or `flex-wrap`) and full ARIA `tablist`/`tab`/`aria-selected` semantics. |
| **AUD-08** | Forms & Navigation (`SettingsView`, `SlideOverDrawer`) | Unsaved changes in `SettingsView` (`isDirty`) and `SlideOverDrawer` forms are silently discarded on route navigation, `Escape`, or backdrop click. | **HIGH** | `SettingsView.tsx:684`, `SlideOverDrawer.tsx:32-61` | Prompt via `ConfirmDialog` when closing dirty drawers or switching views with unsaved settings. |
| **AUD-09** | Architecture (`SentimentDashboardView`, `App.tsx`, audio duplication) | `SentimentDashboardView` (`4,515` lines) and `App.tsx` (`3,138` lines) are oversized monoliths; HTML5 `<audio>` + SpeechSynthesis logic is duplicated across `6` files. | **MEDIUM** | `SentimentDashboardView.tsx`, `App.tsx`, `VocabularyView.tsx`, `AudioRecordingsView.tsx`, `AudioAssetSelect.tsx`, `LessonFlashcardsModal.tsx`, `LessonStudyModal.tsx`, `ActivityPreviewModal.tsx` | Extract unified `useAudioPlayback()` helper and split `SentimentDashboardView` tabs/modals and `App.tsx` data/auth hooks. |
| **AUD-10** | Analytics & Dark Mode (`AnalyticsDashboardView`, `UsersView`) | Recharts charts use hardcoded light-mode hex strokes (`#7A5C3A`, `#E0CFA8`, `#1E3A22`) and lack accessible text/table alternatives; `UsersView` inline `<select>` lacks dark-mode `<option>` styles. | **MEDIUM** | `AnalyticsDashboardView.tsx:555-625`, `UsersView.tsx:1140-1158`, `src/index.css:230` | Bind Recharts colors to theme-aware JS/CSS tokens, add chart data summaries, and style `UsersView` inline `<select>` options for dark mode. |
| **AUD-11** | Scalability & Tables (`ActivitiesView`, `AnalyticsDashboardView`, `SentimentDashboardView`) | Missing pagination on `ActivitiesView`, Analytics learner/lesson tables, and Sentiment logs/benchmark tables; missing date-range filters on Analytics & Audit Logs. | **MEDIUM** | `ActivitiesView.tsx`, `AnalyticsDashboardView.tsx`, `SentimentDashboardView.tsx`, `AuditLogsView.tsx` | Introduce reusable `<Pagination>` component across all list tables and add date-range filters to Analytics and Audit Logs. |
| **AUD-12** | User Management (`UsersView`) | `Inspect Progress` button excludes `hasProgressOnly` orphan learner records; synthetic `currentUserId` fallback row omits explicit `status: 'active'`; inline role change lacks admin-elevation confirmation. | **MEDIUM** | `UsersView.tsx:234-250, 1140-1158, 1196` | Enable progress inspection for `hasProgressOnly` learners, set `status: 'active'` on synthetic row, and confirm before promoting to `admin`. |
| **AUD-13** | Curriculum Authoring (`ActivitiesView`, `ActivityPreviewModal`) | `ActivitiesView` lacks Up/Down `activityOrder` controls; `ActivityPreviewModal` `select-none` blocks text selection of prompts. | **MEDIUM** | `ActivitiesView.tsx`, `ActivityPreviewModal.tsx:104` | Add atomic Up/Down reorder buttons to `ActivitiesView` and scope `select-none` only to draggable/tap tokens. |
| **AUD-14** | Routing & Branding (`App.tsx`, `TopNavbar`, `index.html`, `main.tsx`) | Cross-section filters (unit, lesson, focus learner) do not persist in URL hash query params; `<title>` and crash boundary hardcode `"Lumad Lingua Admin"` even for Educators. | **LOW** | `App.tsx`, `index.html:6`, `src/main.tsx:8` | Persist sub-filters in hash query params (`#/lessons?unit=...`) and adapt document title/branding by `activeRole`. |
| **AUD-15** | Accessibility & CSS (`AuditLogsView`, `VocabularyView`, `LessonStudyModal`, `TopNavbar`) | `Inspect` button omits `aria-expanded`; `TopNavbar` account `role="menu"` lacks arrow-key nav; `hover:bg-gold-50/50` unmapped in `.dark`; `Vocabulary` Dart modal footer omits `flex-wrap`. | **LOW** | `AuditLogsView.tsx:375`, `TopNavbar.tsx:228`, `VocabularyView.tsx:886, 1471`, `src/index.css:249-255` | Add `aria-expanded`, keyboard menu nav, `.dark` `hover:bg-gold-50/50` rule, and `flex-wrap` on modal footer. |
| **AUD-16** | Tooling & UX (`package.json`, `Sidebar`, `UsersView`, `EducatorLearnersView`, `VocabularyView`) | `npm run lint` runs only `tsc --noEmit` (no ESLint/jsx-a11y); Sidebar section headers defined but hidden; missing CSV export/column sort in `Users`, `Learners`, `Vocabulary`, `Audit Logs`. | **SUGGESTION** | `package.json:12`, `Sidebar.tsx:78-218`, `UsersView.tsx`, `EducatorLearnersView.tsx`, `VocabularyView.tsx`, `AuditLogsView.tsx` | Add ESLint + `eslint-plugin-jsx-a11y`, render subtle expanded sidebar group headers, and add standardized CSV export + column sorting. |

---

## I. Improvement Roadmap

### Phase 1 — Critical Reliability, Data Safety & Core Accessibility (Pre-Deployment Blockers)
1. **Eliminate Silent Errors & Atomic Reorder**: Wire error surfacing into `UnitsView` and `LessonsView` lock/move actions (`AUD-01`) and convert parallel dual-document swaps into Firestore `writeBatch` operations.
2. **Fix Sidebar Accessibility & Keyboard Controls**: Add `aria-label`, `aria-current="page"`, and a visible keyboard expand/pin toggle to `Sidebar.tsx` (`AUD-02`).
3. **Standardize Dialogs & Drawers**: Replace undefined `bg-forest-950/60` (`AUD-03`), upgrade remaining custom modals to full `role="dialog"`/`aria-modal`/`Escape`/focus-trap compliance, and add dirty-state confirmation on `SlideOverDrawer` and `SettingsView` (`AUD-08`).
4. **Fix Form Labels & WCAG Contrast Failures**: Pair all unassociated inputs/labels (`AUD-05`), fix light-mode `text-semantic-green`/`text-gold-700` contrast, and fix the `SettingsView` dark-mode switch thumb (`AUD-06`).

### Phase 2 — Telemetry Accuracy, Mobile Polish & Workflow Completeness
5. **Separate Missing Data from `0%`**: Update `learningAnalytics.ts`, `OverviewView`, `EducatorClassroomsView`, and `EducatorLearnersView` to return `null` / display `—` when denominators are zero (`AUD-04`).
6. **Fix Mobile Overflow & Tab ARIA**: Make `SentimentDashboardView` tabs horizontally scrollable/wrappable with `role="tablist"`/`role="tab"`/`aria-selected` (`AUD-07`).
7. **Theme-Aware Charts & Dark-Mode `<select>`**: Harmonize Recharts axis/grid/tooltip colors in `AnalyticsDashboardView` and add dark styling to inline selects in `UsersView` (`AUD-10`).
8. **Table Scaling & Edge Fixes**: Add pagination to `ActivitiesView`, Analytics tables, and Sentiment tables (`AUD-11`), enable `Inspect Progress` for `hasProgressOnly` orphans (`AUD-12`), and add `ActivitiesView` reordering (`AUD-13`).

### Phase 3 — Frontend Architecture, Reusability & Polish
9. **Decompose Monolithic Files**: Split `SentimentDashboardView.tsx` (`4,515` lines) into tab/modal modules, extract `App.tsx` domain hooks, and consolidate the `6` duplicated audio players into a single shared playback service (`AUD-09`).
10. **URL Filter Sync, Role-Aware Titles, CSV Exports & Tooling**: Sync sub-filters in URL hash params (`AUD-14`), add sorting/CSV export across directories, and add `eslint` + `eslint-plugin-jsx-a11y` (`AUD-16`).

---

## J. Final Assessment

- **What Is Implemented Well**:
  - Clean visual identity (`Fredoka`/`Nunito`/`DM Mono` + warm cream/forest/gold design system) with dual light/dark mode and reduced-motion support.
  - Reliable TypeScript type-safety (`tsc --noEmit` passes cleanly) and strong unit/integration test coverage (`34/34` passing) for auth guardrails, analytics math, CSV parsing/sanitization, audio helpers, and curriculum health.
  - Well-scoped Admin vs. Educator permission boundaries, Educator Preview mode, Curriculum Health diagnostics, Study/Activity live simulators, and Supabase audio waveform & batch auto-matching.
- **What Needs Improvement**:
  - **WCAG 2.2 AA rigor**: Collapsed sidebar accessible names, modal focus traps/ARIA, label-input associations, mobile tab overflow, and light/dark contrast tokens.
  - **Error resilience & dirty-state protection**: Eliminating empty `catch {}` blocks, atomic batch reordering, and unsaved-changes prompts.
  - **Telemetry honesty & scalability**: Distinguishing `0` records (`—`) from `0%`, adding date-range filters, and paginating large tables.
- **What Appears Incomplete**:
  - URL query-parameter persistence for drill-down filters (Unit → Lesson → Activity / Learner → Analytics).
  - Keyboard control to expand/pin the desktop sidebar (`Sidebar.tsx` group labels are authored in code but not rendered).
  - Column sorting & CSV export on `Users`, `Learners`, `Vocabulary`, and `Audit Logs` (plus pagination in `Activities`, `Analytics` tables, and `Sentiment` tables).
  - Real ESLint + `jsx-a11y` static checking (`npm run lint` only runs `tsc`).
- **Top Priorities Before Deployment**:
  1. Fix silent error swallowing and non-atomic unit/lesson reorders (**AUD-01**).
  2. Fix collapsed sidebar keyboard expansion and accessible button names (**AUD-02**).
  3. Fix undefined `bg-forest-950/60` scrim + missing dialog ARIA/Escape/focus-traps (**AUD-03**), unlabeled form inputs (**AUD-05**), and critical contrast failures (**AUD-06**).
  4. Prevent `0%` misleading metrics on empty cohorts/attempts (**AUD-04**) and protect unsaved edits in Settings/Drawers (**AUD-08**), plus fix mobile tab overflow on Sentiment Dashboard (**AUD-07**).
