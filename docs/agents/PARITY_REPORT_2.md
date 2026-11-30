# PARITY REPORT 2 — مركز التأكيد (final gate, round 2)

Reviewer: built nothing in this project, wrote no product code. Base: `main` @ `33fc4ff` (PX1–PX9 merged: #538–#546).
Sources: `docs/confirmation-center/preview.html` (reference), `SPEC_finish_to_the_end.md` (PART A + PART B §2.3–2.13, §6), `AGENTS.md`, `docs/agents/BOARD.md`, `docs/agents/PARITY_REPORT.md` (round 1).

## How it was checked (honest)

- **The real app, run locally** — `next dev` on a throw-away local Postgres 16, `prisma migrate deploy`, the repo's demo seed (fake company/products/customers; no production data or database, no real secret; a local-only `JWT_SECRET` / `APP_ENCRYPTION_KEY` were used). Chromium/Playwright at **390×844** (touch + mobile emulation), **400×860** and **1280×900**, deviceScaleFactor 1. Roles really signed in: owner = `SUPER_ADMIN`, supervisor = `CONFIRMATION_SUPERVISOR` (seed, no `mode_switch` key), agent = `CONFIRMATION_AGENT`.
- Agent flow switched **ON** from the rules-center API (same door the card uses). «إثبات المكالمات» switched ON (needed for the no-answer gate). «أولوية الطابور» was OFF by default and switched ON for the health card (see defect 6).
- **Beyond round 1 (second agent + more orders):** I cloned 5 NEW orders and a **second agent** (`CONFIRMATION_AGENT`) in SQL (fixture only), widened the country's work hours to 00:00–23:59 and wrote `CHECK_IN` marks so both agents are on duty. So this round **did see live**: board columns per on-duty agent + queue, strip with the next card peeking, «كمان بإيدي» + «افتحيه», a paired phone, the health card.
- The paired phone is the real contract: `POST /api/call-helper/pair-code` (agent session) → `POST /api/call-helper/pair` (the code) → bearer token → `POST /api/call-helper/reading`. The Android app itself was **not** run (not available); readings were posted with the device credential exactly as the app would. One negative (another agent's device row for the same order) cannot be stored through the route (it refuses 404), so that row was written in SQL to exercise the server guard.
- Look: built = OMS dark theme, reference = light — not a difference (spec §4).
- **Tests:** `vitest run src/lib/confirmation-center src/components/screens/confirmation src/components/confirmation src/lib/shughli src/lib/winback src/lib/call-proof` → **78 files, 1610 tests, all pass**; the 7-day replay (`src/lib/confirmation-center/replay/`) + `conflicts.test.ts` + PX9's `a-paired-phones-reading-unlocks-no-answer.test.ts` re-run alone: **3 files, 64 tests pass**.
- Screenshots: `docs/agents/parity2/*.jpg` (36 small JPEG, ~2 MB). Names in them are the seed's fake names; the diagonal watermark is the agent's own.

## Summary

| Group | Rows | PASS rows | rows hit by a FAIL (defect IDs) |
|---|---|---|---|
| Round-1 defects re-verified (the 9) | 9 | 7 | 2 (3, 4) |
| A. «التوزيع» | 22 | 21 | 1 (A11 → 3) |
| B. Rules center | 17 | 17 | 0 |
| D. «شغلي» | 23 | 22 | 1 (D8 → 4) |
| Must-keep inventory (2.9) | 22 | 22 | 0 |
| Quality gates §6 + PART A | 17 | 15 | 2 (gate 9 → 3, gate 10 → 3, 4) |
| **Total** | **110** | **104** | **6 rows = 2 distinct defects** |

2 distinct defects (3 and 4); nothing is counted twice in the last line. Two PASS rows are **PASS (documented limit)** (6 and 8) — read their text.

---

## 1. The 9 round-1 FAILs, re-verified live

| # | Defect | Result | Measured | Evidence |
|---|---|---|---|---|
| 1 | «التوزيع» 390: no horizontal scroll | **PASS** | scrollWidth/clientWidth = **390/390** owner and supervisor; 400/400 and 1280/1280 too | `dist-owner-390.jpg`, `dist-supervisor-390.jpg` |
| 2 | Agents-strip card readable, stacked, no overlap, ≤ 110 px | **PASS** | height **102 px at 390** (owner + supervisor); 0 overlapping text boxes; card is a `div[role=button]` flex-column (name · status · بإيدها/أكّدت/نسبة التأكيد · next pull). On desktop 119 px (the formula line is shown from `sm` up; still stacked, no overlap) | `strip-card-390.jpg`, `strip-card-1280.jpg`, `strip-two-agents-390.jpg` |
| 3 | First order row inside the first screen at 390×844, owner AND supervisor | **FAIL** | owner: first row text top **785** (<844, passes by the letter; **841** when the «صحة الطابور» card is on). **supervisor: 919** (row box 906) — **fails**. With the shell's «جرّب الشكل الجديد» banner dismissed: owner 668 / supervisor **802** — but the fixed bottom nav starts at **787**, so the supervisor's first row is then right under the nav, not visible. Desktop 1280: owner 758, supervisor 824 (<900, pass) | `dist-owner-390.jpg`, `dist-supervisor-390.jpg` |
| 4 | «شغلي» after a pull: «اتصال» clickable at scroll 0; «ما ردّ» reachable; pull→call→no-answer in 3 taps | **FAIL** (narrow — only while the shell banner shows) | The pull bar is now **109 px** (was 157): y 678–787. With the one-time shell banner «جرّب الشكل الجديد» (≈117 px) showing: «اتصال» at **y 736–784 → behind the bar**; `elementFromPoint` on its centre hits the bar's caps line; a **raw tap at scroll 0 opens nothing and posts nothing** (Playwright's normal click passes only because it auto-scrolls). With the banner dismissed: «اتصال» at **619–667 (above the bar)**, `elementFromPoint` hits it, a real tap opens «شو صار؟» and `POST /contact-attempts` → 200. **3 taps PASS**: pull → «اتصال» → «ما رد» in the sheet (sheet's «ما رد» at 663–711, in view). The `لا يرد/مشغول/مغلق` row itself is at y 885 (below the fold, needs a scroll) — the sheet covers that path | `mine-390-after-pull.jpg` (banner), `mine-390-after-pull-nobanner.jpg`, `mine-390-after-call.jpg`, `mine-390-no-answer-tap3.jpg` |
| 5 | MANUAL «البنات بيختاروا»: `AgentPick` mounted, pull button hidden | **PASS** | agent screen shows «الطابور (4)» with four «اسحبيه» buttons; no «اسحبي الطلب التالي» button anywhere (0 matches); the list is a fixed bar `max-h-[60vh] overflow-y-auto` (≈ 330 px with 4 rows; scrolls inside). 1280: same, static | `mine-390-agents-pick.jpg`, `mine-1280-agents-pick.jpg` |
| 6 | «صحة الطابور» card on «التوزيع» (desktop + 390) linking to `/confirmation/queue` | **PASS (documented limit)** | With «أولوية الطابور» ON: card present between strip and list, one line 44 px, with the «تنبيه» chip, `href=/confirmation/queue`, click navigates there; 390/390. **With the switch OFF (the default fixture) the card is not drawn at all** — `QueueHealthLink.tsx` hides itself exactly like the board it links to (the `/api/confirmation/health` door answers `{enabled:false}`). The reference draws it always, as an in-place `<details>` with the numbers; the built one is a one-line link card. Judged: the owner's defect text asked for «present … and links to /confirmation/queue» and the card mirrors the board's own gate. Owner to confirm that hiding it while the switch is OFF is wanted | `health-card-390.jpg`, `health-card-1280.jpg`, `dist-owner-board-1280.jpg` |
| 7 | Third contact button in «شغلي» = «رسالة»; order panel keeps «الرسائل النصية من الموبايل» | **PASS** | «شغلي» contact row reads `اتصال · رسالة · واتساب` at 390 and 1280; `/orders?highlight=<id>` panel still contains «الرسائل النصية من الموبايل» and no short «رسالة» button | `mine-390-after-pull.jpg`, `order-panel-sms-label-1280.jpg` |
| 8 | Rules-center agent card: ع الدوام, work hours (read-only), turn ▲▼, hand limit with عامة/خاصة | **PASS (documented limit)** | Card (390 and 1280): `بالدوام` (عامة, from attendance) · `ساعات دوامها 09:00–17:00` (عامة, read-only, link «غيّرها من صفحتها» → `/admin/users/<id>`) · `حد اليد 3 — من القاعدة الأساسية` (**عامة** + **«خصّصها» enabled**). After «عطيها دور» (seated agent): `دورها بالدورة الدور 1` (خاصة) with **▲ «قدّم الدور 1» / ▼ «أخّر الدور 1»**, `ساعة «لا رد»`, `بتاخد استرجاع`, `ساعة الاسترجاع` (each عامة/خاصة + «خصّصها»). **Documented limit:** the model has no per-agent hand-limit field; «خصّصها» on the hand limit is **not disabled** — it opens «قواعد خاصة» (verified) where a per-agent number is written as a row of the existing special-rules engine (spec 2.13 risk 6: per-agent rules are rows in THIS engine). A seatless agent shows no turn/arrows/hours until «عطيها دور» (by design: rules belong to the seat) | `rules-agent-card-1280.jpg`, `rules-agent-card-390.jpg`, `rules-agent-card-seated-1280.jpg`, `rules-after-customise-1280.jpg` |
| 9 | Paired phone: «ما ردّ» unlocks from the reading before the proof seconds, on the SERVER | **PASS** | See §1.1 | `mine-390-paired-reading-unlock.jpg`, `mine-390-paired-no-answer-accepted.jpg` |

### 1.1 Defect 9 — the live run (agent A with a paired phone; order O1 = ORD-…0155, O2 = …0144; proof = 30 s)

| Step | Through | Result |
|---|---|---|
| Unpaired agent: press, then «لا يرد» 1 s later | contact-attempts | **409 CALL_TOO_SOON, wait = 30 s** (timer path unchanged) |
| Unpaired agent: «لا يرد» 32 s after the press | contact-attempts | **200** (timer path unchanged) |
| Pair A and B (a second agent) | real `pair-code` + `pair` routes | two tokens issued, 2 active devices |
| Paired, press, **no reading**, «لا يرد» | contact-attempts | **409 CALL_TOO_SOON** |
| Reading of **another order** (O2) posted by A's device, then «لا يرد» on O1 | reading → contact-attempts | reading 200; «لا يرد» **409** |
| Reading for O1 from **another agent's device** (B) | reading route | **404** (route refuses: B does not hold O1); a B-device row forced in SQL → «لا يرد» **409** |
| Reading of O1 received **before the press**, then a later press, «لا يرد» | reading → press → contact-attempts | **409** |
| Reading after the press, then the device is **revoked** (A re-paired), «لا يرد» | reading → re-pair → contact-attempts | **409** |
| Live device, press, reading (ring 3 s, answered=false), «لا يرد» ~2 s after the press | reading → contact-attempts | **200 accepted** (30 s NOT elapsed) |
| O2: reading `answered=true`, **ring 0 s**, talk 20 s, then «لا يرد» | reading → contact-attempts | **200 accepted** → no minimum ring time; the mismatch is accepted |
| After the accepted paths | `audit_logs`, `notifications` | rows added: `CONTACT_ATTEMPT_RECORDED`, `CALL_PROOF_REFUSED` only; `notifications` unchanged (1 → 1) → **no supervisor alert on mismatch** |
| UI on an Android user-agent (card carries the helper link): locked with «استنّى 31 ث…» → reading arrives → tracker «رنّ 3 ث · مفتوح», «لا يرد» enabled at ~9 s → tap → `POST` 200 | browser | **PASS** (the tracker's `paired` flag needs an Android UA — with a desktop UA the card falls back to `tel:` and the timer, as spec 2.12-1 says) |
| Journey | «سير الطلب» | shows «مساعد الاتصال: ما رد — رنّ 3 ث · <agent>» lines (spec 2.12-4) |

`2.12(a)` (no minimum ring) and `2.12(b)` (answered-but-recorded-no-answer accepted, no alert) are unchanged — confirmed above.

### Notes found while checking (not FAILs — go to `BACKLOG_P2.md`, «من المراجعات»)

- `useHelperReading.ts` accepts a reading whose app-clock `startedAt` is up to 30 s **before** the press (`BEFORE_PRESS_MS`), while the server needs `receivedAt ≥ press`. A reading of a previous call to the same customer made within that window could open «ما ردّ» in the UI while the server still answers 409 (never the other way round — the server is not loosened). Rare; not reproduced.
- «أولوية الطابور» (experimental) ships OFF → the health card and the board are absent for everyone until the owner turns it on (see 6).

---

## 2. Regression pass — screens re-walked on the new main

### A. «التوزيع» — `/confirmation/distribution`

| # | Item | Result |
|---|---|---|
| A1 | «شغّال هلّق: …» + since, on the head and the mode bar | PASS (live, all 4 modes) |
| A2 | Mode bar: 3 equal buttons | PASS |
| A3 | Mode switch = confirm step, key check, audit row | PASS (4 switches → `CONFIRMATION_MODE_SWITCHED` rows with actor/time; refusal without `confirm`: tests) |
| A4 | Supervisor without `mode_switch`: switch refused with the reason shown | PASS (seen: «تبديل الوضع بدو صلاحية «تبديل وضع التوزيع»»; PUT = 403) |
| A5 | Agents strip card contents (status, in hand x of limit, confirmed, rate, next pull, phone paired) | PASS (defect 2; «مربوط» shown for the paired agents) |
| A6 | Strip = one card + next peeking, scroll-snap | PASS — **seen live with two agents**: container `scroll-snap-type: x mandatory`, card 284 px wide, second card peeks 58 px; page 390/390 |
| A7 | Click a card filters the list by that agent | PASS (code/tests; not clicked) |
| A8 | Search + ONE «فلاتر» (product · source · governorate · courier · date · «احفظ هذا العرض» · smart filters) | PASS (bottom sheet at 390, all present) |
| A9 | Status chips with counts in ONE scrollable row | PASS (all 8; 48 px row, `overflow-x:auto`, 580/366 inside the row, page 390/390) |
| A10 | No horizontal scroll | PASS (defect 1) |
| A11 | First order row inside the first screen | **FAIL — see defect 3** |
| A12 | Two-line rows | PASS |
| A13 | Expand row → «الجاي» · «ليش هون» · «سير الطلب» · «سجّل النتيجة» · «حوّل» · «رجّعه للطابور» | PASS (seen on a held order, with the helper readings in the journey) |
| A14 | List / board toggle | PASS |
| A15 | Board: column per on-duty agent + queue; tap/«حوّل لـ» on touch; override logging | PASS — **seen live**: «الطابور (4)» + «موظف التأكيد (1)» + «موظفة تأكيد ٢ (0) فاضي»; board 390/390 (move/override logging: code/tests) |
| A16 | MANUAL «المشرف بيوزّع»: checkboxes, «حدّد الكل», «أعطي المحدّد لـ», «وزّع الطابور بالتساوي» | PASS (5 checkboxes + the three controls, 390 and 1280) |
| A17 | MANUAL «البنات بيختاروا»: agent sees the queue list | PASS (defect 5) |
| A18 | AI: suggestion, «اسأل الذكاء», «شو بيقرا الذكاء…», decision log; ships OFF | PASS (all present; 390/390) |
| A19 | «صحة الطابور» card | PASS (documented limit — defect 6) |
| A20 | Smart filters with counts | PASS |
| A21 | One «clear filters» control | PASS (code) |
| A22 | Dashed preview tools / «الآن» wheel absent | PASS (no «أدوات المعاينة» / «تخطّي العدّاد» at 400 and 1280) |

### B. Rules center — `/confirmation/rules`

All 17 rows re-walked, **PASS**: collapsed `<details>` with one-line summaries (B1) · two groups (B2) · agents column with عامة/خاصة (B3) · agent card rows (B3b, defect 8) · pull order drag + arrows, «الجديد» locked (B4) · plan builder (B5) · forced hours + today table (B6, B7) · deferred (B8) · single winback editor (B9) · issues auto-exit (B10) · base numbers, work hours not edited here (B11) · sticky save bar «ما في تعارض» (live; saved a seat edit → `CONFIRMATION_SEATS_CHANGED` + `CONFIRMATION_CENTER_CHANGED` audit rows, pending until the next shift) (B12) · effective-from «من بداية الدوام الجاي / هلق», «تراجع عن التعديل», versions + «رجّع» (B13) · agent-flow card (B14) · «مين مربوطة بالقواعد» + «افحص موظفة» (B15) · old experimental switches (call proof, queue priority, intake filter, leads, daily winback) (B16) · 390/390 with every card open, 400/400 (B17). Supervisor: read-only (GET 200, PUT 403); agent: «لا تملك صلاحية لهذه الشاشة».

### D. «شغلي» — `/confirmation/mine` (flow ON)

| # | Item | Result |
|---|---|---|
| D1 | Header: status now, «ساعة «لا رد»», «ساعة الاسترجاع», work hours | PASS (status + «دوامك: …» live; the two hour lines appear only when forced hours are configured — `MyHeader.tsx:26-27`, the fixture has none: **code/tests**, not seen live) |
| D2 | Bottom pull bar, «الزبون على الخط», the three caps | PASS |
| D3 | «اسحبي التالي: <bucket> (إجباري)» + reason + x of y | PASS (code: `PullBar.tsx`; no forced bucket in the fixture) |
| D4 | After a pull, the bar says finish the call first | PASS (seen: «اسحب طلب جديد — خلّصي اللي فوق أول» + notice) |
| D5 | ONE active order + «كمان بإيدي» rows with «افتحيه» | PASS — **seen live with two held orders** («كمان بإيدي (1)», «افتحيه» switches the active order) |
| D6 | First view contents | PASS |
| D7 | Contact row «اتصال» + «رسالة» + «واتساب» | PASS (defect 7) |
| D8 | Contact row and first outcomes reachable without scrolling right after a pull | **FAIL — see defect 4** |
| D9 | «ردّ» group: «تأكيد الطلب» full width + «تأجيل · متابعة · العميل رفض» | PASS |
| D10 | «ما ردّ» row locked until proof, says why | PASS (live: «استنّى 31 ث…» then open) |
| D11 | «غير هيك»: رقم خاطئ · إشكال · العميل أجاب | PASS (390 and 1280) |
| D12 | Call tracker: «اتصال n · بلّش HH:MM · مرّ m:ss» + countdown; helper ring/talk when paired | PASS (live both paths, defect 9) |
| D13 | Every press = one `POST /contact-attempts` | PASS (observed) |
| D14 | «شو صار؟» sheet, same flow | PASS |
| D15 | «تفاصيل وتعديل», «قوايمي», «أكّدتها اليوم», «أرقامي اليوم» collapsed with count/rate | PASS |
| D16 | Tools row (إنشاء طلب · تقرير نهاية اليوم · المساعد الذكي) | PASS — each tool is gated by its own key (`orders.create`, `reports.view`+`team.monitor`); the seed agent has only «المساعد الذكي», which is the key set of spec 2.9 (not re-checked with the owner's / supervisor's key set) |
| D17 | «الزبون على الخط» kept | PASS |
| D18 | Winback order card (offers only) | PASS (code/tests; no winback order in the fixture) |
| D19 | MANUAL «المشرف بيوزّع»: notice replaces the pull box | PASS (code/tests; mode was switched to A and the agent screen was not re-opened in that mode) |
| D20 | MANUAL «البنات بيختاروا»: queue list with «اسحبيه» | PASS (defect 5) |
| D21 | No horizontal scroll | PASS (390/390, 400/400, 1280/1280) |
| D22 | Agent never sees rules / others / mode switch | PASS — **14 doors probed live: agent = 403** (settings/confirmation-center GET+PUT, agent-flow GET+PUT, distribution mode GET+PUT, agents, orders, move, manual/assign, health, ai-distribution, queue-priority); supervisor without keys: PUT mode / PUT agent-flow / PUT call-proof = 403 |
| D23 | Supervisor with `confirmation.pull` gets «شغلي» + «التوزيع» | PASS |

### 390 px scrollWidth on EVERY confirmation screen, each role that can open it

| Screen | owner | supervisor | agent |
|---|---|---|---|
| `/confirmation/queue` | 390/390 | 390/390 | → «شغلي» (390/390) |
| `/confirmation/mine` | 390/390 | 390/390 | 390/390 |
| `/confirmation/follow-up` | 390/390 | 390/390 | → `mine?tab=postponed` (390/390) |
| `/confirmation/winback-list` | 390/390 | 390/390 | 390/390 |
| `/confirmation/issues` | 390/390 | 390/390 | 403 screen (390/390) |
| `/confirmation/rules` (all cards open) | 390/390 | 390/390 (read-only) | 403 screen (390/390) |
| `/confirmation/distribution` | 390/390 | 390/390 | → «شغلي» (390/390) |

Also 400/400 on distribution, rules, queue, follow-up (owner), distribution (supervisor), mine and winback-list (agent). Distribution at 390 in all four modes and the board: 390/390.

### Must-keep inventory (spec 2.9)

All 22 items from round 1 re-checked — **PASS** — by live text/DOM on the screens where they live (`/confirmation/queue` «صحة الطابور» + «الطلبات الجديدة»; follow-up: مؤجلة + «ملغاة سابقاً» with «وزّع على الموظفات» (product · reason · up to 200) + «إلى الطابور»; winback-list; rules: «افحص موظفة», «مين مربوطة بالقواعد», the five experimental cards; «شغلي»: «الزبون على الخط», «مساعد الاتصال» pairing card, «شو صار؟», «مساعد التأكيد», «تفاصيل وتعديل»; journey with the helper's readings; «رجّعه للطابور» on the distribution row; `/orders` panel with the long SMS label) and by file/tests for the rest. **Not seen live (fixture has none):** `/confirmation/issues` actions «صحّح البيانات» / «إبطال الطلب (المالك فقط)» (no order in issues), the ownership bar «استلمه أنا / سحبه منه / تحويل لزميل», the duplicate-alert dialog, the winback card — judged by code/tests as in round 1.

### Quality gates §6 + PART A

| Gate | Result | Evidence |
|---|---|---|
| 1. Flow OFF ⇒ 7-day replay identical | **PASS** | `replay/the-seven-day-pull-replay.test.ts` green (3-file run + full 78-file run) |
| 2. Validator refuses every 2.6 conflict, right scope label | **PASS** | `conflicts.test.ts` (green); live: «ما في تعارض» state |
| 3. No simulated minute leaves all on-duty agents forced | **PASS** | `conflicts.test.ts` minute-by-minute test |
| 4. Agent token → 403 on rules, permissions, mode, others' | **PASS** | live: 14 doors → 403 (D22); others' orders/numbers: `pull-authority.test.ts` |
| 5. «لا يرد» not recordable without press + proof seconds, on the SERVER | **PASS** | live 409 `CALL_TOO_SOON` / 200 after 32 s; `a-no-answer-needs-a-call-thirty-seconds-old.test.ts` |
| 6. Winback price ≠ server offer price rejected | **PASS** | `a-winback-is-confirmed-only-at-a-server-price.test.ts` |
| 7. Mode switch, overrides, rule changes → audit | **PASS** | live: `CONFIRMATION_MODE_SWITCHED` ×4, `CONFIRMATION_AGENT_FLOW_SWITCHED`, `CALL_PROOF_SWITCHED`, `QUEUE_PRIORITY_SWITCHED`, `CONFIRMATION_SEATS_CHANGED`, `CONFIRMATION_CENTER_CHANGED` |
| 8. One agent on duty: New first, then forced bucket | **PASS** | `pull-decision.test.ts`, `conflicts.test.ts` |
| 9. Every screen matches the reference structure, per role, desktop + 400 px | **FAIL** | only through defect 3 (supervisor first row); everything else structural passes; 400 px measured separately this round (400/400) |
| 10. 390 px: no h-scroll; pull→call→outcome without scrolling; 3 taps; supervisor sees first row | **FAIL** | no-scroll: PASS everywhere. 3 taps: PASS. Without scrolling: **defect 4**. Supervisor first row: **defect 3** |
| 11. Tracker: count, start, elapsed, countdown; every press in the contact log | **PASS** | live |
| 12a. Paired phone: tracker shows helper ring/talk | **PASS** | live (Android UA): «رنّ 3 ث · ما رد — الحكي 0:00» |
| 12b. …and no-answer unlocks from that reading | **PASS** | defect 9 |
| 12c. Unpaired phone: timer path; no second proof route/table/service | **PASS** | live 409→200 on the timer; one route `/api/call-helper/reading`, one table `CallHelperReading` |
| PART A: flow OFF identical to today | **PASS** | gate 1 |
| PART A: health 200 | n/a — the deployer's, not judged |

---

## 3. What I could not check live (judged by code/tests)

- **The Android app** (dial, call-log read, offline queue): not run. The reading contract and the server doors were exercised for real with a device credential.
- **A forced bucket** («اسحبي التالي: لا رد (إجباري)») and the header's «ساعة «لا رد» / الاسترجاع»: need forced hours effective now; I saved a seat edit but it is pending until the next shift (default «من بداية الدوام الجاي»), so the screens stayed as before. Code: `PullBar.tsx`, `MyHeader.tsx:26-27`; tests green.
- **A winback order card**, **issues actions**, the **duplicate-alert dialog**, the **ownership bar**: no such data in the fixture.
- **Desktop drag-and-drop on the board** and the touch «حوّل لـ» chip flow: columns seen, no drag/tap executed.
- Supervisor with `mode_switch` (the seed supervisor has none) and a supervisor with `confirmation.pull` on «شغلي» beyond opening it.
- Fixture-only edits made for this run (throw-away DB): orders cloned in SQL, second agent created in SQL, country work hours widened, agent-flow / call-proof / queue-priority switches ON, a pending seat edit saved.

## 4. FAIL list (each is fixed in its own PR)

| # | Where | What differs | File(s) | Suggested fix |
|---|---|---|---|---|
| 3 | «التوزيع» 390×844, **supervisor** (and owner at the edge) | Supervisor's first order row starts at **y = 919** (row box 906) in an 844 px screen; owner 785 (841 when the health card shows). Two extra paragraphs for a supervisor without `mode_switch` («تحويل المتجر للوضع الذكي بدو صلاحية كاملة…» + «تبديل الوضع بدو صلاحية…») plus the mode sentence and the shell banner push the list down; even when the banner is dismissed the supervisor row (789) sits under the fixed bottom nav (787). | `src/components/confirmation/distribution/mode/ModeBar.tsx`, `src/components/screens/ConfirmationDistributionScreen.tsx` | Fold the two refusal sentences into one line (or an «ليش؟» tap), keep the mode sentence to one line on a phone, and judge «first screen» against the area above the 57 px bottom nav (≤ ~730). |
| 4 | «شغلي» 390×844 right after a pull, **while the shell banner «جرّب الشكل الجديد» is showing** | «اتصال» is at y 736–784, behind the fixed pull bar (678–787): `elementFromPoint` hits the bar, a raw tap at scroll 0 does nothing (no dialog, no POST). With the banner dismissed it is at 619–667 and works. The `لا يرد/مشغول/مغلق` row is at y 885 (needs a scroll; the «شو صار؟» sheet path gives 3 taps). | `src/components/screens/confirmation/shughli/PullBar.tsx` (notice + caps lines, 109 px), `src/components/screens/confirmation/shughli/ShughliDesk.tsx` / `MyHeader.tsx` (what sits above the contact row), the shell promo banner component | Keep the contact row above y ≈ 600 at 390×844 regardless of the banner: do not render the promo banner on `/confirmation/mine`, or fold the pull notice into the button label and move the three caps into the header so the bar is ≤ 64 px. |

**2 FAIL**
