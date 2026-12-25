# Kal one-batch deploy list — 25 Dec 2026

Niyom: 1 push, proti project 1 deploy, bar bar trigger na. Vercel limit reset (~raat 7:52, exact sure na) er por. Render build minutes 1 Jan er age na.

## Batch e ja jabe (local ready, typecheck 5/5 PASS)
- ✅ Notification dialog Bangla mode e Bangla + choto phone scroll (4 panel)
- ✅ Qty +/- button 44px (client/guest)
- ✅ Aria-label lang-aware
- ✅ Track mobile message BN/EN (track page + orders page)
- ✅ Slip "Download" label + double-tap lock (admin/client/guest; operator download nai)
- ✅ Security gate fix (cached blocked gate kore na, fail-open retry)
- ✅ AI Camera no-fake/retry/white-bg verify (admin/operator)
- ✅ CDN fallback Mongo original (4 panel)
- ✅ Import58 duplicate-skip + pagination (script + HTML page)
- ✅ Due full taka hole auto Paid
- ✅ Order area preserve
- ✅ Seed category/brand clobber fix ($setOnInsert)
- ✅ Error boundary 4 panel ei (chunk error auto-reload)
- ✅ Customers polish, gallery auto-slide, CDN route/status card
- ✅ Face verification voice instructions blink/left/right/up/look-straight (client+admin, speechSynthesis BN/EN, mute toggle saved, text remains, once per step no repeat loop) — phone voice test baki

## Verified 24 Dec raat (local, push/deploy chara)
- ✅ Typecheck server/client/guest/admin/operator 5/5 PASS
- ✅ Local build server/client/guest/admin/operator 5/5 PASS
- ✅ Targeted test 18/18 PASS (security gate, browser notification, slip download-once, notification auto-done, order track)
- ✅ Import58 V2: 45 chunk (p58c-01..45) mile 58 product + 6 category + 61 image, payload er sathe milano
- ✅ Face voice client+admin, error boundary 4 panel

## Owner Admin/Operator app application error (24 Dec 21:50 screenshot)
- Karon (hypothesis, stack capture nai): app Render old bundle load kore, deploy flip/cache stale chunk crash → Next raw "Application error"
- Workaround ekhon: app Settings → Clear data/cache → abar login; na hole Vercel Admin/Operator link use
- Batch fix: error boundary 4 panel (chunk error auto-reload once, Retry) — Vercel e kal, Render/app e 1 Jan deploy er por

## Deploy order (exact, 1 push / proti project 1 deploy)
1. Vercel limit reset confirm (dashboard e Create Deployment error na ashle)
2. GitHub main e 1 push (sob local fix ekbare) — trigger push bar bar na
3. Admin Vercel: Deployments → ... → Create Deployment → main → Deploy to Production (matro 1 bar)
4. Check: import58.html V2 marker + p58c-45.txt 200 → live hole authenticated Admin browser e import chalao (pilot inactive → customer notification check → baki 57 inactive → activate sudhu {isActive:true} → customer+guest 94 verify)
5. Operator + Customer Vercel: proti ta matro 1 deploy (Guest Vercel URL jana nai, thakle 1 deploy)
6. Live check ✅/❌ checklist:
   - [ ] Customer+Guest product 94, pending sample pic CDN HIT
   - [ ] Admin AI Camera phone: white-bg real / clear fail, packet text fill
   - [ ] Operator AI Camera same
   - [ ] Notification Allow ekbar, auto-close, test sound
   - [ ] Slip Download ekbar, duplicate nai
   - [ ] Track code+mobile, mobile chara clear message
   - [ ] Admin refresh security gate vul dekhay na
   - [ ] Face voice blink/left/up bole, mute kaj kore
   - [ ] Application error hole auto-reload/Retry, raw error na
   - [ ] Bangla mode notification dialog Bangla
7. Import shesh hole import58 page + chunk/part file remove (porer batch e, sathe sathe na — extra deploy khoroch)

## Jabe na / baki
- ❌ Render deploy 1 Jan er age na (build minutes shesh) — Render/app purono bundle thakbe
- ❌ 1 stale test (seed part file) — real bug na, test update baki
- ❌ Phone test baki: Bangla gate, qty wrap Add button, AI Camera white-bg

## Tonight48 MRP payload (24 Dec 22:43 CSV)
- ✅ `tonight48-import-payload.json` ready: 48 pic+price ready (11 category, 42 discount, 6 MRP=sale), stock 10, deshi; ready14 er superset, sudhu eta import (duplicate name skip)
- ❌ 5 pic baki, price ready: Memory Badam/Tiller/Tila 200gm, Glow & Lovely 25/47gm — payload e nai
- Deploy order e add: import58 shesh + 94 verify er por tonight48 chunk/import page (payload ~20MB, chunk split lagbe) inactive create → pilot notification check → activate sudhu {isActive:true} → customer+guest **142** verify
- ❌ Live add ekhono na, live 36
