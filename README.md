# Quick Share

Transfer text and files between devices with a **6-digit access code**. No signup, no login.

Built with **React + TypeScript + Tailwind CSS** and **Supabase** (PostgreSQL, Storage, Edge Functions).

## Features

- Share text and multiple files in one session
- Cryptographically random 6-digit codes
- Drag-and-drop uploads (up to **1 GB** total per share)
- Short-lived signed upload/download URLs
- Private storage bucket (not publicly listable)
- Automatic **24-hour** expiration + manual delete
- Rate-limited create / retrieve / download endpoints

## Project structure

```
src/                         React frontend
supabase/migrations/         Database + storage setup
supabase/functions/          Secure Edge Functions (service role)
.env.example                 Frontend env template
```

## 1. Create a Supabase project

1. Create a project at [supabase.com](https://supabase.com).
2. Open **Project Settings → API** and copy:
   - Project URL
   - `anon` `public` key  
   Keep the **service role** key secret — it is only used inside Edge Functions (auto-injected by Supabase).

## 2. Apply the database schema

In the Supabase Dashboard → **SQL Editor**, paste and run:

[`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql)

This creates:

- `shares` and `shared_files` tables
- `rate_limits` table
- `expire_due_shares()` helper
- Private `shared-files` storage bucket
- RLS lockdown (anon cannot query tables directly)

## 3. Deploy Edge Functions

Install the [Supabase CLI](https://supabase.com/docs/guides/cli), then from this repo:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy create-share
supabase functions deploy finalize-share
supabase functions deploy get-share
supabase functions deploy get-download-url
supabase functions deploy delete-share
supabase functions deploy cleanup-expired
```

JWT verification is disabled for these functions in `supabase/config.toml` because the app is intentionally anonymous. Security is enforced inside each function (rate limits, code validation, delete tokens, private storage + signed URLs).

### Optional hourly cleanup

Set a function secret:

```bash
supabase secrets set CRON_SECRET=a-long-random-string
```

Schedule a POST every hour (Supabase Cron, GitHub Actions, or any scheduler):

```bash
curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/cleanup-expired" \
  -H "Authorization: Bearer a-long-random-string"
```

## 4. Configure the frontend

```bash
cp .env.example .env
```

Fill in:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=your_anon_public_key
```

Never put the **service role** key in `.env` or frontend code.

## 5. Run locally

```bash
npm install
npm run dev
```

Open the printed local URL (usually `http://localhost:5173`).

## 6. Production build / deploy

```bash
npm run build
```

Deploy the `dist/` folder to any static host:

- [Vercel](https://vercel.com)
- [Netlify](https://netlify.com)
- [Cloudflare Pages](https://pages.cloudflare.com)
- Supabase Storage static hosting / any CDN

Set the same `VITE_SUPABASE_*` env vars in the host’s build settings.

## How sharing works

1. **Send** — frontend calls `create-share` with text + file metadata.
2. Function generates a unique 6-digit code, stores the share, and returns **signed upload URLs**.
3. Browser uploads files directly to the private bucket.
4. `finalize-share` marks verified uploads as available.
5. **Receive** — another device enters the code → `get-share` returns text + file list.
6. Downloads use `get-download-url` → short-lived signed URLs only.

## Security notes

- Service role key stays on the server (Edge Functions only).
- Storage bucket is private; no public object URLs.
- Dangerous extensions are blocked; sizes validated server-side.
- Active access codes are unique; expired/deleted shares are rejected.
- Manual delete requires the `deleteToken` returned only to the creator.

## Scripts

| Command        | Description              |
|----------------|--------------------------|
| `npm run dev`  | Start Vite dev server    |
| `npm run build`| Typecheck + production build |
| `npm run preview` | Preview production build |

## License

MIT
