# Question Paper SaaS — Product & Build Plan

**Prepared:** 2026-11-01
**Inputs:** 10 Figma screens in `design/`, `design/instructions.txt`, Figma share link (view access).
**Status:** Planning only. No code written.

---

## 1. Product summary

A multi-tenant SaaS for Bangladeshi schools and coaching centers:

- **Master platform (our team):** create/manage institutions with unique IDs, plans, yearly subscriptions, trials, master taxonomy (class → subject → chapter/lesson), global question bank, bulk/AI import, staff roles and permissions, audit, support.
- **Institution dashboard (school/coaching):** create exams, build question papers from the global bank plus their own library, manage their own questions, export print-ready PDFs, manage teachers, theme the dashboard.
- **Billing:** yearly plans with manual approval now; PipraPay integration later behind a provider interface.

---

## 2. Design system extracted from Figma

### 2.1 Color tokens (from `Selection colors.jpg` and screens)

| Token | Default | Usage |
|---|---|---|
| `primary` | `#000000` | Primary buttons, active tab, table header, logo |
| `accent` / `success` | `#276500` | Preview, Edit, Completed/Running, success checks |
| `danger` | `#650707` | Delete, destructive actions |
| `text` | `#000000` | Primary text |
| `text-muted` | `#373737` | Secondary text, table cells |
| `ink-soft` | `#242424` | Dark surfaces / hover |
| `border` | `#DDDDDD` | Card borders, dividers |
| `surface` | `#EEEEEE` | Page/card backgrounds, inputs |
| `surface-alt` | `#E4E4E4` | Nested cards |
| `surface-3` | `#D9D9D9` | Table rows, hover |
| `overlay` | `rgba(42,42,42,0.20)` | Modal backdrop |
| `white` | `#FFFFFF` | Canvas |

**Shape:** cards ~28–32px radius, sidebar ~32–36px, buttons/inputs fully rounded pills, tables as rounded cards.
**Type:** Inter for UI. **Important:** Inter has no Bengali glyphs — question content and PDFs need Noto Sans Bengali or Hind Siliguri (with Bengali numerals ০–৯ as an option).
**Components:** sidebar, top bar (search + Tutorial), stat card, table card, tab switch, pill select, checkbox question card, drag list, modal, toast.

### 2.2 Theming model (per institution)

Do **not** let schools set every color independently — it will produce unusable dashboards. Recommended:

1. School picks a **brand color** (and optionally an accent).
2. System generates a full, accessible tint scale (50–900) using OKLCH, and maps it to the tokens above.
3. Semantic colors (success/danger) stay fixed by default, with an "advanced" override.
4. Contrast is validated on save; warn if text/button contrast fails.
5. Provide presets: Default (monochrome + green), Teal, Blue, Maroon, etc.
6. Theme applies to dashboard **and PDF headers**, plus logo and institution name.
7. Master can set the default theme and lock it per plan if needed.

---

## 3. Problems found in the designs/spec, and recommended corrections

These are the changes I recommend before building. Each one prevents rework later.

### 3.1 Exam ↔ Paper relationship is missing (most important)

The Create New Exam modal is a **matrix of subjects × classes**, so one exam contains multiple class-subject combinations. But the Create page builds a paper with only class/subject/lesson/type and no exam. That leaves papers orphaned and makes Exam progress meaningless.

**Recommendation:**

- `Exam` is the container. Each checked matrix cell becomes an **Exam Slot** (class + subject + paper type).
- Every paper belongs to an exam slot. The Create page starts with **Select Exam**, then class/subject options are filtered to that exam's slots.
- The Exam detail page shows each slot with its CQ/MCQ paper status and a "Create paper" button.
- This also solves the My Library "where does this question go?" problem (see 3.5).
- If a user wants a one-off paper, they can create it under a "Practice / Class Test" exam — no orphan papers.

### 3.2 "Complete / In progress" needs targets

Status is undefined without a target. Add a lightweight **paper blueprint**: target question count and total marks per paper (defaults by type, e.g. MCQ 25×1 = 25, CQ 5×10 = 50). Progress = selected vs target; Finalize marks it complete.

### 3.3 Exam creation UI

- Remove the single "Select Class" field; use a **multi-select of classes** that drives the matrix columns.
- Gray out invalid class-subject cells using the master class-subject mapping.
- "Add Subject +" should open a catalog picker, not free-text creation.
- Add exam type (Terminal 1/2/3, Half Yearly, Annual, Class Test, Model Test) and derive Running/Completed from dates with manual override.

### 3.4 Create (paper builder) page

- First dropdown is **Exam**; then Class (filtered), Subject (filtered), Lesson, Question Type.
- Search must be an **input with debounce**, not a button.
- Persist the draft paper server-side (autosave). Losing a 40-question selection on refresh is unacceptable.
- Show a running summary: `12 questions · 60 marks`, with duplicate-question warnings.
- Replace "Submit" with **Save Draft** and **Finalize** (finalize creates an immutable snapshot).
- Enforce paper type: a CQ paper can only contain CQ questions, MCQ paper only MCQ.
- Require a paper title (auto-suggested: "Class Ten · Bangla 1st · CQ").
- Drag reorder with dnd-kit; serial numbers derive from position.
- Allow "All lessons" as an option for broader browsing.

### 3.5 My Library: adding questions across class/subject

Your proposed modal is close; here is the stronger version:

1. User selects any number of questions.
2. Group the selection by `(class, subject, question type)`.
3. For each group, show matching **draft papers** (same class/subject/type) with a count of questions to add.
4. For groups with no matching paper, offer **Create paper for this group** inline (choose exam + title).
5. Confirm once — each group is added to its correct paper.

Optional phase-2 upgrade: an **active paper workspace** — open a draft paper, then browse Create/Library with a persistent "Adding to: Class Ten · Bangla 1st · CQ" context bar. This is the best long-term UX.

### 3.6 Edit/Save semantics in the question modal

The spec's two-stage save (edit-mode Save → view-mode Save to library) risks losing edits when the modal closes and is confusing.

**Recommendation:**

- Global-bank question edited → on Save, create an institution-owned **fork** (`forked_from_id`), show a banner "Custom copy — saved to My Library".
- Institution-owned question edited → update in place; warn if it is used in N papers. Finalized papers are snapshots, so printed papers never change.
- View mode has **Edit** only; no second Save. Edit mode has Cancel / Save.
- Keep Delete in the list (as decided); optional Delete in the modal.

### 3.7 AI must be review-first

For both voice and image/PDF extraction:

- Never save AI output directly.
- Show the original image/transcript beside the prefilled form with confidence flags.
- Require human review, then Submit.
- Track usage per institution, enforce plan quotas, log provider errors for master.
- Provider abstraction so we can switch: Gemini/OpenAI multimodal for image→question, Whisper/Google STT for Bengali+English voice.

### 3.8 Bengali typography and PDF

- UI: Inter. Questions: Noto Sans Bengali / Hind Siliguri, selectable per paper.
- PDF generation: HTML → Chromium (Playwright) is the only reliable way to shape Bengali conjuncts. Most PDF libraries fail on ক্ষ, ঞ্জ, র্ম.
- Paper labels should support Bengali (প্রশ্নপত্র, বিষয়, শ্রেণি, সময়, পূর্ণমান) and Bengali numerals.
- Test with real textbook questions before launch.

### 3.9 Missing screens/features (must be added)

- Settings: theme, institution profile, users/roles, subscription, paper templates, AI usage.
- Login, forgot password, accept invitation.
- Master dashboard (all of it).
- Paper preview/print layout and PDF export options (answer key, draft watermark).
- Teacher management and assignment UI.
- Empty states, loading skeletons, error states, toasts, unsaved-changes guards.
- Responsive behavior: sidebar → drawer on mobile; builder desktop-first but usable on tablets.

### 3.10 Terminology and navigation

- Design says "Section"; spec says "Lesson". Recommend internal **Chapter → Lesson** (UI dropdown labeled "Lesson" for v1, or "Chapter" if that matches your schools). Decide before seeds.
- Sidebar "Questions" actually opens the **Question Papers** list — rename to "Question Papers" (or "Papers").
- "Institute" should open institution profile; keep "Profile" for the logged-in user.
- "My library" → "My Library"; "Add" → "Add Question".

### 3.11 Other corrections

- Dashboard metrics are inconsistent placeholders (e.g., completed 25 > created 20). Define metrics explicitly: questions created, questions added to papers, papers by status, exams running/completed, recent activity.
- Soft-delete questions/papers/exams with a trash/restore window; never hard-delete content referenced by papers.
- Finalized papers get versions so a reprint matches the original.
- Warn on duplicate questions in the same paper (trigram similarity, not exact match).
- Show marks distribution in preview; validate against the blueprint before finalize.

---

## 4. Architecture

### 4.1 Stack (confirmed)

- **Next.js 15 (App Router) + React + TypeScript**
- **Tailwind CSS + shadcn/ui (Radix)** — CSS-variable theming
- **PostgreSQL** (Neon/Supabase; self-host option) + **Prisma**
- **Better Auth** (email/password, sessions, invitations, 2FA for master)
- **Cloudflare R2 / S3** for images and PDFs (presigned uploads)
- **BullMQ + Redis** for jobs (PDF, AI, subscription expiry, reminders)
- **Playwright/Chromium worker** for Bengali-safe PDF generation
- **AI providers** behind an adapter: multimodal model for image/PDF extraction; speech-to-text for Bengali/English
- **Email** (Resend/SES); SMS gateway later
- **Sentry** for errors (optional PostHog for analytics)

### 4.2 Tenancy

- One database, shared schema, `institution_id` on every tenant-owned row (`NULL` = global/master content).
- Tenant scope enforced in a repository/service layer; every query requires a scope object.
- Automated isolation tests; Postgres RLS added as defense-in-depth in hardening.
- Institution has a human-readable unique code (`INS-2026-00001`) plus UUID.
- Users can belong to multiple institutions (tenant switcher) — useful for owners of several coaching centers.
- Master staff are platform users with limited permissions, not a separate auth system.

### 4.3 Deployment

- **Recommended:** Vercel (app) + Neon (DB) + Upstash (Redis) + R2 + a small container host (Railway/Fly/Hetzner) for the PDF/AI worker.
- Chromium cannot run reliably in normal serverless functions — keep the worker separate.
- **Alternative:** fully self-hosted with Docker/Coolify on a VPS. You will need a VPS anyway for self-hosted PipraPay, so this is viable and cheaper at scale.

### 4.4 Content security

- Rich text via TipTap; sanitize HTML on the server before storage/rendering (prevent XSS in dashboards, previews, and PDFs).
- Validate uploads (MIME, size, dimensions); private buckets with signed URLs.
- Rate-limit AI endpoints and file uploads.

---

## 5. Data model (high level)

### Identity & tenancy
- `institutions` — id, code, slug, name, type (school/coaching), address, phone, logo, theme JSONB, status
- `users` — id, name, email, phone, password hash, locale, 2FA, status
- `memberships` — user_id, institution_id, role_id, status
- `roles` — id, institution_id (NULL = system role), name, key, is_system
- `permissions` — key, group
- `role_permissions` — role_id, permission_id, scope (`all` / `own` / `assigned`)
- `invitations` — institution_id, email, role_id, token, expires_at
- `audit_logs` — actor, institution, action, entity, before/after JSONB, IP
- `platform_settings`

### Taxonomy (master-managed)
- `classes` — name, numeric_level, order
- `subjects`
- `class_subjects` — class_id, subject_id (defines the exam matrix)
- `chapters` — class_subject_id, name, order
- `lessons` — chapter_id, name, order
- `exam_types` — name, code, order

### Questions
- `questions` — institution_id (NULL = global), class, subject, lesson, type (`mcq`, `cq`), stem HTML, payload JSONB, marks, difficulty, language, source/year, tags, status (`draft`/`published`/`archived`), `forked_from_id`, created_by, `search_text`
  - MCQ payload: options (ক/খ/গ/ঘ or A–D), correct answer, explanation
  - CQ payload: parts (a/b/c/d) each with HTML + marks, optional answer
- `media` — owner, institution, storage key, MIME, size, dimensions
- `question_media` — question_id, media_id, placement
- `import_jobs` / `import_rows` — file, status, validation report
- `ai_jobs` — kind (transcribe/extract), provider, input media, output JSONB, status, cost

### Exams & papers
- `exams` — institution, name, type, start/end, status, created_by, assignee
- `exam_slots` — exam_id, class_id, subject_id, paper_type, target count/marks; unique per exam+class+subject+type
- `paper_templates` — institution (or global), name, config JSONB (marks, instructions, header layout)
- `papers` — institution, exam_slot_id, class, subject, type, title, status (`draft`/`in_progress`/`complete`/`finalized`), total marks, duration, instructions, assignee, finalized_at
- `paper_sections` — paper_id, title, order
- `paper_items` — paper_id, section_id, question_id, position, marks, snapshot JSONB
- `paper_versions` — paper_id, version, content JSONB (created at finalize)

### Billing
- `plans` — name, yearly price, limits JSONB (teachers, questions, papers, AI credits)
- `subscriptions` — institution, plan, status (`trial`/`active`/`past_due`/`expired`), trial/start/end, approved_by
- `invoices`, `payments` — provider (`manual`/`piprapay`), reference, amount, status, raw payload

### Supporting
- `notifications`, `message_log`
- `usage_counters` — per institution/period for AI and quotas

**Key indexes:** questions by (institution, class, subject, lesson, type, status); GIN trigram on `search_text`; paper_items by (paper_id, position); exam_slots unique key; papers by (institution, status, type, created_at).

---

## 6. Roles & permissions

### Permission groups
- **Platform:** institution.manage, plan.manage, subscription.manage, taxonomy.manage, question.global.*, import.run, staff.manage, role.manage, audit.view, impersonate, settings.manage
- **Institution:** exam.*, paper.*, question.bank.read, library.*, ai.use, user.*, theme.manage, institute.manage, subscription.view

### Scope
Each permission is granted as `all`, `own`, or `assigned`:
- Teacher: questions/papers `own` + `assigned`; sees only what they created or were assigned.
- School Admin: all within the institution, plus user invites, theme, billing view.
- Master roles: Super Admin, Content Manager (taxonomy + global bank + import), Support (view + impersonate, no billing), Billing (subscriptions/payments), Analyst (read-only).

### Safeguards
- Master impersonation requires a reason, shows a banner, and is audit-logged.
- 2FA available for master staff.
- School admins cannot escalate to master permissions.
- Audit log covers master actions, finalization, deletions, exports, and impersonation.

---

## 7. Page inventory

### Institution (school/coaching)
| Route | Screen | Notes |
|---|---|---|
| `/login`, `/forgot-password`, `/accept-invite` | new | master-created institutions receive an admin invite |
| `/home` | Home.png | overview metrics, quick links |
| `/exams` | Exam.png | list, stats, create modal |
| `/exams/[id]` | new | slot progress, create/open papers, assign teacher |
| `/create` | Create.png | paper builder (exam context first) |
| `/add` | Add CQ/MCQ.png | composer, voice, image/PDF import |
| `/library` | My Library.png | tenant questions, filters, add-to-paper |
| `/papers` | Question Papers.png | list, statuses, progress, filters |
| `/papers/[id]` | new | paper detail / edit / finalize |
| `/papers/[id]/preview` | new | print-ready preview, export PDF |
| `/institute` | new | institution profile, logo, paper header |
| `/settings` | new | theme, users/roles, subscription, templates, AI usage |
| `/profile` | new | account |

### Master
- `/master` — overview (institutions, active subscriptions, trials ending, usage, recent activity)
- `/master/institutions` + `/master/institutions/[id]` — profile, users, subscription, usage, theme, audit, impersonate
- `/master/plans`, `/master/subscriptions` — plan builder, assign/extend/trial, manual payments, invoices
- `/master/taxonomy` — classes, subjects, class-subject mapping, chapters, lessons, exam types
- `/master/questions` — global bank, editor, publish/archive, duplicate detection
- `/master/imports` — bulk CSV/XLSX import, image/PDF extraction queue, job reports
- `/master/staff`, `/master/roles` — staff accounts, permission matrix
- `/master/audit`, `/master/settings` — audit log, AI providers, platform defaults

---

## 8. Feature specifications (summary)

### Exam creation
Multi-class selection → matrix of valid subjects → check cells → exam type/dates → create. Each checked cell creates an exam slot. Exam detail shows per-slot paper progress and actions.

### Paper builder (Create)
Exam → Class → Subject → Lesson → Type. Server-side search (debounced, trigram) with cursor pagination and infinite scroll. Select → right panel with drag ordering and serials. Autosaved draft. Marks/count summary. Duplicate warnings. Preview. Save Draft / Finalize. Finalize snapshots content and creates a version.

### Question view/edit
View mode (rich render, media, marks). Edit mode with TipTap (bold, italic, underline, lists, links, images, media upload) and mic per field. Saving a global question creates an institution fork; saving a tenant question updates it. Finalized papers unaffected.

### Add question
CQ/MCQ tabs, cascading dropdowns, editor with voice and media, answer fields and marks, preview modal, submit to library. Image/PDF upload runs extraction → prefilled review form → submit. Quotas enforced.

### My Library
Infinite scroll, filters (class, subject, lesson, type, difficulty, source, date), edit, multi-select, grouped add-to-paper modal with inline paper creation, soft delete/trash.

### Question Papers
CQ/MCQ tabs, filters (class, exam, year, status), status and progress, view/edit, finalize, export PDF. Export options: answer key included/separate, Bengali/English labels, draft watermark. PDF generated asynchronously and downloaded via signed URL.

### Subscriptions
Plans with limits; trial grants; manual activation/payment recording; extension; invoices; expiry reminders (30/7/1 days); grace period; expired = read-only with export allowed. Server-side feature gating. `PaymentProvider` interface + PipraPay adapter stub and webhook route (disabled until keys).

### Bulk import (master)
CSV/XLSX template with class, subject, lesson, type, stem, options, answer, marks. Validation preview, per-row errors, duplicate detection, background import with report. Image/PDF import is a separate review queue.

### Master dashboard
All institution, taxonomy, plan, global bank, import, staff/role, audit, and support actions listed above, using the same design system (with a distinct master accent/badge).

---

## 9. Build milestones

### M0 — Foundation & design system
- [ ] Next.js + TS + Tailwind + shadcn setup; lint/format; env validation
- [ ] Palette → CSS variables; Inter + Bengali font; base components (button, input, select, modal, table, tabs, toast, card, empty state, sidebar)
- [ ] PostgreSQL + Prisma schema; migrations; seed master taxonomy (classes 1–12, subjects, class-subject mapping, exam types)
- [ ] App shells for institution and master; error handling; logging; health check; CI

### M1 — Tenancy, auth, RBAC
- [ ] Institutions, users, memberships, roles, permissions, invitations
- [ ] Login, password reset, invite acceptance, 2FA (master)
- [ ] Scoped repository layer + permission checks; tenant isolation tests
- [ ] Audit log; impersonation; tenant switcher

### M2 — Master dashboard core
- [ ] Overview metrics
- [ ] Institution CRUD, unique codes, status, detail tabs
- [ ] Taxonomy management UI
- [ ] Plans, subscriptions, trials, manual activation/extension
- [ ] Staff accounts and permission matrix
- [ ] Platform settings (AI keys, defaults)

### M3 — Global question bank
- [x] Question CRUD with rich editor and media (CQ/MCQ)
- [x] Global list, filters, search, pagination
- [x] Publish/archive; duplicate detection
- [x] Bulk CSV/XLSX import with validation and job report
- [x] Image/PDF → AI extraction review queue (tenant-scoped pipeline)

### M4 — Institution shell & theme
- [ ] Sidebar/topbar matching design; responsive
- [ ] Home overview metrics
- [ ] Settings: institution profile, theme presets/brand color with contrast checks, logo
- [ ] Subscription status banner and limits; profile

### M5 — Exams
- [ ] Exam CRUD + create modal (multi-class matrix, subject picker, dates, type)
- [ ] Exam slots + paper blueprint targets
- [ ] Exam list/filters/status; exam detail with slot progress
- [ ] Assign exam/paper to teacher

### M6 — Paper builder
- [ ] Exam-context flow + cascading dropdowns
- [ ] Server search, cursor pagination, infinite scroll
- [ ] Selection + drag ordering + marks/count summary
- [ ] Autosaved draft; resume
- [ ] Question view/edit modal + global fork
- [ ] Preview; duplicate warnings; Save Draft / Finalize; snapshots and versions

### M7 — Add question + voice
- [x] CQ/MCQ composer with rich editor, media, answers, marks
- [x] Voice-to-text (Bengali/English) with provider abstraction and review
- [x] Preview modal; submit to library
- [x] Image/PDF upload → extraction → review → save; quotas

### M8 — My Library
- [x] List, filters, infinite scroll
- [x] Edit (fork semantics)
- [x] Multi-select → grouped add-to-paper modal + inline paper creation
- [x] Soft delete/trash

### M9 — Question Papers + PDF
- [x] List, tabs, filters, statuses, progress
- [x] Paper detail/edit/finalize; version history
- [x] Print preview + PDF worker with Bengali font embedding
- [x] Templates: header/logo, exam info, instructions, answer key, page numbers, draft watermark
- [x] Export logging and signed downloads

### M10 — Subscriptions & billing readiness
- [x] Plan limit enforcement (server-side)
- [x] Trial/expiry jobs; email/SMS reminders
- [x] Manual payment recording, invoices, activation/extension
- [x] Read-only grace mode
- [x] `PaymentProvider` interface + PipraPay adapter stub + webhook skeleton

### M11 — Hardening & launch
- [x] End-to-end tests for critical flows; isolation tests
- [x] Accessibility and performance pass
- [x] Backups/restore drill; monitoring/alerts
- [x] Demo data, onboarding/tutorial content
- [x] Email setup (SMTP transport, message_logs delivery status)
- [ ] Staging/production deploy; domain/SSL

**Suggested release slicing:** R1 = M0–M2 + M4–M6 + basic M9 + manual M10 (a usable paper workflow). R2 = AI voice/image extraction, bulk import, advanced theming, teacher scopes, PipraPay live. Do not hold R1 for AI — it can ship behind the same schema.

---

## 10. Decisions needed

1. **Lesson vs Chapter/Section:** one level ("Lesson") or two (Chapter → Lesson)? UI label?
2. **Paper ownership:** must every paper belong to an exam (recommended), or allow standalone papers?
3. **Blueprint defaults:** standard counts/marks per class/subject, or admin-entered per paper?
4. **AI providers & budget:** Gemini/OpenAI for image→question; Whisper/Google for voice. Need API keys and per-plan quotas.
5. **UI language:** English-only UI with Bengali content for v1, or full Bengali/English toggle?
6. **Theme control:** single brand color + generated palette (recommended) vs full token overrides.
7. **School-local taxonomy:** can schools add their own subjects/lessons, or only master?
8. **Teacher powers:** can teachers finalize/export papers, or only admins?
9. **Retention:** soft-delete/trash window (e.g., 30 days) and backup retention.

---

## 11. Non-goals for v1

- Student/parent accounts, online exams, results processing
- Question sets A/B, randomization, OMR
- Native mobile apps
- Live PipraPay payments (adapter ready, integration later)
- Advanced analytics/reporting
- Custom domains per institution

---

## 12. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Bengali OCR accuracy | Review-first flow, provider abstraction, keep original image, allow manual entry |
| Bengali PDF shaping | Chromium print pipeline, bundled fonts, real-content test suite |
| Tenant data leakage | Scoped repositories, isolation tests, RLS in hardening |
| Scope creep | R1 release slice; AI/import in R2 |
| AI cost overruns | Per-plan credits, quotas, usage counters, alerts |
| Paper drift after edits | Snapshot at finalize, paper versions |
| Subscription bypass | Server-side plan gating on every create/AI/export action |
| Textbook copyright | ToS + source metadata; schools remain responsible for content |
