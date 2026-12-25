# Firoza AI Camera service (second Render, owner account)

AI-only: `POST /api/admin/product-image/enhance` + `GET /api/health`.
No MongoDB, seed, cron, orders or login. Main shop stays on current Render.

## Render settings
- Root Directory: `ai-server`
- Build Command: *(empty / none — zero dependencies)*
- Start Command: `npm start`
- Instance: Free, region Singapore if available, spend limit $0, no card

## Env (dashboard only — never chat/screenshot)
- `GEMINI_API_KEY` — existing key, dashboard-to-dashboard
- `GEMINI_IMAGE_MODEL` — optional
- `GEMINI_VISION_MODEL` / `GEMINI_MODEL` — optional
- `JWT_SECRET` — must match main server exactly
- `ALLOWED_ORIGINS` — Admin + Operator Vercel origins, comma separated
- `NODE_ENV=production`
- `PORT` — Render provides automatically

## Verify after deploy
1. `GET /api/health` → 200, `geminiConfigured:true`, `jwtConfigured:true`
2. Unauth enhance → 401; customer token → 403
3. Admin/Operator AI Camera phone test: real white bg Before/After

Free tier sleeps: first call slow (cold start), retry once.
