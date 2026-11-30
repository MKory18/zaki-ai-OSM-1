# PARITY REPORT 3 — مركز التأكيد (final gate, round 3)

**90 PASS / 8 FAIL** (rows; 2 distinct defects: **A** = the PWA install bar on iPhone first visit (defects 3 and 4 residual) and **B** = the «شو صار؟» sheet ignores the helper reading (9b))

Reviewer: built nothing, fixed nothing. Base: `main` @ `22aec49` (includes #537–#550: PY3 #549 and PY4 #550).
Sources: `docs/confirmation-center/preview.html`, `SPEC_finish_to_the_end.md` (PART B, §6), `AGENTS.md`, `docs/agents/BOARD.md`, `PARITY_REPORT.md`, `PARITY_REPORT_2.md`.

## How it was checked (honest)

- **The real app, run locally** — `next dev` on a throw-away local Postgres 16, `prisma migrate deploy`, the repo's demo seed (fake company/products/customers), a local-only `JWT_SECRET` / `APP_ENCRYPTION_KEY` / demo password; no production data, no real secret. Chromium/Playwright at **390×844** (iPhone 13 device = touch, mobile, iOS UA; Pixel 7 UA with 390×844 viewport for the Android case) and **1280×900**, deviceScaleFactor 1 (the Pixel shots were downsized for the repo). Roles really signed in: owner = `SUPER_ADMIN`, supervisor = `CONFIRMATION_SUPERVISOR` (seed, no `mode_switch`), agent = `CONFIRMATION_AGENT`.
- Fixture (SQL / owner doors only, throw-away DB): 8 cloned `NEW` orders, a second agent, work hours 00:00–23:59, `CHECK_IN` marks, agent flow ON, the first-run tour dismissed (`PATCH /api/profile/tour`), «إثبات المكالمات» and «أولوية الطابور» toggled as each row says, modes switched through `PUT /api/confirmation/distribution/mode` (left on «بالقواعد»).
- **Two shell elements matter on a phone and were measured separately:** the one-time banner «جرّب الشكل الجديد» (`TryTheNewLook`, key `zaki.newlook.answered`) and the PWA install bar «ثبّت النظام على هاتفك» (`InstallApp`, key `zaki.install.later`, 69 px). «Dismissed» below means both keys set. A reviewer who only dismisses the first one still sees the second on iOS.
- The Android app was not run; readings were posted with a real device credential through the real `pair-code` → `pair` → `reading` routes (as in round 2). Look: OMS dark theme vs light reference is not a difference (spec §4).
- Screenshots: `docs/agents/parity3/*.jpg` (25 files, ~0.6 MB).

## Summary

| Group | Rows | PASS | FAIL |
|---|---|---|---|
| 1. Round-1 defects re-verified (9, + 9b) | 10 | 7 | 3 |
| A. «التوزيع» | 22 | 21 | 1 |
| B. Rules center | 18 | 18 | 0 |
| D. «شغلي» | 23 | 22 | 1 |
| Screen × role matrix | 9 | 9 | 0 |
| Gates §6 + hygiene + payload | 16 | 13 | 3 |
| **Total** | **98** | **90** | **8** |

Round 2 → round 3: PY3/PY4 worked for what they targeted (banner gone from the two routes, ModeBar compact, bar 109 → 61 px, supervisor row 802/919 → 691), but **a phone that shows the install bar still loses the first row (supervisor) and «اتصال»**, and one UI path of defect 9 was never covered (sheet). Items 6 and 8 stay «PASS (documented limit)»: 6 — the card is a one-line link and is hidden while «أولوية الطابور» is OFF; 8 — no per-agent hand-limit field, «خصّصها» opens «قواعد خاصة».

---

## 1. The 9 round-1 defects, re-verified in the running app

| # | Screen · role · viewport | Expectation | Measured | Result | File path / evidence |
|---|---|---|---|---|---|
| 1 | «التوزيع» 390 — no h-scroll (owner, supervisor, all 4 modes, board) | scrollWidth = clientWidth | 390/390 on every combination; 1280/1280 too (`modes.js` 4 modes × 2 viewports, board) | **PASS** | docs/agents/parity3/dist-owner-390.jpg |
| 2 | Agents-strip card, 390 | readable, stacked, no overlap, ≤ 110 px | card **102 px** at 390 (119 at 1280), 0 overlapping text boxes, 2 cards, scroller `scroll-snap-type: x mandatory`, 2nd card peeks 58 px | **PASS** | docs/agents/parity3/d2-owner-d1280.jpg |
| 3 | «التوزيع» first order row at 390×844, owner AND supervisor (**FAIL 3**) | first row text top ≤ ~730, above the 57 px bottom nav (top 787), no h-scroll, with/without shell banner, health card on/off | The shell banner «جرّب الشكل الجديد» is **not rendered** on this route any more (checked: body text; it IS rendered on /orders, /confirmation/queue, rules…), so «with banner» = «without». **Browser with no install bar (Android Chrome UA, or an installed PWA)**: owner **635** (health off) / **683** (on); supervisor **691** / **739** (nav 787; +9 over the ~730 mark with the health card on, row text fully above the nav). **iPhone Safari first visit** — the PWA install bar «ثبّت النظام على هاتفك» (`InstallApp`, 69 px, shows on every iOS UA until «ليس الآن») sits above everything: owner **704** / **752**; **supervisor 760 (row box 747–823, straddles the nav) / 808 (hidden behind the nav)**. h-scroll none | **FAIL** | src/components/shell/InstallApp.tsx, src/components/shell/Shell.tsx — docs/agents/parity3/dist-sup-390.jpg (iPhone, install bar), docs/agents/parity3/dist-sup-390-nobanner.jpg (no bar) |
| 4 | «شغلي» after a pull, 390×844 (**FAIL 4**) | «اتصال» hit by elementFromPoint at scroll 0; real touch tap opens «شو صار؟» and POSTs; 3 taps pull→اتصال→ما رد; banner on other routes harmless | Pull bar now **61 px** (y 726–787) while a call is owed (flow default, «إثبات المكالمات» off); with the proof switch ON the bar is 153 px (notice + caps, y 634–787). **No install bar / Android UA**: «اتصال» 639–687 (bar 61) or 561–609 (bar 153) — `hit=true`, real `touchscreen.tap` opens «شو صار؟» and `POST /contact-attempts` 200; **3 taps = 3 requests (pull · اتصال · ما رد → `contact-attempts` ×2)**, ما رد at 663–711 in view, proof ON also (after the 31 s wait). Shell banner: not on /mine, and on other routes it is **in the page flow** (static, 16 px text line at y 260, no overlay, 390/390). **iPhone Safari first visit with the install bar (69 px)**: «اتصال» 708–756 under the bar (top 726) → `hit=false`, raw tap at scroll 0 opens nothing and posts nothing (proof ON: 630–678 vs bar 634, centre hidden) | **FAIL** | src/components/shell/InstallApp.tsx, src/components/screens/confirmation/shughli/PullBar.tsx — docs/agents/parity3/mine-390-after-pull-fresh.jpg (iPhone, install bar), docs/agents/parity3/mine-390-after-pull-dismissed.jpg, docs/agents/parity3/android-mine-390-after-pull-fresh.jpg |
| 5 | MANUAL «البنات بيختاروا»: AgentPick, pull button hidden | list of «اسحبيه», no «اسحبي الطلب التالي» | agent 390: **«الطابور (7)» + 7 «اسحبيه»**, pull button 0; MANUAL «المشرف بيوزّع» (agent): notice, 0 pull buttons | **PASS** | docs/agents/parity3/mine-390-agents-pick.jpg |
| 6 | «صحة الطابور» card on «التوزيع» | present, one line, links `/confirmation/queue` | «أولوية الطابور» ON: link card **44 px (1280) / 40 px (390)**, `href=/confirmation/queue`, click navigates (390); **OFF (default): not drawn** (it mirrors the board's own gate). Unchanged from round 2 — the reference draws it always as an in-place `<details>`; the built one is a one-line link. Owner to confirm hiding while OFF | **PASS (documented limit)** | docs/agents/parity3/health-card-390.jpg |
| 7 | Third contact button in «شغلي» = «رسالة»; order panel keeps «الرسائل النصية من الموبايل» | labels | 390 (touch): `اتصال · رسالة · واتساب`; 1280: `اتصال · واتساب` + the muted words «رسالة» in place of the SMS button (desktop cannot `sms:` — by design, `ContactButtons.tsx:395-420`); `/orders?highlight=` panel contains «الرسائل النصية من الموبايل», 0 short «رسالة» buttons | **PASS** | docs/agents/parity3/order-panel-sms-label-1280.jpg |
| 8 | Rules-center agent card | ع الدوام, work hours read-only, turn ▲▼, hand limit عامة/خاصة | unseated card: `بالدوام: سجّلت بداية دوامها` (عامة) · `ساعات دوامها 00:00–23:59` (عامة, «غيّرها من صفحتها») · `حد اليد 3 — من القاعدة الأساسية` (عامة, «خصّصها» enabled) · «عطيها دور»; after seating: `دورها بالدورة الدور 1` (خاصة) + ▲ «قدّم الدور 1» / ▼ «أخّر الدور 1», ساعة «لا رد», بتاخد استرجاع, ساعة الاسترجاع (each عامة + «خصّصها»). **Limit (unchanged):** the model has no per-agent hand-limit field; «خصّصها» on the hand limit opens «قواعد خاصة» (a row of the existing special-rules engine). Seatless agent shows no turn/arrows until «عطيها دور» | **PASS (documented limit)** | docs/agents/parity3/rules-agent-card-seated-d1280.jpg |
| 9 | Paired phone: «ما ردّ» unlocks from the reading before the proof seconds, on the SERVER | server + card | proof 30 s. Unpaired: press → «ما رد» 1 s later **409 CALL_TOO_SOON**; 32 s later → 200 (UI, proof ON). Paired: no reading → **409**; reading of **another order** → reading 200 but «ما رد» **409**; reading of the same order after the press → «ما رد» ~2 s after press **200 accepted**. UI (Android UA): sheet locked «استنّى 31 ث…», reading arrives → card tracker «رنّ 3 ث … «ما ردّ» مفتوح», card «ما رد» enabled. Not re-run this round (covered by tests, were live in round 2): other-agent device 404, reading-before-press, revoked device | **PASS** | docs/agents/parity3/mine-390-paired-reading-unlock.jpg |
| 9b | Paired phone, UI: the open «شو صار؟» sheet (**new, narrow**) | the sheet's «ما رد» unlocks from the same reading as the card | With the reading in (tracker says «مفتوح», server would answer 200) the sheet that «اتصال» opened **stays locked and keeps counting «استنّى 22 ث … 7 ث»** (polled 24 s, `disabled=true` throughout); closing it unlocks the card button. `CallOutcomeSheet.tsx:229-236` computes `proofLock` from the timer only — it never reads its own `reading` prop | **FAIL** | src/components/confirmation/CallOutcomeSheet.tsx — docs/agents/parity3/mine-390-paired-reading-unlock.jpg |

### 1.1 Numbers behind 3 and 4 (first order row / «اتصال» top, 390×844, px)

| Case | owner row | supervisor row | «اتصال» (flow default; bar 61) | «اتصال» (proof ON; bar 153) |
|---|---|---|---|---|
| Android UA, or installed PWA (no install bar) · health off | 635 | 691 | 639–687, bar top 726 → **hit** | 561–609, bar top 634 → **hit** |
| same · health card on | 683 | 739 | — | — |
| iPhone Safari first visit (install bar 69 px) · health off | 704 | **760** (row 747–823; nav 787) | 708–756, bar top 726 → **not hit** | 630–678, bar top 634 → **not hit** |
| same · health card on | **752** | **808** (behind the nav) | — | — |

Round 2 for comparison (banner showing / dismissed): owner 785 / 668, supervisor 919 / 802; bar 109 px.

## 2. Regression walk — screens re-walked on the new main

### A. «التوزيع» — `/confirmation/distribution`

| # | Item | Measured | Result |
|---|---|---|---|
| A1 | «شغّال هلّق: …» + since | PASS live: «شغّال هلّق: بالقواعد/ذكي/يدوي — المشرف بيوزّع/البنات بيختاروا من 30/11, 19:18» in all 4 modes | **PASS** |
| A2 | Mode bar: 3 equal buttons | PASS (يدوي · بالقواعد · ذكي, 390 and 1280) | **PASS** |
| A3 | Mode switch = confirm step, key check, audit | PASS: 6 `CONFIRMATION_MODE_SWITCHED` audit rows from this run; PUT without `confirm` → tests | **PASS** |
| A4 | Supervisor without `mode_switch`: refusal with reason | PASS: PUT = **403**; 390 shows the reason behind «ليش؟» (one line), 1280 shows both sentences | **PASS** |
| A5 | Strip card contents | PASS: status · بإيدها 3 من 500 · أكّدت · نسبة التأكيد · السحب الجاي · «غير مربوط»/«مربوط» | **PASS** |
| A6 | Strip = one card + next peeking, snap | PASS: `x mandatory`, 2nd card peeks 58 px at 390, page 390/390 | **PASS** |
| A7 | Click a card filters by that agent | PASS by code/tests (not clicked) | **PASS** |
| A8 | Search + ONE «فلاتر» | PASS: sheet has المنتج · المصدر · المحافظة · «شركة الشحن» · «تاريخ الطلب» (labels in `DistributionOrdersList.tsx:277-286`) · «احفظ هذا العرض» · smart filters · مسح | **PASS** |
| A9 | Status chips with counts in ONE scrollable row | PASS: 8 chips, row 48 px, `overflow-x:auto`, 587/366 inside, page 390/390 | **PASS** |
| A10 | No horizontal scroll | PASS (defect 1) | **PASS** |
| A11 | First order row in the first screen | **FAIL — defect 3** (iPhone first visit: supervisor 760/808; no install bar: 691/739) | **FAIL** |
| A12 | Two-line rows | PASS | **PASS** |
| A13 | Expanded row: الجاي · ليش هون · سير الطلب · سجّل النتيجة · حوّل · رجّعه للطابور | PASS live (رجّعه للطابور on a held order) | **PASS** |
| A14 | List / board toggle | PASS | **PASS** |
| A15 | Board: column per on-duty agent + queue | PASS live: «الطابور (7)» + «موظف التأكيد (1)», 390/390, 1280/1280 (drag / «حوّل لـ» execution + override log: tests, not executed) | **PASS** |
| A16 | MANUAL «المشرف بيوزّع» controls | PASS live: 8 checkboxes + «حدّد الكل» + «أعطي المحدّد لـ» + «وزّع الطابور بالتساوي | **PASS** |
| A17 | MANUAL «البنات بيختاروا»: agent sees queue | PASS (defect 5) | **PASS** |
| A18 | AI: suggestion, «اسأل الذكاء», «شو بيقرا الذكاء…», decision log | PASS live (ships OFF; switched to AI by the owner door for the walk, back to RULES) | **PASS** |
| A19 | «صحة الطابور» card | PASS (documented limit — defect 6) | **PASS (documented limit)** |
| A20 | Smart filters with counts | PASS (بدها تدخّل 7 · إجباري 0 · آخر محاولة 0 · بإيد البنات 1 · بالطابور 7 · تعديل يدوي 0) | **PASS** |
| A21 | One «clear filters» control | PASS (code) | **PASS** |
| A22 | Preview tools / «الآن» wheel absent | PASS (no «أدوات المعاينة» / «تخطّي العدّاد», 390 and 1280) | **PASS** |

### B. Rules center — `/confirmation/rules`

| # | Item | Measured | Result |
|---|---|---|---|
| B1 | Collapsed `<details>` with one-line summaries | PASS live: 13 `<details>`, 0 open on load, each with a summary line | **PASS** |
| B2 | Two groups: البنات وقواعدهن · القواعد العامة | PASS live (headings seen) | **PASS** |
| B3 | Agents column with عامة/خاصة | PASS live (defect 8) | **PASS** |
| B3b | Agent card rows | PASS (defect 8) | **PASS (documented limit)** |
| B4 | Pull order drag + arrows, «الجديد» locked | PASS: «ترتيب السحب» card + ▲▼ seen; drag/`الجديد` lock by tests | **PASS** |
| B5 | Plan builder (2–7 attempts) | PASS: «خطة «لا رد»» card present; behaviour by tests | **PASS** |
| B6 | Forced hours | PASS: «الساعات الإجبارية وجدول اليوم» present, «لا رد» مطفية · الاسترجاع مطفي; tests | **PASS** |
| B7 | Today table | PASS (same card) | **PASS** |
| B8 | Deferred | PASS: «المؤجلة» card | **PASS** |
| B9 | Single winback editor | PASS: «الاسترجاع» card, no second editor | **PASS** |
| B10 | Issues auto-exit | PASS: «الإشكالات بيطلع لحاله لما ينتصلّح» | **PASS** |
| B11 | Base numbers; work hours not edited here | PASS: «الأرقام الأساسية»; hours read-only on the agent card | **PASS** |
| B12 | Sticky save bar «ما في تعارض» | PASS live («ما في تعارض» / «ما في تعديل» fixed bar at 1280; after «عطيها دور» the edit shows pending) | **PASS** |
| B13 | Effective-from, undo, versions | PASS live: «من بداية الدوام الجاي» / «هلق» / «تراجع عن التعديل» (the seat edit was NOT saved) | **PASS** |
| B14 | Agent-flow card | PASS live: «شاشة البنات الجديدة (بهالمتجر)» with «إطفاء — رجّع الشاشة القديمة» | **PASS** |
| B15 | «مين مربوطة بالقواعد» + «افحص موظفة» | PASS live | **PASS** |
| B16 | Old experimental switches (call proof, queue priority, intake filter, …) | PASS live: «إثبات المكالمات» · «أولوية الطابور» · «أدوات ومفاتيح» cards | **PASS** |
| B17 | 390/390 with every card open; supervisor read-only; agent denied | PASS: all 13 open → 1280/1280, 390/390; supervisor GET 200 / PUT 403; agent «لا تملك صلاحية لهذه الشاشة», GET/PUT 403 | **PASS** |

### D. «شغلي» — `/confirmation/mine` (flow ON)

| # | Item | Measured | Result |
|---|---|---|---|
| D1 | Header: status now, ساعة «لا رد», ساعة الاسترجاع, work hours | PASS: «على الدوام من 19:03» + «دوامك: 00:00 – 23:59» live; the two forced-hour lines only appear with forced hours (not in the fixture): code/tests | **PASS** |
| D2 | Bottom pull bar, «الزبون على الخط», three caps | PASS live (بإيدك x / y · بلا محاولة · سحبات آخر ساعة) | **PASS** |
| D3 | «اسحبي التالي: <bucket> (إجباري)» | PASS by code/tests (no forced bucket in the fixture) | **PASS** |
| D4 | After a pull the bar says finish the call first | PASS live: «اسحب طلب جديد — خلّصي اللي فوق أول» (button alone, 61 px) | **PASS** |
| D5 | ONE active order + «كمان بإيدي» | PASS live earlier rounds; this round 1 active order (+ «+ 1 محجوز لك» on the header) | **PASS** |
| D6 | First view contents | PASS | **PASS** |
| D7 | Contact row | PASS (defect 7) | **PASS** |
| D8 | Contact row + first outcomes reachable right after a pull | **FAIL — defect 4** (iPhone first visit with the install bar) | **FAIL** |
| D9 | «ردّ» group: تأكيد الطلب full width + تأجيل · متابعة · العميل رفض | PASS | **PASS** |
| D10 | «ما ردّ» locked until proof, says why | PASS live: «استنّى 31 ث من ضغطة «اتصال»» | **PASS** |
| D11 | «غير هيك»: رقم خاطئ · إشكال · العميل أجاب | PASS live (390): «رقم خاطئ · إدخال إشكال · العميل أجاب» | **PASS** |
| D12 | Call tracker: اتصال n · بلّش HH:MM · countdown; helper ring/talk | PASS live: «اتصال 1 بلّش 19:24 · رنّ 3 ث · ما رد — الحكي 0:00 · «ما ردّ» مفتوح» (the sheet lock: **9b**) | **PASS** |
| D13 | Every press = one POST /contact-attempts | PASS (observed: pull, press, no-answer = 3 requests) | **PASS** |
| D14 | «شو صار؟» sheet, same flow | PASS (see 9b for the helper unlock inside it) | **PASS** |
| D15 | «تفاصيل وتعديل», «قوايمي», «أكّدتها اليوم», «أرقامي اليوم» | PASS live | **PASS** |
| D16 | Tools row | PASS: seed agent shows «المساعد الذكي» only (its own keys); owner/supervisor key sets not re-checked | **PASS** |
| D17 | «الزبون على الخط» kept | PASS | **PASS** |
| D18 | Winback order card | PASS by code/tests (no winback order in the fixture) | **PASS** |
| D19 | MANUAL A: notice replaces the pull box | PASS live (notice, 0 pull buttons) | **PASS** |
| D20 | MANUAL B: queue list | PASS (defect 5) | **PASS** |
| D21 | No horizontal scroll | PASS 390/390, 1280/1280 (screen matrix below) | **PASS** |
| D22 | Agent never sees rules / others / mode switch | PASS live: `/confirmation/rules` → «لا تملك صلاحية», rules GET/PUT 403; `/confirmation/issues` denied; `/confirmation/distribution` and `/queue` → redirect to «شغلي»; round-2 14-door probe by `pull-authority`/door tests (green) | **PASS** |
| D23 | Supervisor with `confirmation.pull`: «شغلي» + «التوزيع» | PASS: supervisor opens /confirmation/mine (390/390, 1280/1280) and /distribution | **PASS** |

### 390 / 1280 scrollWidth on every screen, each role that can open it (shell banner state recorded by the run: shown on `/orders`, `/dashboard`, `/confirmation/queue|follow-up|winback-list|issues|rules`; **not** shown on `/confirmation/mine` and `/confirmation/distribution` — in flow, never an overlay)

| Screen | owner | supervisor | agent |
|---|---|---|---|
| `/confirmation/queue` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | → «شغلي» |
| `/confirmation/mine` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | 390/390 · 1280/1280 |
| `/confirmation/follow-up` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | → «شغلي» (tab=postponed) |
| `/confirmation/winback-list` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | 390/390 · 1280/1280 |
| `/confirmation/issues` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | 403 screen |
| `/confirmation/rules` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | 403 screen |
| `/confirmation/distribution` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | → «شغلي» |
| `/orders` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | 390/390 · 1280/1280 |
| `/dashboard` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | 390/390 · 1280/1280 |

### Must-keep inventory (spec 2.9)

Re-seen live this round: «صحة الطابور» + «الطلبات الجديدة» (`/queue`), follow-up / winback-list / issues open for owner and supervisor, rules cards («افحص موظفة», «مين مربوطة بالقواعد», the experimental switches), «شغلي» («الزبون على الخط», «مساعد الاتصال» pairing, «شو صار؟», «تفاصيل وتعديل»), «رجّعه للطابور», `/orders` panel with the long SMS label. Not seen live (no data in the fixture), judged by code/tests as in rounds 1–2: issues actions «صحّح البيانات» / «إبطال الطلب», the ownership bar, the duplicate-alert dialog, the winback card. No removal found; hygiene `nothing-unused-ships` / `ui-inventory` tests are green. (Not counted as separate rows.)

### Quality gates §6, hygiene, payload

| Gate | Item | Evidence | Result |
|---|---|---|---|
| 1 | Flow OFF ⇒ 7-day replay identical | `replay/the-seven-day-pull-replay.test.ts` inside the full run (1574 files green) | **PASS** |
| 2 | Validator refuses every 2.6 conflict | `conflicts.test.ts` green; live «ما في تعارض» state | **PASS** |
| 3 | No simulated minute leaves all on-duty agents forced | `conflicts.test.ts` green | **PASS** |
| 4 | Agent token → 403 on rules, permissions, mode, others' | live: rules GET/PUT 403 (agent), mode PUT by supervisor 403; `pull-authority.test.ts` green | **PASS** |
| 5 | «لا يرد» not recordable without press + proof seconds, on the SERVER | live 409 `CALL_TOO_SOON` (3 cases) / 200 after the wait; test file green | **PASS** |
| 6 | Winback price ≠ server offer price rejected | test file green (in the full run) | **PASS** |
| 7 | Mode switch, overrides, rule changes → audit | live audit rows: `CONFIRMATION_MODE_SWITCHED` ×6, `CONFIRMATION_AGENT_FLOW_SWITCHED`, `CALL_PROOF_SWITCHED` ×11, `QUEUE_PRIORITY_SWITCHED` ×7, `CONTACT_ATTEMPT_RECORDED` ×25, `CALL_PROOF_REFUSED` ×3 | **PASS** |
| 8 | One agent on duty: New first, then forced bucket | `pull-decision.test.ts`, `conflicts.test.ts` green | **PASS** |
| 9 | Every screen matches the reference structure, per role, desktop + 400/390 | **FAIL** only through defects 3 and 9b (everything structural passes) | **FAIL** |
| 10 | 390 px: no h-scroll; pull→call→outcome without scrolling; 3 taps; supervisor sees first row | no h-scroll PASS; 3 taps PASS; without scrolling and supervisor first row **FAIL on iPhone first visit (defects 3, 4)**, PASS without the install bar | **FAIL** |
| 11 | Tracker: count, start, elapsed, countdown; every press in the contact log | PASS live | **PASS** |
| 12a | Paired phone: tracker shows helper ring/talk | PASS live (Android UA) | **PASS** |
| 12b | …and no-answer unlocks from that reading | server + card PASS; open sheet **FAIL (9b)** | **FAIL** |
| 12c | Unpaired: timer path; no second proof route/table | PASS live; one route `/api/call-helper/reading`, one table `CallHelperReading` | **PASS** |
| H | Hygiene tests | `npx vitest run src/lib src/components` → **1574 files, 28,791 tests passed, 4 skipped, 0 failed** (633 s). Includes `quality-gates`, `ui-debt`, `nothing-unused-ships`, first-load ceilings | **PASS** |
| B | Payload budget (CSS_BUDGET_KB 91.99) | production build (`NEXT_DIST_DIR=.next-prod next build`): CSS in first load = **92,025 bytes = 89.868 KB**, room **2.12 KB** under 91.99 (`quality-gates.test.ts` 11/11 with `REQUIRE_BUILD=1`) | **PASS** |

## 3. What I could not check live

The Android app itself; a forced bucket and the header's forced-hour lines (need forced hours effective now); winback card, issues actions, duplicate-alert dialog, ownership bar; board drag/«حوّل لـ» execution; a supervisor holding `mode_switch`; the round-2 negatives of defect 9 (other agent's device, reading before the press, revoked device) were not re-run — tests green. Fixture-only edits: cloned orders, second agent, switches, work hours — all in a throw-away DB.

## 4. FAIL list — fix briefs (nothing was fixed here)

| Defect | Exact files | Fix brief |
|---|---|---|
| **A — 3 and 4 residual** (rows 3, 4, A11, D8, gates 9 and 10) | `src/components/shell/InstallApp.tsx` (the install bar), `src/components/shell/Shell.tsx` (where it and `TryTheNewLook` are mounted — PY4 already hides the latter on `/confirmation/mine` and `/confirmation/distribution`) | On iOS the 69 px install bar («ثبّت النظام على هاتفك … ثبّت / ليس الآن») is drawn on every route until the user presses «ليس الآن». On a first visit from iPhone Safari it pushes the supervisor's first order row to y 760 (808 with the health card, i.e. behind the 787 bottom nav) and puts «اتصال» (708–756) behind the 61 px pull bar (top 726), so a real tap at scroll 0 does nothing. Apply the same rule PY4 used for the promo: do not render the install bar on `/confirmation/mine` and `/confirmation/distribution` (or move it below the content / into the menu on those two routes, or make it a one-line 40 px strip). Re-measure on an iPhone UA with nothing dismissed: supervisor first row ≤ ~730 (with the health card on, ≤ ~730 needs another ~10 px — e.g. fold the «صحة الطابور» card into the strip line), «اتصال» `elementFromPoint` hit, real touch tap posts. |
| **B — 9b** (rows 9b, gate 12b) | `src/components/confirmation/CallOutcomeSheet.tsx` (lines ~229–236, `proofLock`) | `proofLock` is derived from `call.startedAt + proofMs` only; the sheet already receives `reading` (`readingOrder`, the «سجل التلفون» line) but never lets it unlock «ما رد» / «مشغول» / «مسكّر», whereas the card (`CallTracker`/`useHelperReading`) does and the server accepts (200). When `reading` is present for this press (same predicate the card uses to say «مفتوح»), return `null` for `proofLock` so the open sheet unlocks without waiting out the 30 s. Add a test next to the sheet's existing proof tests: paired + reading → «ما رد» enabled at t < proofSeconds. |

90 PASS / 8 FAIL
