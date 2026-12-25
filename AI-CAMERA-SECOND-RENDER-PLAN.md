# Firoza AI Camera — Second Render Server Plan
Date: 2026-12-25. Owner permission: King said owner gave permission. No server created yet.

## Goal
AI Camera (Nano Banana / Gemini image) endpoint live on a second Render service under the owner's own legitimate Render account, while main shop backend/DB stay untouched on current Render + MongoDB.

## Recommended design: AI-only microservice (not full backend clone)
- Extract only `POST /api/admin/product-image/enhance` (+ health) into a small service.
- Auth: verify the existing Admin/Operator JWT (same `JWT_SECRET`, entered only in Render dashboard) and require admin/operator role claim. Unauthenticated/wrong-role = 401/403.
- No MongoDB, no seed, no cron, no order/login logic on the new service → no duplicate notifications, no data split.
- Admin/Operator Vercel: add `NEXT_PUBLIC_AI_API_URL` pointing only AI Camera calls to new service; all other API calls keep current `NEXT_PUBLIC_API_URL`.
- Rollback: remove/blank `NEXT_PUBLIC_AI_API_URL` → falls back to current behaviour (phone-side/original).

## Account access needed (owner/King hands, one step at a time)
1. Owner's own Render account/workspace (real account, free plan, spend limit $0, no card). Do not create fake accounts to evade limits.
2. Connect GitHub to that Render workspace, authorize only the Firoza repo (private).
3. Create Web Service from repo, root = AI service folder, free instance, region Singapore if available.
4. Enter env values directly in Render dashboard (never chat/screenshot):
   - `GEMINI_API_KEY` (existing key, dashboard-to-dashboard only)
   - `GEMINI_IMAGE_MODEL`
   - `GEMINI_VISION_MODEL` / `GEMINI_MODEL` (only if packet-text read moves too)
   - `JWT_SECRET` (must match main server exactly; dashboard only)
   - `ALLOWED_ORIGINS` = Admin Vercel + Operator Vercel origins
   - `NODE_ENV=production`
   - `PORT` is provided by Render automatically.
5. Give Muse only the new service URL (public) — no keys in chat. Optional: Render API key via secure connector flow only, never chat.

## Build/deploy steps (Muse, after account exists)
1. Create AI-only service code + tests (auth reject, role check, Gemini failure = honest error, no fake white-bg).
2. Typecheck/build/test locally; one push.
3. King/owner: one Deploy click on new Render service.
4. Verify: health 200; unauth enhance 401; customer-role 403; admin token + test pic returns white-bg image; 5 product pics, packet text readable.
5. Vercel Admin + Operator: set `NEXT_PUBLIC_AI_API_URL` (owner account), one deploy each after daily limit reset (~2026-12-25 19:52 +06, exact reset unverified).
6. King phone test: AI Camera Before/After real white bg, detail auto-fill, Use all, Save; verify product pic on customer+guest.
7. Keep-alive only if King approves (free hours); expect cold-start delay on free tier — show honest "server waking" message, retry once.

## Risks / limits
- Free Render sleeps: first AI call slow (cold start). Not a bug; UI must say so.
- Gemini quota: 429 = clear message + Original usable, never fake processed pic.
- JWT secret mismatch = AI Camera 401 for everyone; fix in dashboard, never paste in chat.
- Full-backend clone alternative rejected: duplicate seed/cron/notifications + all env/secrets copied = higher risk.
- Main Render build minutes still exhausted until ~1 Jan 2027; this plan does not fix app/Render panels, only Vercel Admin/Operator AI Camera.

## Status
- [x] Owner permission stated by King 2026-12-25
- [ ] Owner Render account/workspace ready
- [x] AI-only service code + tests (`ai-server/`, zero-dep Node, 10/10 PASS 2026-12-25; Admin/Operator `NEXT_PUBLIC_AI_API_URL` wiring typecheck PASS)
- [ ] Env entered in dashboard by King/owner
- [ ] Deploy + auth/5-pic verify
- [ ] Vercel env + one deploy each + King phone test
