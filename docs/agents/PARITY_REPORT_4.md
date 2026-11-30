# PARITY REPORT 4 — مركز التأكيد (final gate, round 4)

**107 PASS / 0 FAIL** (rows) — defects **A** (install bar on iPhone, defects 3 and 4 residual) and **B** (9b, the open «شو صار؟» sheet ignores the helper reading) are **closed**; all 9 original defects re-checked, nothing regressed by #549–#553.

Reviewer: built nothing, fixed nothing. Base: `main` @ `211d03e` (adds #552 PZ-B and #553 PZ-A on top of round 3's `22aec49`).
Sources: `docs/confirmation-center/preview.html`, `SPEC_finish_to_the_end.md` (PART B, §6), `AGENTS.md`, `docs/agents/BOARD.md`, `PARITY_REPORT_2.md`, `PARITY_REPORT_3.md`.

## How it was checked (honest)

- **The real app, run locally** — `next dev` on a throw-away local Postgres 16, `prisma migrate deploy`, the repo's demo seed (fake company/products/customers), local-only `JWT_SECRET` / `APP_ENCRYPTION_KEY` / demo passwords; no production data, no real secret. Chromium/Playwright: **iPhone 13 touch + iOS Safari UA at 390×844** (the device's own 664 px viewport was overridden to 844 so numbers compare 1:1 with rounds 2–3), **Pixel 7 UA at 390×844** (Android), **iPhone UA + `navigator.standalone=true`** (installed PWA), and **1280×900**; deviceScaleFactor 1 for measuring, shots saved at CSS size. Roles really signed in, one session per role shared by all contexts: owner = `SUPER_ADMIN`, supervisor = `CONFIRMATION_SUPERVISOR` (no `mode_switch`), agent and a second agent = `CONFIRMATION_AGENT`.
- **Nothing dismissed** (the point of round 4): every fresh context starts with empty localStorage — no `zaki.install.later`, no `zaki.newlook.answered`. Fixture (SQL / owner doors only, throw-away DB): 8 cloned `NEW` orders, a second agent (+ its country access), country work hours 00:00–23:59 with no weekend, `CHECK_IN` marks, agent flow ON (`PUT …/agent-flow`), tour done, «إثبات المكالمات» / «أولوية الطابور» toggled through their owner doors as each row says (both left OFF), modes switched through `PUT /api/confirmation/distribution/mode` with `confirm` (left on «بالقواعد»). The agent-card walk used the store without job roles, as round 3 did (a job role turns the card into a role card — same data, different layout).
- **Paired phone** = the real routes `POST /api/call-helper/pair-code` (agent session) → `/pair` (code) → `/reading` (Bearer token), reading phone = the customer's phone. The sheet's helper hook is armed only when the page «comes back» from the dialler; the harness fires the `focus` event 0.3 s after the press (that is what a real return does). No Android app was run.
- Every «ما رد» tap in the sheet shows the 3-second undo («بينحفظ «ما رد» بعد 3 · تراجع») before the POST leaves — the harness waits 6 s.
- One harness mistake corrected along the way: a production `next build` run beside `next dev` made Tailwind scan the build folder and broke dev's CSS; the first matrix/rules pass was discarded and everything below comes from the clean re-run (build folder deleted, `tsconfig.json` restored).
- Screenshots: `docs/agents/parity4/*.jpg` (19 files, ~0.6 MB). Look: OMS dark theme vs light reference is not a difference (spec §4).

## Summary

| Group | Rows | PASS | FAIL |
|---|---|---|---|
| 1. Round-1 defects re-verified (9, + A, B, + the defect-9 negatives) | 19 | 19 | 0 |
| A. «التوزيع» | 22 | 22 | 0 |
| B. Rules center | 18 | 18 | 0 |
| D. «شغلي» | 23 | 23 | 0 |
| Screen × role matrix | 9 | 9 | 0 |
| Gates §6 + hygiene + payload | 16 | 16 | 0 |
| **Total** | **107** | **107** | **0** |

(«PASS (documented limit)» rows — 6, 8, A19, B3b — are counted as PASS, as in round 3.)

Round 3 → round 4: **PZ-A worked** — on `/confirmation/mine` and `/confirmation/distribution` the install bar is not drawn (iOS first visit, nothing dismissed: supervisor first row 691, owner 635, «اتصال» 639–687 and hit), and it still shows (69 px) and dismisses on every other route. **PZ-B worked** — with a reading in for this press the open sheet's «ما رد» unlocks 2.9 s after the press (one poll, proof 30 s) and the server answers 200; no reading / a reading received before the press / unpaired stay locked and the server answers 409. Items 6 and 8 stay «PASS (documented limit)»:
- **6** — the «صحة الطابور» card is a one-line link to `/confirmation/queue`, hidden while «أولوية الطابور» is OFF (the reference always draws an in-place `<details>`).
- **8** — the model has no per-agent hand-limit field; «خصّصها» on hand limit opens «قواعد خاصة» (a row of the existing special-rules engine).

Two observations that are **not** FAILs (listed at the end, §5) — the sheet/card unlock predicate is slightly looser than the server's, and the server accepts a late-received reading with an older `startedAt`.

---

## 1. The 9 round-1 defects (+ A, B), re-verified in the running app

| # | Screen · role · viewport | Expectation | Measured | Result | File path / evidence |
|---|---|---|---|---|---|
| 1 | «التوزيع» 390 and 1280 — no h-scroll (owner, supervisor, 4 modes, board) | scrollWidth = clientWidth | 390/390 and 1280/1280 on every combination: MANUAL «المشرف بيوزّع», MANUAL «البنات بيختاروا», بالقواعد, ذكي × owner/supervisor × 390/1280, plus the board at both sizes | **PASS** | docs/agents/parity4/dist-owner-board-390.jpg |
| 2 | Agents-strip card, 390 | readable, stacked, no overlap, ≤ 110 px, snap, next card peeks | card **104 px** at 390 (121 at 1280), 2 cards, `scroll-snap-type: x mandatory`, the 2nd card peeks **74 px** at 390 (card width 286); card text is one clean stack (name · غير مربوط · بالترتيب · بإيدها · أكّدت · نسبة التأكيد · السحب الجاي) | **PASS** | docs/agents/parity4/dist-sup-390-iphone-health-on.jpg |
| 3a | «التوزيع» first order row, **iPhone Safari UA, nothing dismissed**, health card OFF, owner AND supervisor (**was FAIL**) | first row top ≤ ~730, above the 57 px bottom nav (top 787), no h-scroll | install bar **not rendered** on this route. Owner row text top **635** (box 622–698), supervisor **691** (box 678–754); nav top 787; 390/390 | **PASS** | src/components/shell/Shell.tsx:98 — docs/agents/parity4/dist-owner-390-iphone-nothing-dismissed.jpg, docs/agents/parity4/dist-sup-390-iphone-nothing-dismissed.jpg |
| 3b | same, health card ON (`أولوية الطابور` ON, link card 40 px) | same | owner **683** (box 670–746), supervisor **739** (box **726**–802; the row's first line is above the nav, the second line sits under it). Row box top ≤ 730 ✔; text top is 9 px over the «~730» mark — **identical to round 3's no-bar numbers**, so «phone spacing for the health card» (#553) bought no measurable pixels here. Judged **PASS** on the «~» tolerance and because the defect-3 cause (install bar) is gone; see §5 | **PASS** | docs/agents/parity4/dist-sup-390-iphone-health-on.jpg |
| 3c | same, **Android UA** and **installed PWA** (iPhone UA + `standalone`) | same | identical to 3a/3b: owner 635 / 683, supervisor 691 / 739; no install bar; 390/390 | **PASS** | src/components/shell/InstallApp.tsx |
| 4a | «شغلي» after a pull, iPhone UA, nothing dismissed, 390×844 (**was FAIL**) | «اتصال» hit by `elementFromPoint` at scroll 0; real touch tap opens «شو صار؟» and POSTs | pull bar **689–733** (button alone); «اتصال» **639–687** → `hit=true`, `scrollY=0`; `touchscreen.tap` opens «شو صار؟» and `POST /api/orders/:id/contact-attempts` 200. With «إثبات المكالمات» ON the bar is taller and «اتصال» sits **561–609** → `hit=true`, tap posts. Install bar: not rendered on this route | **PASS** | src/components/shell/Shell.tsx:98 — docs/agents/parity4/mine-390-iphone-after-pull.jpg, docs/agents/parity4/mine-390-iphone-sheet-after-call.jpg |
| 4b | 3 taps pull → اتصال → ما رد, iPhone / Android / proof ON | 3 requests, ما رد reachable | **3 requests in all three runs**: `POST /api/confirmation/pull` 201 · `contact-attempts` (the press) 200 · `contact-attempts` (ما رد, after the 3 s undo) 200. The sheet's «ما رد» is at 663–711, in view. Proof OFF: not locked. Proof ON (30 s): locked with «استنّى 30 ث من ضغطة «اتصال»…», enabled after 32 s, tap posts | **PASS** | src/components/screens/ConfirmationMineScreen.tsx |
| 4c | Install bar on the other routes (iPhone UA, nothing dismissed) | still shown, dismissable | `/orders`, `/confirmation/queue`, `/confirmation/rules`: bar **69 px** each; `/confirmation/mine` and `/distribution`: none. «ليس الآن» → bar gone at once, `localStorage zaki.install.later` set, still gone on the next route. **Android UA: no bar in headless** — Chrome's `beforeinstallprompt` is not emulated, so only the iOS path is measured | **PASS** | src/components/shell/InstallApp.tsx, src/components/shell/Shell.tsx — docs/agents/parity4/install-bar-orders-iphone.jpg |
| 5 | MANUAL «البنات بيختاروا»: AgentPick; MANUAL «المشرف بيوزّع»: notice | list of «اسحبيه», no pull button / notice | agent 390, «البنات بيختاروا»: **«الطابور (10)» + 10 «اسحبيه»**, pull button 0; «المشرف بيوزّع»: 0 pull buttons, 0 «اسحبيه», notice «المشرفة بتعطيكي الطلبات، وبتطلع هون لحالها. بإيدك 0»; 390/390 | **PASS** | docs/agents/parity4/mine-390-agents-pick.jpg |
| 6 | «صحة الطابور» card on «التوزيع» | present, one line, links `/confirmation/queue` | «أولوية الطابور» ON: link card **40 px (390) / 44 px (1280)**, `href=/confirmation/queue`, tap navigates; **OFF: not drawn**. Unchanged from rounds 2–3 | **PASS (documented limit)** | docs/agents/parity4/dist-sup-390-iphone-health-on.jpg |
| 7 | Third contact button in «شغلي» = «رسالة»; order panel keeps «الرسائل النصية من الموبايل» | labels | 390 (touch): `اتصال (tel:) · رسالة · واتساب`; 1280: `اتصال · واتساب` + the muted word «رسالة» (desktop cannot `sms:` — by design); `/orders?highlight=` panel contains «الرسائل النصية من الموبايل», 0 short «رسالة» buttons | **PASS** | docs/agents/parity4/order-panel-sms-label-1280.jpg |
| 8 | Rules-center agent card | ع الدوام, work hours read-only, turn ▲▼, hand limit عامة/خاصة | click the agent's row: `بالدوام: سجّلت بداية دوامها` (عامة) · `ساعات دوامها: 00:00–23:59` (عامة, «غيّرها من صفحتها») · `حد اليد: 3 — من القاعدة الأساسية` (عامة, «خصّصها») · «عطيها دور». After seating (not saved): `الدور 1`, `دورها بالدورة: الدور 1` (خاصة إلها), ساعة «لا رد», بتاخد استرجاع, ساعة الاسترجاع (each عامة + «خصّصها»), buttons «قدّم الدور 1» / «أخّر الدور 1»; 1280/1280 and 390/390. **Limit (unchanged):** no per-agent hand-limit field; «خصّصها» opens «قواعد خاصة» | **PASS (documented limit)** | docs/agents/parity4/rules-agent-card-seated-1280.jpg |
| 9 | Paired phone: «ما ردّ» unlocks from the reading before proof seconds, on the SERVER | server + card | proof ON (30 s). Unpaired: «ما رد» 14 s after the press **409 CALL_TOO_SOON**, UI locked, unlocks at ~32 s. Paired + reading of this press → «ما رد» tap **200** (≈ 3 s after the press). Paired, no reading → **409** | **PASS** | src/lib/call-proof-guard.ts, src/app/api/call-helper/reading/route.ts — docs/agents/parity4/mine-390-unpaired-locked.jpg |
| 9b | Paired phone, UI: the open «شو صار؟» sheet (**was FAIL**) | unlocks from the same reading as the card, within one poll | Android UA, proof ON 30 s: press at t0, helper `focus` at +0.3 s, reading posted at +0.8 s (200) → sheet polled every 0.25 s: **first «ما رد» enabled at t+2.9 s** (the second poll, 2.5 s after arming) with the «سجل التلفون» line (`data-helper-reading`) shown; tapping it → `contact-attempts` **200** | **PASS** | src/components/confirmation/CallOutcomeSheet.tsx:229-232 — docs/agents/parity4/mine-390-paired-sheet-unlocked.jpg |
| 9c | Paired, **no reading** | sheet stays locked until the timer | with the helper armed (focus fired) and no reading: sheet **LOCKED at 14 s**, no helper line; server at 14 s **409 CALL_TOO_SOON**; the earlier unpaired run counted «استنّى 29…21 ث» and opened at 33 s (timer) | **PASS** | docs/agents/parity4/mine-390-paired-no-reading-locked.jpg |
| 9d | Paired, **reading received before the press** (older call, `startedAt` 90 s old) | still locked, server refuses | UI at 14 s: **LOCKED**, no helper line; server **409 CALL_TOO_SOON** | **PASS** | src/lib/call-proof-guard.ts:85-100 |
| 9e | Round-3 negative: **another agent's device** posts a reading for this order | refused, nothing unlocks | reading POST **404** (not her order); sheet locked at 14 s; server **409** | **PASS** | src/app/api/call-helper/reading/route.ts |
| 9f | Round-3 negative: **revoked device** | reading refused, an old reading does not count | revoked device's POST **401**; reading sent before revoking + revoked after the press → server **409** (also with the reading received after the press, then revoked: **409**). See §5 for the sheet's own state in that case | **PASS** | src/lib/call-proof-guard.ts:95-98 |
| 9g | Round-3 negative: **reading before the press** | not accepted | = 9d (received before the press): UI locked, server 409 | **PASS** | src/lib/call-proof-guard.ts |

### 1.1 Numbers behind 3 and 4 (first order row text top / «اتصال» top, 390×844, px)

| Case | owner row | supervisor row | «اتصال» (proof OFF) | «اتصال» (proof ON) |
|---|---|---|---|---|
| iPhone Safari UA, **nothing dismissed**, health off | 635 | 691 | 639–687, hit | 561–609, hit |
| same, health card on | 683 | 739 (box 726) | — | — |
| Android UA | 635 / 683 | 691 / 739 | 639–687, hit | — |
| iPhone UA, installed PWA (`standalone`) | 635 / 683 | 691 / 739 | — | — |

Round 3 for comparison (iPhone, install bar showing): owner 704 / 752, supervisor **760 / 808**; «اتصال» 708–756 under the bar → **not hit**.

---

## 2. Regression walk — screens re-walked on the new main

### A. «التوزيع» — `/confirmation/distribution`

| # | Item | Measured | Result |
|---|---|---|---|
| A1 | «شغّال هلّق: …» + since | live in all 4 modes: «يدوي — المشرف بيوزّع», «يدوي — البنات بيختاروا», «بالقواعد», «ذكي» + «من 30/11, hh:mm»; owner and supervisor, 390 and 1280 | **PASS** |
| A2 | Mode bar: 3 equal buttons | يدوي · بالقواعد · ذكي present on every combination | **PASS** |
| A3 | Mode switch = confirm step, audit | owner `PUT` with `confirm` 200 ×5 (`changed:true`); the 403/400 paths are test-covered | **PASS** |
| A4 | Supervisor without `mode_switch`: refusal with reason | supervisor `PUT` = **403** («لا تملك صلاحية «تبديل وضع التوزيع…»»); agent `PUT` mode and agent-flow = 403 | **PASS** |
| A5 | Strip card contents | status · بإيدها 0 من 500 · أكّدت · نسبة التأكيد · السحب الجاي · غير مربوط | **PASS** |
| A6 | Strip = one card + next peeking, snap | `x mandatory`, 2 cards, 2nd peeks 74 px at 390; page 390/390 | **PASS** |
| A7 | Click a card filters by that agent | by code/tests (not clicked) | **PASS** |
| A8 | Search + ONE «فلاتر» | sheet: المنتج · المصدر · المحافظة · شركة الشحن · تاريخ الطلب · احفظ هذا العرض · مسح — all present, owner/supervisor, 390 and 1280 | **PASS** |
| A9 | Status chips with counts in ONE scrollable row | 8 chips (الكل · جديد · لا رد · مؤجل · استرجاع · إشكال · مؤكد · ملغي نهائي), row 48 px at 390 (`overflow-x:auto`, 595 inside 366), 36 px at 1280, page 390/390 | **PASS** |
| A10 | No horizontal scroll | = defect 1 | **PASS** |
| A11 | First order row in the first screen | = rows 3a–3c (iPhone nothing dismissed: owner 635, supervisor 691; health on: supervisor box 726 / text 739) | **PASS** |
| A12 | Two-line rows | row box 76 px: order number + product line, then status line | **PASS** |
| A13 | Expanded row: الجاي · ليش هون · سير الطلب · سجّل النتيجة · حوّل · رجّعه للطابور | live at 1280 on an order held by the agent: all six present (رجّعه للطابور only on held orders, as designed; the queued rows show the other five) | **PASS** |
| A14 | List / board toggle | قائمة / لوحة both work | **PASS** |
| A15 | Board: column per on-duty agent + queue | «الطابور (10) · موظف التأكيد · موظفة تأكيد ٢», 390/390 and 1280/1280 (drag / «حوّل لـ» execution + override log: tests, not executed) | **PASS** |
| A16 | MANUAL «المشرف بيوزّع» controls | «حدّد الكل» · «أعطي المحدّد لـ» · «وزّع الطابور بالتساوي» present (owner + supervisor, 390 and 1280) | **PASS** |
| A17 | MANUAL «البنات بيختاروا»: agent sees queue | = defect 5 | **PASS** |
| A18 | AI: suggestion, «اسأل الذكاء», «شو بيقرا الذكاء…» | both present in ذكي mode (ships OFF; switched by the owner door for the walk, back to RULES) | **PASS** |
| A19 | «صحة الطابور» card | = defect 6 | **PASS (documented limit)** |
| A20 | Smart filters with counts | present (إجباري on 1280 / بدها تدخّل … بالطابور …); counts by the page's own code | **PASS** |
| A21 | One «clear filters» control | «مسح» in the sheet | **PASS** |
| A22 | Preview tools / «الآن» wheel absent | no «أدوات المعاينة» / «تخطّي العدّاد», 390 and 1280, every mode | **PASS** |

### B. Rules center — `/confirmation/rules`

| # | Item | Measured | Result |
|---|---|---|---|
| B1 | Collapsed `<details>` with one-line summaries | 13 `<details>`, 0 open on load, each with a summary line (owner 1280, owner 390, supervisor 1280) | **PASS** |
| B2 | Two groups: البنات وقواعدهن · القواعد العامة | both headings present | **PASS** |
| B3 | Agents column with عامة/خاصة | = defect 8 | **PASS** |
| B3b | Agent card rows | = defect 8 | **PASS (documented limit)** |
| B4 | Pull order drag + arrows, «الجديد» locked | «ترتيب السحب» card + «قدّم/أخّر الدور» seen; drag / lock by tests | **PASS** |
| B5 | Plan builder (2–7 attempts) | «خطة «لا رد»» card present; behaviour by tests | **PASS** |
| B6 | Forced hours | «الساعات الإجبارية وجدول اليوم»: «لا رد» مطفية · الاسترجاع مطفي | **PASS** |
| B7 | Today table | same card | **PASS** |
| B8 | Deferred | «المؤجلة» card | **PASS** |
| B9 | Single winback editor | «الاسترجاع» card only | **PASS** |
| B10 | Issues auto-exit | «الإشكالات — بيطلع لحاله لما ينتصلّح» (title/hint on two lines) | **PASS** |
| B11 | Base numbers; work hours not edited here | «الأرقام الأساسية»; the agent card shows hours read-only («غيّرها من صفحتها») | **PASS** |
| B12 | Sticky save bar «ما في تعارض» | live: «ما في تعارض» / «ما في تعديل» for the owner; after «عطيها دور» a pending edit with «تراجع…» (not saved) | **PASS** |
| B13 | Effective-from, undo, versions | «تراجع» present on a pending edit; nothing saved | **PASS** |
| B14 | Agent-flow card | «شاشة البنات الجديدة (بهالمتجر)» — «شغّالة: البنات على الشاشة والسحب الجديد» + «إطفاء — رجّع الشاشة القديمة» | **PASS** |
| B15 | «مين مربوطة بالقواعد» + «افحص موظفة» | both present | **PASS** |
| B16 | Old experimental switches | «إثبات المكالمات» · «أولوية الطابور» · «أدوات ومفاتيح» cards present; both switches toggled through their doors and back | **PASS** |
| B17 | 390/390 with every card open; supervisor read-only; agent denied | all 13 `<details>` opened → 1280/1280 and 390/390 (owner), 1280/1280 (supervisor); supervisor `GET` 200 / `PUT` 403 (`confirmation.rules_edit`); agent: screen «لا تملك صلاحية», `GET`/`PUT` 403 | **PASS** |

### D. «شغلي» — `/confirmation/mine` (flow ON, iPhone UA, nothing dismissed)

| # | Item | Measured | Result |
|---|---|---|---|
| D1 | Header: status now, work hours | «على الدوام من 21:23» + «دوامك: 00:00 – 23:59» live; the two forced-hour lines only with forced hours (not in the fixture): code/tests | **PASS** |
| D2 | Bottom pull bar, «الزبون على الخط», three caps | «اسحبي الطلب التالي» · «الزبون على الخط» · بإيدك x / 500 · بلا محاولة 0 / 40 · سحبات آخر ساعة | **PASS** |
| D3 | «اسحبي التالي: <bucket> (إجباري)» | by code/tests (no forced bucket in the fixture) | **PASS** |
| D4 | After a pull the bar says finish the call first | live: «اسحب طلب جديد — خلّصي اللي فوق أول» | **PASS** |
| D5 | ONE active order + «كمان بإيدي» | 1 active order (ORD-…), «+ 8 محجوز لك» on the header | **PASS** |
| D6 | First view contents | status · order number · customer · price · risk · contact row · outcome groups · «تفاصيل وتعديل» | **PASS** |
| D7 | Contact row | = defect 7 | **PASS** |
| D8 | Contact row + first outcomes reachable right after a pull | = rows 4a/4b: «اتصال» hit at scroll 0, real tap posts; **PASS on iPhone first visit** | **PASS** |
| D9 | «ردّ» group: تأكيد الطلب + تأجيل · متابعة · العميل رفض | all present | **PASS** |
| D10 | «ما ردّ» locked until proof, says why | live: «استنّى 30 ث من ضغطة «اتصال» — بعدها بتقدر تسجّل «لا يرد»» | **PASS** |
| D11 | «غير هيك»: رقم خاطئ · إشكال · العميل أجاب | live (390): «رقم خاطئ · إدخال إشكال · العميل أجاب» | **PASS** |
| D12 | Call tracker: اتصال n · بلّش HH:MM · elapsed | live: «اتصال 1 · بلّش 21:59 · مرّ 0:06» + «ما ردّ 0/3» + «متبقٍ 3 محاولات قبل الإغلاق التلقائي» (helper ring/talk: see 9b) | **PASS** |
| D13 | Every press = one POST /contact-attempts | pull, press, no-answer = 3 requests (4b) | **PASS** |
| D14 | «شو صار؟» sheet, same flow | opens on «اتصال»; helper unlock inside it = 9b | **PASS** |
| D15 | «تفاصيل وتعديل», «قوايمي», «أكّدتها اليوم», «أرقامي اليوم» | all present | **PASS** |
| D16 | Tools row | seed agent shows «مساعد التأكيد» (its own keys); owner/supervisor key sets not re-checked | **PASS** |
| D17 | «الزبون على الخط» kept | present | **PASS** |
| D18 | Winback order card | by code/tests (no winback order in the fixture) | **PASS** |
| D19 | MANUAL A: notice replaces the pull box | live: notice, 0 pull buttons | **PASS** |
| D20 | MANUAL B: queue list | = defect 5 | **PASS** |
| D21 | No horizontal scroll | 390/390 and 1280/1280 for agent, supervisor, owner | **PASS** |
| D22 | Agent never sees rules / others / mode switch | `/confirmation/rules` and `/issues` → «لا تملك صلاحية»; `/distribution`, `/queue` → redirect to «شغلي»; `/follow-up` → `/mine?tab=postponed`; rules `GET`/`PUT`, mode `PUT`, agent-flow `PUT` = 403 | **PASS** |
| D23 | Supervisor with `confirmation.pull` opens «شغلي» + «التوزيع» | supervisor opens `/confirmation/mine` (390/390, 1280/1280) and `/distribution` | **PASS** |

### 390 / 1280 scrollWidth on every screen, each role that can open it (all 54 combinations measured on the clean run)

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
| `/dashboard` | 390/390 · 1280/1280 | 390/390 · 1280/1280 | 403 screen (390/390 · 1280/1280) |

(Round 3 listed `/dashboard` as open for the agent; here the agent gets the permission-denied screen for it — the seed agent's role, not a change in this round's PRs, and not a confirmation screen.)

### Must-keep inventory (spec 2.9)

Re-seen live: «صحة الطابور» + «الطلبات الجديدة» (`/queue`), follow-up / winback-list / issues open for owner and supervisor, rules cards («افحص موظفة», «مين مربوطة بالقواعد», the experimental switches), «شغلي» («الزبون على الخط», «مساعد الاتصال» pairing, «شو صار؟», «تفاصيل وتعديل»), «رجّعه للطابور», `/orders` panel with the long SMS label. Judged by code/tests as in earlier rounds: issues actions, ownership bar, duplicate-alert dialog, winback card. No removal found; hygiene `nothing-unused-ships` / `ui-inventory` are green (gate H). Not counted as rows.

### Quality gates §6, hygiene, payload

| Gate | Item | Evidence | Result |
|---|---|---|---|
| 1 | Flow OFF ⇒ 7-day replay identical | `replay/the-seven-day-pull-replay.test.ts` inside the full run (1574 files green) | **PASS** |
| 2 | Validator refuses every 2.6 conflict | `conflicts.test.ts` green; live «ما في تعارض» state | **PASS** |
| 3 | No simulated minute leaves all on-duty agents forced | `conflicts.test.ts` green | **PASS** |
| 4 | Agent token → 403 on rules, permissions, mode, others' | live: rules `GET`/`PUT` 403, mode `PUT` 403, agent-flow `PUT` 403 (agent); mode `PUT` 403 (supervisor); `pull-authority.test.ts` green | **PASS** |
| 5 | «لا يرد» not recordable without press + proof seconds, on the SERVER | live 409 `CALL_TOO_SOON` at 14 s (unpaired, paired-no-reading, reading-before-press, other agent's device, revoked device) / 200 after the wait or with this press's reading | **PASS** |
| 6 | Winback price ≠ server offer price rejected | test file green (in the full run) | **PASS** |
| 7 | Mode switch, overrides, rule changes → audit | live audit rows from this run: `CONFIRMATION_MODE_SWITCHED` ×13, `CONFIRMATION_AGENT_FLOW_SWITCHED` ×1, `CALL_PROOF_SWITCHED` ×21, `QUEUE_PRIORITY_SWITCHED` ×6, `CONTACT_ATTEMPT_RECORDED` ×39, `CALL_PROOF_REFUSED` ×16 | **PASS** |
| 8 | One agent on duty: New first, then forced bucket | `pull-decision.test.ts`, `conflicts.test.ts` green | **PASS** |
| 9 | Every screen matches the reference structure, per role, desktop + 400/390 | structure rows A/B/D all PASS; defects 3, 4, 9b closed | **PASS** |
| 10 | 390 px: no h-scroll; pull→call→outcome without scrolling; 3 taps; supervisor sees first row | no h-scroll ✔; 3 taps ✔; «اتصال» hit and tap posts on iPhone nothing dismissed ✔; supervisor first row 691 (739 with the health card, see §5.3) ✔ | **PASS** |
| 11 | Tracker: count, start, elapsed; every press in the contact log | live: «اتصال 1 · بلّش 21:59 · مرّ 0:06»; 39 `CONTACT_ATTEMPT_RECORDED` | **PASS** |
| 12a | Paired phone: tracker/sheet shows helper reading | live: «سجل التلفون» line in the sheet, `data-helper-reading` (9b) | **PASS** |
| 12b | …and no-answer unlocks from that reading — card **and open sheet** | sheet: first enabled at t+2.9 s, server 200 (9b) | **PASS** |
| 12c | Unpaired: timer path; no second proof route/table | live (9, 9c); one route `/api/call-helper/reading`, one table `call_helper_readings` | **PASS** |
| H | Hygiene tests | `npx vitest run src/lib src/components` (run with no DB/secret env) → **1574 files, 28,796 tests passed, 4 skipped, 0 failed** (594 s). Includes `quality-gates`, `ui-debt`, `nothing-unused-ships`, first-load ceilings, and the new PZ-A/PZ-B tests | **PASS** |
| B | Payload budget (CSS_BUDGET_KB 91.99) | production build (`NEXT_DIST_DIR=.next-prod next build`): CSS under `static` = 83,294 + 8,731 = **92,025 bytes = 89.868 KB**, room **2.12 KB** under 91.99 (`quality-gates.test.ts` 11/11 with `REQUIRE_BUILD=1`); identical to round 3 | **PASS** |

## 3. What I could not check live

The Android app itself and Chrome's install prompt (`beforeinstallprompt` — the Android install bar); a forced bucket and the header's forced-hour lines; winback card, issues actions, duplicate-alert dialog, ownership bar; board drag / «حوّل لـ» execution; a supervisor holding `mode_switch`. Fixture-only edits (cloned orders, second agent, switches, work hours, a seat edit that was never saved) — all in a throw-away DB.

## 4. FAIL list — fix briefs

**None.** No row failed, so there is no fix brief. (Observations that were weighed and judged not to be FAILs are in §5.)

## 5. Observations (not FAIL; outside the Definition of Done — for `BACKLOG_P2.md` «من المراجعات» if the owner wants them)

1. **Sheet/card unlock is looser than the server.** The card and the sheet unlock when `GET /api/call-helper/reading` returns a reading of this order for this agent with `startedAt ≥ press − 30 s` (`useHelperReading.ts`). The server (`helperHeardTheCall`, `call-proof-guard.ts:85-100`) wants a reading received (server clock) **at or after the press** from a **live** device of hers. So a reading received just before the press (a re-dial within 30 s) or from a device revoked after it can open «ما رد» in the UI while the server answers 409 `CALL_TOO_SOON` (seen: reading before press + revoke → sheet OPEN, server 409). Safe — the server is the guard and the outbox retries — but the agent sees an enabled button that is refused. A fix would feed the hook the same predicate (receipt time, live device) or accept it as is.
2. **The server counts receipt time, not `startedAt`.** A reading whose `startedAt` is 2 minutes older than the press, but which reaches the server after the press, unlocks «ما رد» on the server (200) — by design (the comment at `call-proof-guard.ts:85` says «received (server clock) at or after her press») and the UI correctly ignores it. A phone that queues a late reading offline is the case it serves.
3. **Row 3b is a tolerance call.** With «أولوية الطابور» ON the supervisor's first order row has its box at 726 and its text at 739 on a 390×844 phone — 9 px past the «~730» mark, the same figure as round 3 without any bar. #553's «phone spacing for the health card» did not move it. If the owner wants the strict number, fold the «صحة الطابور» card into the mode/strip area (one line) — outside this report's scope.

107 PASS / 0 FAIL
