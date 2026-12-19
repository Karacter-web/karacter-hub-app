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

## Optional authentication

Authentication is optional and does not gate local projects, the editor,
terminal, or console. To enable email/password and GitHub sign-in:

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase
   project settings. The anon key is intended for client apps; never put a
   service-role key or other secret in a `VITE_` variable.
3. Enable Email and GitHub providers in Supabase Auth. For GitHub OAuth, set
   the Supabase callback URL in your GitHub OAuth app and allow your app's
   origin in Supabase's redirect URL settings.
4. Restart `npm run dev`. Without both variables, Karacter Hub remains signed
   out and works locally without authentication errors.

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
3. Run the Supabase migration to create the usage tracking table:
   ```bash
   supabase db push
   ```
   or apply `supabase/migrations/001_create_usage_table.sql` manually.
4. Deploy to Vercel. The `/api` directory contains serverless functions that
   handle sandbox lifecycle, command execution, and file sync.

### How it works

- **Sandbox lifecycle**: One sandbox per user per project. Sandboxes idle-out
  after 10 minutes and have a hard 1-hour lifetime cap.
- **Command execution**: Commands sent to `/api/exec` run in the E2B sandbox
  with a 30-second timeout and 64 KiB output cap. Output streams back via
  server-sent events.
- **File sync**: Project files are pushed to the sandbox on start. Changes can
  be pulled back via `/api/files`.
- **Usage limits**: Each user gets 100 commands and 3600 sandbox-seconds per
  day, tracked in the `usage` table with Row Level Security.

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
