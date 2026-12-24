---
id: features-module
type: module-design
title: features — business areas
status: draft
parent: architecture
depends-on: [core-module]
---

# features

## Responsibility

There is one folder per business area. Each folder owns its pages (lazy-loaded, default-exported
`*.page.ts`), its dialogs (`*.dialog.ts`) and its local components:

- **Staff side:** `patients`, `users` (patient/user detail), `staff`, `menus`, `templates`,
  `shopping-lists`, `appointments`, `chat` (staff inbox, enforced by `chatGuard`), `revenue`,
  `settings` (tenant branding; consent drafts are written on their own page,
  `/settings/consent/:id`, with a visual editor that stores markdown), `billing` (subscription, invoices and the suspension screen, gated
  by `VIEW_BILLING`), `tenant` (dashboard), `admin` (platform admins manage tenant properties and
  platform billing from a unified list at `/admin` and detail at `/admin/:tenantId`), `help`.
- **Patient side:** `my-diet` (active diet, plus `/my-diet/history` and its detail; when the centre
  offers exchanges to patients, each menu meal shows its servings per exchange group with the
  equivalents' grams, and a SWAPPED diary entry can record the equivalent eaten),
  `my-chat` (opens or creates the patient's thread with their titular nutritionist; the
  conversation itself is the staff `chat-conversation` page in patient mode),
  `my-appointments` (upcoming and past appointments; request, reschedule and cancel — request and
  reschedule reuse the staff quick-schedule widget in its patient modes),
  `my-diary` (diary history and adherence, reusing the staff `PatientDiaryTab` in `selfView`),
  `my-forms` (forms sent by the centre: pending ones are answered once, rendered from the schema of
  the assigned version, with a draft kept in `sessionStorage` until sent; completed ones read-only;
  cancelled ones hidden),
  `my-profile` (theme, language, consent and its withdrawal, account deletion), `consent` (the
  blocking consent page), `evolution` (charts and history, the patient's own measurements —
  add, and edit or delete while pending review — and the body report at `/evolution/report`),
  `shopping-lists`, and the patient branch of the `tenant`
  dashboard (which also flags pending forms). The patient is getting the same self-service as in
  the mobile app (see `product`); new patient pages are `/my-…` routes behind `patientGuard`, and
  their writes are gated by `canWriteOwnData()` (see `architecture`, *Patient self-access*).
- **Infrastructure:** `error` (not-authorized / not-found) and `sandbox` (an unauthenticated
  playground that boneyard uses to capture skeletons; production builds swap its routes for an empty
  file).

The `assistant` folder lives here too, but it is its own module: see `assistant-module`.

## Boundary

- Features reach the backend only through `core/api` clients, with the tenant id taken from
  `TenantContextService`. Features never call `HttpClient` against ad-hoc URLs.
- Features may reuse each other's dialogs and components. For example, patient and staff detail
  pages embed appointment and menu pieces, and `users` aggregates several areas. Keep that reuse to
  components; a feature does not reach into another feature's private state.
- A form that the assistant can fill registers a *fill surface* from
  `assistant/mascot/fill/surfaces`. That is the only sanctioned dependency from a feature into the
  assistant.
- Every mutation is gated by a permission code. Every user-visible string is a Transloco key in
  `src/assets/i18n/{es,en}.json`.
