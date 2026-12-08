# StateSync: websites that resume themselves

> Your work never loses its place.

**Live site:** https://statesync-plum.vercel.app (use **Start Live Demo**, no account needed). The backend runs on a free tier, so the first request after an idle period can be slow.

## Problem

Web apps save documents and forget the person's place. A dropped connection, a closed tab or a switch to another device loses the workflow stage, selection, half-typed input and unsent changes. StateSync captures the working context of a sales dashboard builder and reconstructs it.

## Features

- Six-stage dashboard editor: add, remove, reorder (drag or buttons) and configure widgets, filters, notes, temporary calculations, follow-ups.
- Context capture: route, stage, selection, open panels, tabs, open dialog and its draft, search text, page, canvas and inspector scroll.
- Offline first: IndexedDB replica and operation queue, service worker app shell, foreground retry with backoff, Background Sync where available.
- Field-level merge with explicit conflicts, idempotent operations and row-locked transactions.
- Resume any website: one script tag saves what a visitor types, their step and scroll position, and restores it on another device through a QR code or link. A demo shop at `/shop-demo/` uses it, and the home page links to it.
- Sharing and roles: owners invite people by email as editors or viewers. The API checks the role on every request and socket join, viewers get a read-only dashboard, and changes reach everyone's devices.
- Manual data entry: add or remove your own sales figures; charts include them and they sync, work offline and appear in version history.
- Unexpected close notice: if the browser dies while a workspace is open, reopening it reports the restored stage, last action and unsynced changes.
- Recovery Center with confidence score and a list of what could not be reconstructed.
- Version history (compare, inspect, restore), conflict center, device management with revocation.
- Gemini summaries, conflict explanations and next-step suggestions, with deterministic fallback.
- Live demo with two simulated devices running the production engine, using a fictional Indian online store (BazaarNova) with rupee amounts and Indian regions.

## Try it yourself

Everything below runs on the live site. Use the main URL, https://statesync-plum.vercel.app. The first request after an idle period can take up to a minute while the free backend wakes up.

### 1. Two minutes, no account

1. Open the site and press **Start Live Demo**.
2. Press **Auto play**, or **Run next step** 15 times. Laptop A and Tablet B edit the same workspace, one goes offline, a real conflict appears and is resolved, and the final step shows both documents identical.
3. Switch between the device tabs to see each device's own context.

The disconnect button in the demo is a labelled simulation. Sections 3 to 5 use real browsers.

### 2. Create a workspace with your own account

1. Create an account and sign in.
2. Create a workspace from the **Sales** template (it has enough content to scroll).
3. Change a title, add a widget, add a follow-up and type a note. Wait for the status to show saved.

### 3. Resume on a second device (scroll, stage, selection, drafts)

Use a phone and a laptop, or two different browsers. Sign in to the same account on both and open the same workspace.

1. On device 1, move to another stage, select a widget, open a panel, and scroll the page, the canvas and the inspector well down. Wait two seconds after each scroll.
2. Type half a note without finishing it.
3. On device 2, open the workspace. A banner offers the newer session from device 1. Press **Restore that context**.
4. Expected: device 2 shows the same stage, selection, open panels and draft, and scrolls to the same position.

Scroll is restored in pixels, so it can land slightly differently if the screens are very different sizes.

### 4. Scroll and stage restoration after a reload (one device)

1. Open a workspace, go to a later stage and scroll down.
2. Wait two seconds, then hard refresh (Ctrl+Shift+R or Cmd+Shift+R), or close the tab and reopen it.
3. Expected: the same stage, selection and scroll position return.

### 5. Offline restoration

1. Open the workspace once while online so the app is cached on this device.
2. Turn off Wi-Fi, or in browser developer tools open **Network** and choose **Offline**.
3. Edit a field, add a widget and scroll. The changes are kept on the device.
4. Reload the page while still offline. Expected: the app opens and your changes and position are still there.
5. Turn the connection back on. Expected: the queued changes are sent, the status shows saved, and a second device receives them.

### 6. More than two devices

1. Open the same workspace on three or more places: for example your phone, your laptop and a private window or second browser profile, all signed in to the same account.
2. Open the Devices page. Expected: each one is listed by name.
3. Edit different fields on each device. Expected: every device converges to the same document, with no conflict, because the merge is per field.
4. Revoke one device from the Devices page. Expected: that device is signed out and its changes stop being accepted.

### 7. A real conflict

1. Take one device offline and change the title.
2. On another device, change the same title and let it save.
3. Bring the first device back online. Expected: a conflict appears in the Conflict Center showing the base, local and remote values. Nothing is overwritten until you choose. Resolve it and check that both devices show the same title.

### 8. Sharing and roles

1. In a workspace, press **Share**. Invite a second email address as **Viewer**.
2. Create that account in another browser profile and sign in. The workspace appears in the list.
3. Expected: the viewer sees a read-only dashboard and cannot edit. The server rejects edits from a viewer with a 403 as well.
4. Change the role to **Editor**. Expected: the other person can now edit, and changes appear on the owner's devices live.
5. Remove the person. Expected: the workspace disappears from their list.

### 9. Version history, recovery and the unexpected close notice

1. Open **History**, compare two versions, and restore an older one. The restore is itself a new version.
2. Open the **Recovery Center** to see the confidence score and what could not be reconstructed.
3. With a workspace open, force-close the browser (not the tab), then reopen the workspace. Expected: a notice reports the restored stage, the last action and any unsynced changes. This works only in browsers with the Web Locks API.

### 10. The same idea on an ordinary website

The demo shop at https://statesync-plum.vercel.app/shop-demo/ is a plain page with one script tag. It is not part of the workspace app.

1. On the home page, press **See it on an ordinary website**, or open the address above.
2. Fill in the form fields, choose a delivery option, add items and scroll down. A **Saved** pill and a **Continue on another device** button appear at the bottom of the page.
3. Press **Continue on another device**. Scan the QR code with a phone, or open the link in another browser.
4. Expected: the fields are filled in, the position and step are restored, and an **Undo** is offered. Fields you had already typed on that device are never overwritten.
5. Type something on one device. Expected: the other asks before applying it.
6. Offline: switch the connection off, type, then switch it on. Expected: the changes arrive.
7. Press the **Saved** pill and open **What is saved**. Press **Delete** to remove everything.
8. Privacy check: type into the password or card field. Expected: it is not saved and not listed.

Press **Back to StateSync** at the top of the shop to return to the home page.

### What to look for

| Claim | Where to see it |
| --- | --- |
| Stage, selection, panels, drafts and scroll come back on another device | Section 3 |
| Position survives a reload or a closed tab | Section 4 |
| Offline edits are kept and sent later | Section 5 |
| Any number of devices converge | Section 6 |
| Conflicts are explicit, never silent | Section 7 |
| Roles are enforced by the server | Section 8 |
| Nothing is lost on a crash | Section 9 |
| It works on a site that is not StateSync | Section 10 |

## Stack

React 19, Vite, TypeScript (strict), Tailwind CSS 3, shadcn-style components on Radix, Framer Motion, Zustand, TanStack Query, React Router, React Hook Form, Zod, Recharts, Lucide, Dexie, Workbox. Node, Express 4, Socket.IO, Prisma 6, PostgreSQL. Supabase Auth or built-in local auth. `@google/genai`.

Documented deviations: Prisma runs with `engineType = "client"` and the `pg` driver adapter. A local auth mode exists so the project runs without a Supabase project.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React editor] --> E[WorkspaceEngine]
    E <--> IDB[(IndexedDB via Dexie)]
    SW[Workbox service worker] -. app shell, sync event .-> UI
  end
  subgraph API[Express API]
    AUTH[JWT and device checks] --> SYNC[Sync service]
    SYNC --> MERGE[Shared merge engine]
    REC[Recovery service]
    AI[AI service with fallback]
    IO[Socket.IO]
  end
  E -- REST --> AUTH
  IO -- change events --> E
  SYNC --> DB[(PostgreSQL)]
  REC --> DB
  SYNC --> IO
  AI -.-> G[Gemini]
```

### Synchronization lifecycle

```mermaid
sequenceDiagram
  participant A as Laptop A
  participant S as API
  participant D as PostgreSQL
  participant B as Tablet B
  A->>A: Edit, diff to field changes, store in IndexedDB
  Note over A: Offline, queue grows
  B->>S: Sync title change (base v6)
  S->>D: Lock workspace, merge, snapshot v7
  A->>S: Reconnect, send queued operations (base v6)
  S->>D: Skip known operation IDs, merge each field
  S-->>A: New document, results, open conflicts
  S-->>B: state:changed
  A->>S: Resolve conflict (observed remote value)
  S-->>B: conflict:resolved
```

Merge rules, applied per changed field:

1. Server already holds the new value: no-op.
2. Neither the field, an ancestor nor a descendant changed after the operation's base version: apply.
3. Server value equals the value the device started from: apply.
4. Widget order: combine additions and removals; two different reorderings conflict.
5. Otherwise keep the server value and store both as a conflict.

Queued operations inherit the oldest unacknowledged base version, so a later offline edit cannot slip past a remote change. Timestamps never decide a winner.

### State model

| Layer | Contents | Concurrency |
| --- | --- | --- |
| Persistent business data (`data`) | title, widgets, order, filters | field-level conflicts |
| Temporary state (`drafts`) | notes, calculator | field-level conflicts |
| Pending actions | follow-ups | field-level conflicts |
| Operational context (per session) | stage, selection, panels, scroll, dialog draft | owned by one device, ordered by sequence |
| Device preferences | density, motion | stays on the device |

Document and context schemas are versioned (currently 2) with migrations from version 1. Invalid sections fall back individually and are reported.

## Database

| Model | Purpose |
| --- | --- |
| User | identity, revoked sign-ins |
| Workspace | current and saved documents, version, field version map |
| Device | registration, bound sign-ins, preferences, revocation |
| Session | one per workspace and device: context, sequence, pending count |
| StateSnapshot | full document plus incremental changes per version |
| StateOperation | processed operations, primary key gives idempotency |
| SyncCursor | last version each device received |
| Conflict | base, local, remote, resolution |
| Capsule | saved page state for the embeddable script, keyed by an unguessable secret that is stored hashed |
| WorkspaceMember | who can open a workspace and with which role: owner, editor or viewer |
| WorkspaceInvite | invitations by email that attach when the person signs up |
| ActivityLog | audit timeline |

Row level security is enabled with no policies, so Supabase's public data API cannot read these tables. The API connects as the table owner.

## Resume any website

Add one line to any page:

```html
<script src="https://YOUR-FRONTEND/statesync.js" data-api="https://YOUR-API" defer></script>
```

What it does:
- Saves form fields (text, selects, radios, checkboxes, details sections), the scroll position and the current route, as the visitor works. Changes are sent as small per-field updates, so two devices editing different fields never conflict.
- Shows a small bar with a **Saved** pill and a **Continue on another device** button, both visible without opening anything. The button opens a panel with a QR code and link. The pill opens a list of what is saved and a button that deletes everything.
- On the other device it fills in empty fields only. It never overwrites something the visitor already typed, and it offers an Undo. If the other device changes the page later, the visitor is asked before anything is applied.
- Offline changes wait in IndexedDB and are sent when the connection returns.

What it never saves: password fields, fields marked with a card, one-time-code or password autocomplete type, fields whose name or id looks like a password, card number, CVV, PIN, token or similar, and anything inside an element with `data-statesync="off"`. The API rejects such names as well.

For app state that is not a form field, such as a wizard step: `StateSync.set("step", 2)` saves it and `StateSync.on("step", (value) => ...)` is called when it is restored. Options on the script tag: `data-site`, `data-exclude` (a CSS selector), `data-badge="off"`, `data-manual`.

How access works: there is no account. The first save creates a saved page and the browser keeps a random secret for it. The link or QR code carries that secret in the part after `#`, which is never sent to a server, and the API stores only its hash. Anyone holding the link can continue the page, so it should be treated like a private link. Saved pages expire 14 days after the last change.

The `/api/capsules` routes accept requests from any website, because they are authenticated by that secret and not by cookies. All other routes stay restricted to the web app.

## Folder structure

```
packages/shared     schemas, diff, merge, reconstruction, fallbacks, DTOs
apps/api            Express, Socket.IO, Prisma schema, migrations, seed, tests
apps/web            React app, offline engine, service worker, tests
docs/API.md         endpoint and event reference
render.yaml         API deployment
vercel.json         web deployment
```

## Setup

Requires Node 22.9+ and PostgreSQL 14+.

```bash
npm install
cp .env.example .env
```

Edit `.env`: set `DATABASE_URL` and a `JWT_SECRET` of at least 32 characters (`openssl rand -hex 32`).

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

Web: http://localhost:5173. API: http://localhost:4000. Seeding needs `SEED_PASSWORD` and creates `analyst@statesync.demo`.

Production build: `npm run build`, then `npm start` (API) and `npm run preview -w @statesync/web` (http://localhost:4173, add it to `WEB_ORIGIN`). The service worker only registers in production builds.

## Environment variables

| Name | Side | Notes |
| --- | --- | --- |
| `DATABASE_URL` | API | required |
| `JWT_SECRET` | API | required, signs local and demo tokens |
| `WEB_ORIGIN` | API | comma separated allowed origins |
| `PORT` | API | default 4000 |
| `AUTH_MODE` | API | `local` or `supabase` |
| `SUPABASE_URL` | API | required for `supabase` |
| `SUPABASE_JWT_SECRET` | API | only for legacy HS256 projects |
| `DEMO_ENABLED` | API | `true` or `false` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | API | optional; default model `gemini-3.8-flash` |
| `VITE_API_URL` | web | API origin; empty uses the dev proxy |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | web | enables Supabase sign-in |
| `TEST_DATABASE_URL`, `SEED_PASSWORD` | tooling | |

### Supabase Auth

Set `AUTH_MODE=supabase` and `SUPABASE_URL` on the API, and both `VITE_SUPABASE_*` values on the web app. Tokens are verified against the project's JWKS (issuer and `authenticated` audience).

### Gemini

Create a key in Google AI Studio and set `GEMINI_API_KEY` on the API only. Without it, or on any error or 8 second timeout, responses are deterministic and labelled as fallback. AI never writes state.

## Deployment

1. Database: create a Supabase (or other) PostgreSQL database. Use a direct or session-mode connection string.
2. API on Render: create a Blueprint from `render.yaml`, fill `DATABASE_URL`, `SUPABASE_URL`, `WEB_ORIGIN`, optionally `GEMINI_API_KEY`. For local auth set `AUTH_MODE=local`.
3. Web on Vercel: import the repository root; `vercel.json` supplies the build. Set `VITE_API_URL` to the Render URL and the `VITE_SUPABASE_*` values.

Run one API instance. Socket presence is in memory.

## Demo

The home page also links to the demo shop under the demo buttons. Open `/demo` or press **Start Live Demo**. Use **Run next step** or **Auto play**. The 15 steps create a workspace, edit on Laptop A, disconnect it, queue edits, restore on Tablet B, create a real conflict, resolve it, verify both documents are identical and show the timeline. Switch devices with the tabs. At step 13 you can pick a resolution in the card yourself.

The disconnect button is a labelled simulation that blocks that device's requests. For genuine offline testing use a production build, open a workspace once, then choose Offline in browser developer tools, edit and reload.

Suggested pitch: run to step 9 and point at the queue; at step 10 show that recovery reports partial confidence because Laptop A still holds changes; resolve at step 13 by hand.

## Testing

Create an empty database whose name contains `test`; the test run **erases its public schema**.

```bash
npm run db:generate
npm test
npm run typecheck
```

| Suite | Tests | Covers |
| --- | --- | --- |
| shared | 17 | capture, merge, conflicts, reconstruction, migrations, calculator |
| api | 23 | auth, authorization, owner/editor/viewer roles, invites, saved pages for other websites, validation, sync, duplicates, resolution, recovery, history, concurrency, sockets, Supabase JWKS, AI fallback |
| web | 6 | engine against a real API and IndexedDB (fake-indexeddb): restart, unexpected close, offline, lost response, cross-device, discard |

## Known limitations

- The embeddable script restores form fields, scroll position, the route and values set through its API. It does not restore video position, canvas contents, sign-in sessions or state held only in a page's own JavaScript. A page must include the script tag; it cannot be applied to a site you do not control.
- Roles are per workspace (owner, editor, viewer). There are no organisations, teams or per-widget permissions. Invites are matched by the signed-in email address and are not sent as emails.
- Deployed on Vercel, Render and Supabase and checked by hand. Automated tests do not run against those services: Supabase token validation is tested with a locally served JWKS, and Gemini with a substitute generator.
- A second device cannot see changes that never left an offline device. Recovery says so and lowers confidence.
- Conflicts are per field. Two edits inside one text field are not merged character by character.
- One workflow type (dashboard builder). Page scroll is restored in pixels, so it can land differently on a screen of another size.
- Offline use needs the workspace to have been opened once on that device, in a production build.
- Several tabs of one browser share a queue but do not coordinate live.
- Demo accounts and old snapshots are not pruned.
- The access token is kept in IndexedDB so the app can reopen offline.
- Automated browser checks were run in Chromium only.
- Unexpected closes are detected only in browsers with the Web Locks API. A force quit, or the system discarding a tab, looks the same as a crash. An open workspace is marked in IndexedDB, and a clean close is also flagged in `localStorage`.
- There is no browser extension. A page has to include the script tag itself. Anyone holding a saved page's link can continue it, so the link should be treated as private.
