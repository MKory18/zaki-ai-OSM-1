# PARITY REPORT — مركز التأكيد (final gate)

Reviewer: built nothing in this project, wrote no product code. Base: `main` @ `ae3f40b` (merged #505…#535).
Sources: `docs/confirmation-center/preview.html` (reference), `SPEC_finish_to_the_end.md` PART A + PART B (§2.3–2.13, §6), `AGENTS.md`, `docs/agents/BOARD.md`.

## How it was checked (honest)

- **The real app, run locally** — `next dev` on a throw-away local Postgres 16, `prisma migrate deploy` (all migrations), the repo's own demo seed (fake company, fake products, fake customers; no production data, no real database, no real secret). Roles: owner = `SUPER_ADMIN`, supervisor = `CONFIRMATION_SUPERVISOR`, agent = `CONFIRMATION_AGENT`, all three really signed in; Chromium/Playwright at **1280 px** and **390 px** (touch + mobile emulation), deviceScaleFactor 1.
- The new agent flow was switched **ON** for the fixture store from the owner's own rules-center card («شغّل الشاشة الجديدة»), the way the owner will; with it OFF the agent got today's old screen (that is gate «flow OFF = today» — observed).
- **Fixture limits:** one store, **one** agent (not on shift hours' check-in), two orders, no second agent. So: board columns per agent, the strip's "next card peeking", a forced bucket label on the pull bar, the winback order card and a paired phone could **not** be seen live. Those items say `PASS (code/tests)` and are not claimed as seen.
- Reference screenshots taken from `preview.html` for all 3 roles × (desktop, 390). The dashed «أدوات المعاينة» bar and «تخطّي العدّاد» were ignored as the spec says.
- Tests run: `vitest run src/lib/confirmation-center src/components/screens/confirmation src/components/confirmation src/lib/shughli src/lib/winback` → **73 files, 1589 tests, all pass**.
- Look: the built screens wear the OMS dark theme, the reference is light; that is the OMS visual language (spec §4), not judged as a difference.
- 390 px was measured; **400 px was not measured separately** (the layout is width-fluid, every 390 result is the same code path).
- Screenshots (reference beside built): `docs/agents/parity/*.jpg` (14 JPEG, ~0.5 MB). Fixture names in them are the public seed's fake names.

## Summary

| Group | Checklist rows | PASS rows | rows hit by a FAIL (defect IDs) |
|---|---|---|---|
| A. «التوزيع» | 22 | 17 | 5 (1, 2, 3, 5, 6) |
| B. Rules center | 17 | 16 | 1 (8) |
| D. «شغلي» | 23 | 20 | 3 (4, 5, 7) |
| Must-keep inventory (2.9) | 22 items | 22 | 0 |
| Quality gates §6 + PART A | 17 lines | 14 | 3 (gate 9, gate 10, gate 12b → defects 1–6, 9) |
| **Total** | **101** | **89** | **12 rows = 9 distinct defects** |

**9 distinct defects** (table at the end). Gate 9 and gate 10 fail only through defects already listed; nothing is counted twice in the final line.

---

## A. «التوزيع» — `/confirmation/distribution` (`ConfirmationDistributionScreen.tsx` + `confirmation/distribution/**`)

Roles: owner ✔ opens, supervisor ✔ opens (with `confirmation.supervise` + `team.monitor`/`reassign`), agent → redirected to «شغلي» (PASS, same as spec 2.4).

| # | Item | Desktop | 390 px |
|---|---|---|---|
| A1 | Indicator «شغّال هلّق: …» + since, on the screen head and the mode bar | PASS | PASS |
| A2 | Mode bar: 3 equal buttons يدوي · بالقواعد · ذكي, one-line mechanism | PASS | PASS (3 × 114 px, full width — measured after the F1 probe fix) |
| A3 | Mode switch = confirm step («أكّد التبديل»), key check, audit row | PASS | PASS |
| A4 | Supervisor without `mode_switch`: switch refused with the reason shown («بدو صلاحية «تبديل وضع التوزيع»») | PASS | PASS |
| A5 | Agents strip: status now · in hand x of limit · confirmed · rate · next pull · phone paired | **FAIL 2** | **FAIL 2** |
| A6 | Strip is one card + next peeking, scroll-snap | — | PASS (code: `scrollSnapType: 'x mandatory'`, `AgentsStrip.tsx:153`; one agent in fixture) |
| A7 | Click a card filters the list by that agent | PASS (code/tests) | PASS (code/tests) |
| A8 | Orders list: search + ONE «فلاتر» button (product · source · governorate · courier · date · saved view «احفظ هذا العرض» · smart filters with live counts) | PASS | PASS |
| A9 | Status chips with live counts (الكل · جديد · لا رد · مؤجل · استرجاع · إشكال · مؤكد · ملغي نهائي) in ONE scrollable row | PASS | PASS (`overflow-x-auto snap-x`, one 48 px row) |
| A10 | No horizontal scroll | PASS (1280/1280) | **FAIL 1** (584/390, owner and supervisor) |
| A11 | First order row inside the first screen | PASS (y = 806 of 900) | **FAIL 3** (y = 1004 of 844 owner, 1146 supervisor) |
| A12 | Two-line rows (status · no · product · owner avatar / next step) | PASS | PASS |
| A13 | Expand row → «الجاي» · «ليش هون» · «سير الطلب» (journey) · «سجّل النتيجة» / transfer / return actions | PASS | PASS |
| A14 | List / board toggle | PASS | PASS |
| A15 | Board: column per on-duty agent + queue; drag (desktop) / tap → «حوّل لـ» chips (touch); manual move in RULES/AI is logged as an override | PASS (code/tests; one agent) | PASS (code/tests) |
| A16 | MANUAL «المشرف بيوزّع»: checkboxes, «حدّد الكل», «أعطي المحدّد لـ», «وزّع الطابور بالتساوي» | PASS | PASS |
| A17 | MANUAL «البنات بيختاروا»: agent sees the queue list with «اسحبيه» | **FAIL 5** (agent side) | **FAIL 5** |
| A18 | AI: suggestion card, «اسأل الذكاء», collapsible «شو بيقرا الذكاء وشو ما بيقدر يكسر», decision log (0); ships OFF (store stays on RULES until the owner switches; switching into AI needs full access) | PASS | PASS |
| A19 | «صحة الطابور» card between strip and list (reference) | **FAIL 6** | **FAIL 6** |
| A20 | Smart filters «بدها تدخّل · إجباري هالساعة · آخر محاولة · بإيد البنات · بالطابور · تعديل يدوي» with counts | PASS | PASS |
| A21 | One «clear filters» control | PASS (code) | PASS (code) |
| A22 | Dashed preview tools / «الآن» wheel absent from the product | PASS | PASS |

Files: `src/components/screens/ConfirmationDistributionScreen.tsx`, `src/components/confirmation/distribution/{mode,strip,list,journey,board,manual}/**`.
Shots: `ref-owner-dist-desktop.jpg` / `built-owner-dist-desktop.jpg`, `ref-owner-dist-390.jpg` / `built-owner-dist-390-overflow584.jpg` / `built-owner-dist-390-with-overflow-probe.jpg`, `ref-owner-dist-mode-manual.jpg` / `built-owner-dist-mode-manual.jpg`.

## B. Rules center — `/confirmation/rules` (`ConfirmationRulesScreen`, `confirmation/rules/**`)

Roles: owner edits; supervisor reads («للقراءة بس — التعديل بدّو صلاحية …», mode card says who may switch); agent → 403 screen «لا تملك صلاحية لهذه الشاشة». No horizontal scroll at 390 with every card open (390/390).

| # | Item | Result |
|---|---|---|
| B1 | Collapsed cards (`<details>`), each with a one-line live summary | PASS |
| B2 | Two groups: agents/roles and special rules · general rules | PASS |
| B3 | Agents column: «عامة»/«خصّصها» tags, «بتاخد استرجاع», no-answer hour, winback hour, add/remove | PASS |
| B3b | Agent card: on duty · work hours (read-only + link) · turn ▲▼ · hand limit | **FAIL 8** |
| B4 | Pull order: numbered list, drag (HTML5 drag, `PullOrderEditor.tsx:50`) + arrows, «الجديد» locked first, locked invariant text «وحدة ع الأقل على «الجديد» بكل لحظة — أي قاعدة بتكسرها ما بتنحفظ» | PASS (after «رتّبه إنت») |
| B5 | No-answer plan builder 2–7 attempts: attempt 1 fixed, day 1–7, when (her hour · after N · fixed hour), who (same · next · two after · any), min gap, auto-close to «ملغاة سابقاً» | PASS (after «ابنيها إنت») |
| B6 | Forced hours: «لا رد» and winback each with start · slot minutes · how many at once · «الجديد» بيقطعها; winback can be off | PASS |
| B7 | Forced hours «today» table (time × agent) | PASS (`data-today-table`; shows «ما حدا سجّل بداية دوامه» when nobody checked in) |
| B8 | Deferred: on the day / 1 / 2 days before, max postponements pointer, fixed «postponing for no-answer is forbidden» | PASS |
| B9 | Winback: ONE editor (`WinbackRulesSection`), drop after N days, per-reason table (with offer discount / normal price / never), per-product per-offer discount % or fixed | PASS |
| B10 | Issues: auto-exit statement + the OFF «(اقتراح)» switch | PASS |
| B11 | Base numbers (hand limit, abandoned timeout, call-proof seconds, attempts); work hours NOT edited here | PASS |
| B12 | Sticky save bar: «ما في تعارض» / conflict list with scope + jump; Save disabled until clean | PASS (bar and states seen live; conflict list rendering by tests: `conflicts.test.ts`, `the-store-settings-are-saved-only-without-conflicts.test.ts` — the fixture has one agent so no live conflict) |
| B13 | Effective-from choice «من بداية الدوام الجاي / هلق», «تراجع عن التعديل», versions with «رجّع» | PASS |
| B14 | Agent-flow card: ON/OFF state text + one-press «إطفاء — رجّع الشاشة القديمة» (confirm dialog on turning ON) | PASS |
| B15 | «مين مربوطة بالقواعد» + «افحص موظفة» (diagnostics) kept | PASS |
| B16 | Old experimental switches kept as separate cards (call proof, queue priority, intake filter, daily winback, leads) | PASS |
| B17 | Rules page 390 px: no horizontal scroll, cards open | PASS |

Files: `src/components/confirmation/rules/{RulesCenter,Section,AgentsColumn,PullOrderEditor,ForcedEditor,SaveBar,AgentFlowCard}.tsx`, `rules/plan/PlanBuilder.tsx`, `winback/WinbackRulesSection.tsx`.
Shots: `ref-owner-rules-desktop.jpg` / `built-owner-rules-desktop-cards-open.jpg` / `built-owner-rules-desktop-customised.jpg`.

## D. «شغلي» — `/confirmation/mine` (new flow ON) (`screens/confirmation/shughli/**`)

| # | Item | Desktop | 390 px |
|---|---|---|---|
| D1 | Header: status now, «ساعة «لا رد»», «ساعة الاسترجاع», «دوامك: 09:00 – 17:00» | PASS | PASS |
| D2 | Bottom pull bar fixed, «الزبون على الخط» beside it, the three caps «بإيدك x / y · بلا محاولة · سحبات آخر ساعة» | PASS | PASS (fixed, 44 px buttons) |
| D3 | Label «اسحبي التالي: <bucket> (إجباري)» + reason line + «x of y» | PASS (code: `PullBar.tsx:79-80,136-145`; no forced bucket in fixture, label was «اسحبي الطلب التالي») | same |
| D4 | After a pull the pull bar tells her to record a call first | PASS | PASS |
| D5 | ONE active order, «كمان بإيدي» rows with «افتحيه» | PASS (code; one order in fixture) | PASS (code) |
| D6 | First view: status + no. + attempt n of N + «X min left» tag, name + city, product + price + risk tag, upsell line (if any) | PASS | PASS |
| D7 | Contact row «اتصال» (large 48 px) + «واتساب» + SMS | PASS | PASS — label differs: **FAIL 7** |
| D8 | Contact row and the first outcome buttons reachable without scrolling right after a pull | PASS | **FAIL 4** |
| D9 | Outcome groups: «ردّ» → «تأكيد الطلب» full width + «تأجيل · متابعة · العميل رفض» (inline sub-choices) | PASS | PASS |
| D10 | «ما ردّ»: «لا يرد · مشغول · مغلق» in one row, locked until the proof passes, says why («استنّى 29 ث من ضغطة «اتصال»…») | PASS | PASS (seen live with the call-proof switch ON: disabled at 3 s, open at 32 s, ««ما ردّ» مفتوح») |
| D11 | «غير هيك» collapsed: رقم خاطئ · إشكال · العميل أجاب | PASS | PASS |
| D12 | Call tracker: «اتصال 1 · بلّش 13:10 · مرّ 0:02» + unlock countdown; helper ring/talk when paired | PASS | PASS (paired path: code/tests only) |
| D13 | Every call press → one `POST /api/orders/:id/contact-attempts` (contact log) | PASS | PASS (observed) |
| D14 | After-call sheet «شو صار؟» (رد · ما رد · مشغول · مسكّر · رقم غلط · اتصل لاحقاً · ما اتصلت) — same flow, not a second one | PASS | PASS |
| D15 | «تفاصيل وتعديل», «قوايمي», «أكّدتها اليوم», «أرقامي اليوم» collapsed cards with a count / the rate | PASS | PASS |
| D16 | Tools row at the bottom (إنشاء طلب · تقرير نهاية اليوم · المساعد الذكي) | PASS | PASS |
| D17 | Inbound tool «الزبون على الخط» kept (also next to the pull bar) | PASS | PASS |
| D18 | Winback order card: offers only, she picks, never types a price | PASS (code/tests: `the-winback-slot-mounts-the-card.test.tsx`, `a-winback-is-confirmed-only-at-a-server-price.test.ts`) | same |
| D19 | MANUAL «المشرف بيوزّع»: pull box replaced by the notice «التوزيع اليوم يدوي: المشرفة بتعطيكي الطلبات» | PASS | PASS |
| D20 | MANUAL «البنات بيختاروا»: pull box replaced by the queue list with «اسحبيه» | **FAIL 5** | **FAIL 5** |
| D21 | No horizontal scroll | PASS | PASS (390/390) |
| D22 | Agent never sees rules, other agents, mode switch (rules → 403 screen; all 14 distribution/rules/mode doors → 403) | PASS | PASS |
| D23 | Supervisor with `confirmation.pull` gets «شغلي» in addition to «التوزيع»; read-only «?agent=» view | PASS | PASS |

Files: `ShughliDesk.tsx`, `PullBar.tsx`, `ActiveOrderCard.tsx`, `OutcomeButtons.tsx`, `CallTracker.tsx`, `outcome-locks.ts`, `CardDetails.tsx`, `WinbackSlot.tsx`, shared `src/components/orders/ContactButtons.tsx`.
Shots: `ref-agent-390.jpg` / `built-agent-390-after-pull.jpg` / `built-agent-390-after-call-proof-wait.jpg` / `built-agent-390-agents-pick-placeholder.jpg`.

## Must-keep inventory (spec 2.9) — each exists and is reachable (file where it lives)

PASS: ownership bar «استلمه أنا / سحبه منه / تحويل لزميل» (`orders/OrderResponsibility.tsx`) · outcome buttons all (`shughli/OutcomeButtons.tsx`: العميل أجاب, لا يرد, مشغول, مغلق, تأجيل, متابعة, تأكيد الطلب, العميل رفض, رقم خاطئ, إشكال) · duplicate alert «رفضه كمكرر / طلب تاني فعلاً — أكّد» (`orders/TwinConfirmedDialog.tsx`) · return-risk tag/panel (`ActiveOrderCard.tsx`, `CustomerCard`) · internal notes, rating link (`orders/OrderNotes.tsx`, `RatingLinkButton.tsx`) · «طلبات سابقة» (`orders/CustomerHistory.tsx`) · `/confirmation/queue` «صحة الطابور» (`screens/QueueHealthBoard.tsx`, tab «الطلبات الجديدة») · `/confirmation/follow-up` (reached, 390/390) · `/confirmation/issues` «صحّح البيانات», «إبطال الطلب (المالك فقط)» · `/confirmation/winback-list` · «وزّع على الموظفات» (`WinbackBulkCard.tsx`) · «افحص موظفة» (`DeskPersonCheck.tsx` in rules) · «أرجِع «لا يرد» للطابور» (`screens/confirmation/DeskHead.tsx`, supervisor view of one agent) · «الزبون على الخط» both tool and create-order sibling (`CustomerOnTheLine.tsx`) · «مساعد الاتصال» pairing card (`CallHelperCard.tsx`) · «شو صار؟» sheet (`CallOutcomeSheet.tsx`) · shift chip «أنهي الدوام» (`attendance/ShiftChip.tsx`) · saved views «احفظ هذا العرض» (`ui/SavedViews.tsx`) · «اشرح لي هذه الشاشة» (`shell/ScreenGuide.tsx`) · AI «مساعد التأكيد» (button on the card) · tabs اتصلي هلّق / بانتظار / أكّدتها / المؤجلة (old desk, flow OFF) · intake-filter and leads cards (rules center «أدوات ومفاتيح»).

## Quality gates (spec §6 + PART A)

| Gate | Result | Evidence |
|---|---|---|
| 1. Flow OFF ⇒ 7-day replay identical | **PASS** | `src/lib/confirmation-center/replay/the-seven-day-pull-replay.test.ts` (golden `…replay.golden.txt`; lines 155–193 incl. «stays that week when the store saved the centre with the new flow off»); ran green. Observed too: with the flag OFF the agent got today's screen. |
| 2. Validator refuses every 2.6 conflict with the right scope label, failing-then-passing | **PASS** | `conflicts.test.ts` (34 tests: no one on duty, all forced `:61,69`, own overlap `:101`, outside hours `:107`, no winback taker `:114`, plan `:132–168`, winback `:185–219`, permissions `:256`); labels built in `conflicts.ts:192-194` («عامة», «خاصة: …», «بين قواعد … نفسها», «بين … و…»). |
| 3. No simulated minute leaves all on-duty agents forced | **PASS** | `conflicts.test.ts:78` (every start × length × group size, minute by minute). |
| 4. Agent token → 403 on rules, permissions, mode, others' orders/numbers | **PASS** | Live: agent session got **403** on all 14 probed doors (rules GET/PUT, mode GET/PUT, agent-flow, agents, orders, move, manual assign, ai-distribution, queue-modes, confirmation-rule, roles); supervisor without keys: mode/rules PUT 403. Other agents' orders/numbers: `src/lib/pull-authority.test.ts`, `confirmation-routes.test.ts` (not probed live — one agent in fixture). |
| 5. «لا يرد» not recordable without a press + proof seconds, on the SERVER | **PASS** | `orders/[id]/contact-attempts/a-no-answer-needs-a-call-thirty-seconds-old.test.ts` (`:118` no press → CALL_NOT_STARTED, `:128` 29 s refused, `:136` 30 s recorded with server seconds, `:173,178` others' press doesn't count). UI seen live. |
| 6. Winback price ≠ server offer price rejected | **PASS** | `orders/[id]/confirmation/a-winback-is-confirmed-only-at-a-server-price.test.ts:119-130` (nothing picked, typed total, a price that is no offer's). |
| 7. Mode switch, manual overrides, rule changes → audit with actor/time | **PASS** | Live: two `CONFIRMATION_MODE_SWITCHED` rows with the owner as `userId` and timestamps; `distribution/move/route.ts:93-105`, `manual/assign/route.ts`, `settings/confirmation-center/route.ts` (`logAudit`, `CONFIRMATION_SEATS_CHANGED` etc.), tests mock-assert them. |
| 8. One agent on duty: New first, then her forced bucket | **PASS** | `pull-decision.test.ts:79`, `conflicts.test.ts:74`. |
| 9. Every screen matches the reference structure for each role (desktop, 400 px) | **FAIL** | See FAILs 2, 5, 6, 8 (structure) — 400 px measured as 390. |
| 10. 390 px: no horizontal scroll anywhere; pull→call→outcome without scrolling; pull→call→no-answer = 3 taps; supervisor sees first row in first screen | **FAIL** | No-scroll: all confirmation screens 390/390 **except `/confirmation/distribution` 584/390** (FAIL 1). Without scrolling: FAIL 4. First row: FAIL 3. 3 taps: PASS (pull → اتصال → «ما رد» in the «شو صار؟» sheet; with the proof ON the sheet's «ما رد» is the one tap after the call). |
| 11. Tracker shows call count, start time, elapsed, unlock countdown; every press in the contact log | **PASS** | Live: «اتصال 1 · بلّش 13:10 · مرّ 0:02», «استنّى 29 ث …», ««ما ردّ» مفتوح»; each press → `POST …/contact-attempts`. |
| 12a. Paired phone: tracker shows helper's ring/talk seconds | **PASS (code/tests)** | `CallTracker.tsx:100-107`, `useHelperReading`, `call-helper/reading/a-reading-is-evidence-only.test.ts`; no paired phone available in the fixture. |
| 12b. …and no-answer unlocks from that reading | **FAIL** (likely owner-decided, see FAIL 9) | `outcome-locks.ts` / `contact-attempts/route.ts` never read the helper reading; unlock is press + proof seconds on both paths. |
| 12c. Unpaired phone: timer path as today; no second proof route/table/service | **PASS** | Seen live; one route `/api/call-helper/reading`, one table `CallHelperReading`; tracker comment «there is no second proof here». |
| PART A: flow OFF identical to today | **PASS** | Gate 1 + observed old screen. |
| PART A: health 200 | n/a — the deployer's, not judged. |

## FAIL list (each is fixed in its own PR)

| # | Where | What differs | File(s) | Suggested fix |
|---|---|---|---|---|
| 1 | «التوزيع» 390 px, owner + supervisor | Page is 584 px wide at 390 (horizontal scroll, whole layout shrinks on a phone). Cause: the product `Button` in the order row keeps its content wrapper at content width, so the `truncate` never truncates. Verified: `button span{min-width:0;max-width:100%}` brings it to 390/390. | `src/components/confirmation/distribution/list/DistributionOrdersList.tsx:183-190` (and the `Button` content wrapper) | Make the row's tap target a plain `<button class="min-w-0 flex-1">` (or give `Button`'s inner span `min-w-0 max-w-full`). |
| 2 | Agents strip card, desktop + 390, owner + supervisor | Card children (name, status, `بإيدها/أكّدت/نسبة التأكيد` stats, next pull) render in a row inside the `Button`, so the stats stack as one-word columns and overlap each other — unreadable (see screenshots). Reference: a stacked card. | `src/components/confirmation/distribution/strip/AgentsStrip.tsx:~85-125` | Make the card a `<div role=button>`/plain `<button class="flex flex-col items-stretch text-start">` instead of the row-flex `Button`. Same root cause as 1. |
| 3 | «التوزيع» 390 px | First order row starts at y = 1004 (owner) / 1146 (supervisor) in an 844 px screen; spec 2.11 and gate 10 say it must start within the first screen. Mode card (title + since + sentence), the strip card and the list/board toggle sit above it. | `src/components/screens/ConfirmationDistributionScreen.tsx`, `distribution/mode/ModeBar.tsx`, `strip/AgentsStrip.tsx` | On phone: drop the repeated «شغّال هلّق» block under the page badge, make strip cards ≤ 110 px, put the list/board toggle on the list header line. |
| 4 | «شغلي» 390×844, right after a pull | The blocked-pull notice makes the fixed bar 157 px tall (y 630–787); «اتصال» (y 663–711) sits **behind** the bar at scroll 0 (an `elementFromPoint` on its centre hits the bar; a Playwright click is intercepted) and «لا يرد» is at y = 931. She must scroll to call. Gate 10 says no scrolling. | `shughli/PullBar.tsx` (notice + caps lines), `shughli/ShughliDesk.tsx` (header card above the active order) | While a call is owed show ONE short line in the bar (or hide the pull button), keep the caps in one line, and compact the header card so the contact row is above the bar. |
| 5 | MANUAL «البنات بيختاروا» | The agent's screen shows the placeholder «قايمة الاختيار لسا مش بهالشاشة، فاسحبي بالزر» and still offers the pull button; `AgentPick.tsx` is built but mounted nowhere. Spec 2.5-D: pull box replaced by the queue list with «اسحبيه». | `src/components/screens/confirmation/shughli/PullBar.tsx:21-25`, `distribution/manual/AgentPick.tsx` | Mount `AgentPick` in the pull-bar slot for `AGENTS_PICK` and hide «اسحبي». |
| 6 | «التوزيع» desktop + 390 | The reference has a «صحة الطابور» card (with the alert chip) between the strip and the list; the built screen has none (the page is reachable only through the tab «الطلبات الجديدة»). | `ConfirmationDistributionScreen.tsx` | Add the one-line card linking to `/confirmation/queue`. |
| 7 | «شغلي» contact row | Third contact button reads «الرسائل النصية من الموبايل»; reference (and spec 2.11) say «رسالة». (2.9 keeps the long label for the order panel.) | `src/components/orders/ContactButtons.tsx:410` (used by `shughli/ActiveOrderCard.tsx`) | Pass a short label prop from «شغلي» only. |
| 8 | Rules center, agents card | A role card shows only no-answer hour · takes winback · winback hour; spec 2.5-B/reference also list «ع الدوام», work hours (read-only + button to her page), turn ▲▼ and hand limit with «عامة/خاصة إلها». (Hand limit exists only as a template / in base numbers.) | `confirmation/rules/AgentsColumn.tsx` | Add the missing four rows to the role card, each tagged عامة/خاصة with «خصّصها». |
| 9 | Call helper, paired phone | «ما ردّ» still unlocks on press + proof seconds; the helper's reading is shown but does not unlock it (spec 2.12-3 / gate 12). Spec 2.12(a) says the proof stays as today until the owner decides — so this is probably the owner's call; flagged because gate 12 reads literally. | `shughli/outcome-locks.ts`, `app/api/orders/[id]/contact-attempts/route.ts` | Owner decision: either confirm «unchanged» in the spec, or unlock from `answered=false` reading with the timer as fallback. |

## Outside this gate (not judged, noted for BACKLOG)

- Dev log showed one `Failed to write audit log … audit_logs_companyId_fkey` on the first sign-in of the fixture `SUPER_ADMIN` (no company on the user). Fixture artefact most likely; not investigated.

**9 FAIL**
