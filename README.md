# Karacter Hub

Karacter Hub is an offline-first, mobile-friendly code workspace. Create local
projects, edit files, and use a terminal backed by a virtual project filesystem.

## Development

- `npm run dev` starts the Vite development server.
- `npm run build` type-checks and builds the production app.
- `npm run lint` runs ESLint.
- `npm run preview` serves the production build locally.

## Offline-first design

Project files are stored on-device with the Origin Private File System when
available, with IndexedDB as a fallback. The production PWA service worker
caches the app shell and bundled assets for offline use after the first visit.
The terminal is a local shell emulator; it does not run system processes.

## Authentication

Karacter Hub requires a Supabase session to open the workspace. Email/password
and GitHub sign-in are available. A cached session continues to work offline,
and network failures do not clear it. Project files remain on-device and are
not deleted when you sign out.

To enable authentication:

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase
   project settings. The anon key is intended for client apps; never put a
   service-role key or other secret in a `VITE_` variable.
3. Enable Email and GitHub providers in Supabase Auth. For GitHub OAuth, set
   the Supabase callback URL in your GitHub OAuth app and allow your app's
   origin in Supabase's redirect URL settings.
4. Restart `npm run dev`. Without both variables, the full-screen sign-in
   screen explains that authentication is not configured; add them to enable
   the workspace.

## Project templates

The **New Project** dialog opens a template picker instead of creating an empty
folder. Templates are defined in `src/lib/templates` and written into the new
project's virtual filesystem:

- Vite + React + TypeScript
- Plain Node script
- Static HTML/CSS/JS
- Blank (includes a README so the file tree is never empty)

**Import from GitHub (coming soon)** is shown as a disabled option. Existing
projects, the local filesystem, editor, and local shell are unchanged.

## Cloud execution (E2B)

Karacter Hub can optionally execute commands in a cloud sandbox powered by
[E2B](https://e2b.dev). Cloud execution requires sign-in and an internet
connection. Local mode works fully offline.

### Setup

1. Create an E2B account and get an API key.
2. Set the following environment variables (server-side only, never prefix
   with `VITE_`):
   - `E2B_API_KEY` — your E2B API key
   - `SUPABASE_URL` — your Supabase project URL
   - `SUPABASE_ANON_KEY` — your Supabase anon key
   - `SUPABASE_SERVICE_ROLE_KEY` — your Supabase service role key (keep this
     secret; it bypasses Row Level Security)
3. Run the Supabase migrations to create the usage tracking table and the
   atomic usage consumer:
   ```bash
   supabase db push
   ```
   or apply `supabase/migrations/001_create_usage_table.sql` and
   `supabase/migrations/002_consume_usage.sql` manually.
4. Deploy to Vercel. The `/api` directory contains serverless functions that
   handle sandbox lifecycle, command execution, file sync, and background
   processes.

### How it works

- **Sandbox lifecycle**: One sandbox per user per project. Sandboxes idle-out
  after 10 minutes and have a hard 1-hour lifetime cap.
- **Command execution**: Commands sent to `/api/exec` run in the E2B sandbox
  with a 30-second timeout and 64 KiB output cap. Output streams back via
  server-sent events. The function has a 300-second Vercel `maxDuration`
  (the current Hobby maximum; Pro/Enterprise can use a higher plan limit).
- **Background processes**: Send `background: true` to `/api/exec` to receive
  a process ID. Use `GET /api/processes?project=<project>` to list processes,
  `GET /api/processes/logs?project=<project>&pid=<pid>` to stream logs as SSE,
  and `DELETE /api/processes?project=<project>&pid=<pid>` to kill one. A
  sandbox can have at most three running processes.
- **File sync**: Project files are pushed to the sandbox on start. Changes can
  be pulled back via `/api/files`.
- **Usage limits**: Each user gets 100 commands and 3600 sandbox-seconds per
  day, tracked in the `usage` table with Row Level Security. The service-role
  RPC `consume_usage` atomically increments both counters only when the
  result remains within both caps; once either cap is reached, further
  consumption is refused. Commands are counted when accepted by
  `/api/exec`.
- **Sandbox-second metering**: Seconds are measured from sandbox creation
  until it is killed or its idle/lifetime expiration is detected. The first
  second is reserved at creation, subsequent whole seconds are consumed as
  elapsed time is metered, and the final partial second is rounded up.
  Expiration is capped at the 10-minute idle or 1-hour lifetime deadline.
  Local mode and offline behavior are unchanged.

### Environment variables

| Variable | Side | Description |
|----------|------|-------------|
| `VITE_SUPABASE_URL` | Client | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Client | Supabase anon key |
| `SUPABASE_URL` | Server | Supabase project URL |
| `SUPABASE_ANON_KEY` | Server | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | Supabase service role key (secret) |
| `E2B_API_KEY` | Server | E2B API key (secret) |

## Running JavaScript

Use `run <file.js>` to execute a project JavaScript file in an isolated
QuickJS WebAssembly runtime inside a dedicated Web Worker. Execution is limited
to 5 seconds, 32 MiB of QuickJS memory, and 32 KiB of console output. Scripts
have no Node APIs, network access, or filesystem access; `workspace.fileName`
is the only read-only workspace helper. `require` and project-file imports are
not available.
