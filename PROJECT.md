# Earlydesk: project overview

Earlydesk is the private management portal for Beach Kids Waihi, an early childhood centre in New Zealand. It runs at **earlydesk.nz**. The owner is Ethan.

Start here, then read `HANDOVER.md` (what's happening now) and the rules in `AGENTS.md`.

## What it does

| Area | Main routes | Notes |
|---|---|---|
| Home | `/dashboard` | "Needs you" list, coming up, settling visits, morning email |
| Children and whānau | `/children` | Enrolments, contacts, permissions, sign-in codes, welcome email, settling-in plans |
| Fees and finance | `/fees`, `/finances`, `/pay` | Fees from bookings, weekly invoicing, statements, FamilyBoost, Stripe (test mode), Xero matching (suggestions only) |
| Staff | `/staff`, `/roster` | Documents, safety checking, Police vet results (protected), Teaching Council registration, pay parity |
| Attendance and ratios | `/roster`, attendance pages | Expected roll, ratio checks, settling visitors |
| Compliance | `/checklist`, `/evidence`, `/audit-pack`, `/policies`, `/emergency-drills`, `/records` | ERO self-audit (the project's origin) |
| Email | `/email`, `/inbox` | Templates, signatures, history, test sends, Business Inbox |
| Other | `/calendar`, `/tasks`, `/photos`, `/learning`, `/marketing`, `/stock-orders`, `/settings` | |
| Kaiako (teachers) | `/my` | My day, roster, own leave |
| Whānau app | `(whanau)` routes | Built, switched off |
| Public handbook | `/handbook` | The only public page with content. Built, not yet published |

## Technology

- Next.js 14.2.15 (App Router, server components, server actions), React 18, TypeScript, Tailwind CSS.
- Supabase: Postgres with row level security, Auth, private Storage, Vault. Project **BeachKidsERO**. Other Supabase projects in the account ("Beach Kids Website", "Beach kids preview") are **not** Earlydesk; never use them.
- Hosting: Vercel. Every push to `main` deploys to production.
- Email: Resend. Scheduled jobs: Vercel cron routes in `src/app/api/cron/*` (protected by `CRON_SECRET`).
- Integrations: Xero (OAuth), Stripe (test mode only), Google (Business Inbox), Meta (marketing), Anthropic API (task organising, learning stories).
- Dependencies are deliberately few (see `package.json`). **Don't add npm packages** without Ethan's approval.

## Where things are

| Path | What |
|---|---|
| `src/app/(portal)` | Management pages |
| `src/app/(kaiako)`, `src/app/(whanau)` | Teacher and family pages |
| `src/lib/data` | Server-side reads |
| `src/lib/actions` | Server actions (writes) |
| `src/lib/<area>` | Pure rules and calculations, unit-testable |
| `src/components/<area>` | UI |
| `src/middleware.ts`, `src/lib/access.ts` | Sign-in and role checks. Public without sign-in: sign-in and password pages, `/handbook`, `/pay/` links, `/staffroom` (PIN), `/whanau/accept`, and the cron and Stripe webhook routes (secret-protected) |
| `supabase/migrations/NNNN_*.sql` | Database changes, numbered in order. Applied by hand, only with Ethan's approval |
| `tests/` | Small unit tests committed to the repo (most browser and database tests live in Claude's workspace; see `ISSUES.md`) |
| `DESIGN_SYSTEM.md` | Visual design rules |

## Roles

Admin (full access, including safety checks, Police vet results, sign-in codes, contracts), manager (management pages, no admin-only records) and kaiako (`/my`). Sensitive areas are enforced in the database (RLS and security-definer functions), not only by hiding buttons.

## Environment

Variable names are in `.env.example`. Real values live only in `.env.local` (git-ignored), Vercel and Supabase. **Never commit secrets.**

## Working rhythm

Ethan reviews and approves each stage before the next. He commits and pushes himself (GitHub Desktop). Database migrations are shown to him and applied only after he says yes.
