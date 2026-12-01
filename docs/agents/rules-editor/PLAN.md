# محرر القواعد — Phase 0: خريطة وخطة (وثيقة فقط، بلا كود)

> مبني على قراءة الكود على `main` @ `0ddda2b4` (بعد #555). كل رقم سطر = وقت القراءة. لا شي هون بينفّذ؛ الوقوف عند «نفّذ».
> المراحل 1–6 ما بتبدأ قبل «نفّذ» من أحمد، وكل مرحلة PR لحالها بعد دمج السابقة وCI أخضر.

## 0. قرارات أخدتها (من قراءة الكود — وكلها بتحافظ على التوافق مع اليوم)

| # | القرار | ليش |
|---|---|---|
| D1 | الأيقونات: **Remix Icon** (`@remixicon/react`)، مو Tabler | Tabler مو منصّب ولا مستعمل بالـOMS (grep + `node_modules/@tabler` غايب). الـOMS كله Remix (~287 ملف). ممنوع UI kit جديد. |
| D2 | السحب والإفلات: **`@dnd-kit`** (core + sortable + modifiers، منصّب ومستعمل بـ`MenuOrderCard`) مع `KeyboardSensor`؛ اختصار Alt+↑/↓ بدون أزرار مرسومة | مطلب المالك «ما يحطلي أسهم». اليوم `PullOrderEditor` بيستعمل HTML5 native + أزرار طلّع/نزّل، و`AgentsColumn` و`PlanBuilder` أزرار فقط → كلها بتتبدّل بنفس المرحلة 3 (مع الحفاظ على «الجديد أول» ومنع الحفظ عند التعارض). |
| D3 | مكان المحرك: `src/lib/confirmation-center/rules-engine/` — **مو** `src/lib/rules-engine/` | اختبار `settings-model.test.ts` «who acts on these settings» بيمنع أي ملف برّا مجلدات المركز يستورد `settings-model/store-settings/conflicts/desk-context/pull-decision/center-pull`. المجلد الجديد جوّا المركز بيمرّ بلا تعديل الاختبار. |
| D4 | تخزين المحرك: مفتاح **top-level جديد** `Company.settings.rulesEngine` (مستند versioned خاص، نفس `versioned-settings.ts`)، **مو** حقل جديد داخل `CenterSettings` | `validateCenterSettings` صارم: أي مفتاح غريب بيخلّي المتجر كله `unreadable` (وبعد rollback لبناء أقدم كل متجر حفظ المفتاح بيصير unreadable ← 409 `CENTER_UNREADABLE` و`agentFlowOn` بيرجع false). هيك بنسخ `confirmationCenter` المنفصل عن `confirmationRule`. بلا migration (`Company.settings` عمود نص JSON). |
| D5 | مفتاح «محرّك القواعد الجديد»: داخل مستند `rulesEngine` نفسه (`enabled`، الافتراضي OFF، يقرأه `rulesEngineOn(companyId, storeId)` بنفس نمط `agentFlowOn`: بلا cache، يفشل مسكّر) | OFF = مسار اليوم بايت بـبايت. |
| D6 | «مكتبة القواعد» وتعيين الموظفات: داخل مستند `rulesEngine` (قواعد مسمّاة بلا أشخاص + تعيينات منفصلة)، **مو** جدول `ConfirmationRule` | الجدول الحالي فيه 4 أنواع ثابتة (`EMPLOYEE_NUMBERS/ORDER_NUMBERS/PRIORITY/ROUTING`) بتحقق صارم و«نوع جديد = طلب تطوير»؛ ما منكسر هالعقد. المحرك الجديد بيقرأ القواعد الخاصة الحالية كطبقات جاهزة (قراءة فقط) ويتركها تشتغل بمحركها لحد القطع (مرحلة 6). |
| D7 | «الاسترجاع الجديد/القديم» بدون تعديل إنشاء الطلب: التمييز بيتحسب وقت السحب من تاريخ إلغاء الطلب الأصلي (`replaces` ← آخر loss log) مقابل `afterDays + AUTO_DROP_GRACE_DAYS(2)`: أحدث = جديد، أقدم = قديم | الإضافة بـ`winbackTerms` أو أي حقل على الطلب = تعديل `offerOne` = «order creation changed» (blocker ثابت، مراجعة المالك فقط). |
| D8 | الوضع (يدوي/بالقواعد/ذكي) **يضل بصفحة «التوزيع»** (ModeBar)؛ المحرر بيعرضه شارة قراءة + رابط، مثل صفحة اليوم | صفحة القواعد اليوم ما فيها مفتاح وضع أصلاً (`ModeIndicatorGate` شارة فقط)، ووضعه بالمحرر بيكسر D4 «ما فيه تعديل ثاني». التعديل بالمحرر ما بيلمس `mode/manualSubMode/numbers` (مثل `onFillToday`). |
| D9 | ~~فلتر «قيمة الطلب» مو بالنسخة الأولى~~ **تعدّل 30/11 (قرار المالك «تم ضيفو»): `order.value` قراءة فقط بعملة الطلب + قطعة `VALUE_RANGE_FIRST` موجودين من RE1a، للمحرك الجديد فقط** | قرار المالك 20/11 مكتوب بـ`confirmation-rules.ts`: المبلغ مو شرط قاعدة. السؤال Q2 تحت. باقي الحقول (مصدر/منتج/سبب إلغاء/محافظة/عمر/محاولات/موعد) جاهزة. |
| D10 | قائمة المصادر: من `GET /api/orders/sources` (`groupBy source`) — `Order.source` نص حر؛ مصدر غير مرتّب بيروح آخر القايمة | صحيح بالكود، ما في enum. فلتر `channelKind` (enum `CHANNEL_KINDS`) متاح كحقل منفصل. |

## 1. خريطة البيانات والأبواب اليوم

**التخزين.** `Company.settings` = عمود `String?` فيه JSON (`schema.prisma:19`).
- `confirmationCenter = { v:1, stores:{[storeId]: VersionedDocument<CenterSettings>} }` (`store-settings.ts:24`). الغلاف `versioned-settings.ts` (`current`, `effectiveAt`, `previous[≤10]`, بدون slot منفصل للـpending).
- `CenterSettings` (`settings-model.ts:122-136`): `mode, manualSubMode, pullOrder, noAnswerPlan, forced.{noAnswer,winback}, winback, numbers` + اختياري `agentFlow, deferred, issues`.
- قواعد خاصة وأدوار المقاعد: جدول `ConfirmationRule` (`schema.prisma:4107`؛ `AGENT_TURN` للمقاعد). أدوار المتجر: `ConfirmationJobRole/Member/Shift` (`:4148/4168/4185`).
- أرقام القاعدة للشركة: `Company.settings.confirmationRule` (نفس الغلاف).

**كل باب بيكتب** (كلها `requireContext` + `requireRulesView/Edit/ModeSwitch` من `rules-doors.ts`):

| باب | صلاحية | يكتب | audit |
|---|---|---|---|
| `PUT /api/settings/confirmation-center` | edit (+mode إذا تغيّر الوضع، +full access لـAI) | مستند المتجر (+المقاعد بنفس الtransaction) | `CONFIRMATION_CENTER_CHANGED` / `…SEATS_CHANGED` |
| `POST …/confirmation-center {revert}` | edit (+mode) | نسخة جديدة من `previous[v]` (أو إلغاء المعلّق) | `CONFIRMATION_CENTER_REVERTED` |
| `POST …/confirmation-center {check}` | edit | لا شي (يرجّع التعارضات + جدول اليوم) | — |
| `PUT …/agent-flow` | mode | `agentFlow` بـ`current` وكل `previous` | `CONFIRMATION_AGENT_FLOW_SWITCHED` |
| `PUT /api/confirmation/distribution/mode` | mode (+full access لـAI) | `mode/manualSubMode` فقط | `CONFIRMATION_MODE_SWITCHED` |
| `PUT …/confirmation-center/seats` | edit | مقاعد `AGENT_TURN` | `CONFIRMATION_SEATS_CHANGED` |
| `POST /api/confirmation/rules`, `PATCH …/rules/[id]` (stop/rename/dates/roles) | edit (+users.view) | `ConfirmationRule` (لا حذف، `isActive:false`) | `CONFIRMATION_OWN_RULE_*` |
| `POST/PATCH /api/confirmation/job-roles[/id]` | edit + users.view | أدوار/أعضاء/مناوبات | `CONFIRMATION_JOB_ROLE_*` |
| `PUT /api/settings/confirmation-rule` (+revert) | edit | أرقام الشركة | `CONFIRMATION_RULE_CHANGED/REVERTED` |
| `PUT /api/settings/{call-proof,queue-priority,queue-modes,intake-filter,winback-v2,leads-v2}` | edit | مفاتيح قديمة | `…_SWITCHED` |
| `PUT /api/confirmation/winback/{rule,prices}` | `offers.rules` | قاعدة/أسعار استرجاع قديمة | `WINBACK_RULE_UPDATED`, `WINBACK_PRICE_UPDATED` |

**نسخ/معلّق/رجّع.** المعلّق = `effectiveAt` بالمستقبل بنفس المستند (`versionAt` بيرجّع `previous[0]` لحد الموعد). «بداية الدوام الجاي» من نافذة **الدولة** (ما بتقرأ دوام الموظفة). `revert` بيفحص التعارضات مجدداً وبيحفظ نسخة جديدة.

**التعارضات اليوم** (`conflicts.ts`، دالة pure بلا DB ولا ساعة): 19 كود (`NO_AGENT_ON_DUTY`, `SLOT_OUTSIDE_WORK_HOURS`, `ALL_AGENTS_FORCED`, `ROUTING_LEAVES_NEW_UNCOVERED`, `PLAN_*` ×6, `WINBACK_*` ×7, + صلاحيات ×2). تعارض قاعدة-خاصة/قاعدة-خاصة = `overlapRefusal` مستقل (`RULE_OVERLAP`). **ثغرات مهمة للمحرك:** `readDeskBase` ما بيستعمل أيام الراحة (`restDays/weekendDays`) ولا الحضور؛ باب `mode` ما بيمرّر نوافذ التوجيه؛ `revert` ما بيفحص تعارض الصلاحيات.

**الأسبقية («الأخص بتغلب»).** للقواعد الخاصة فقط (`confirmation-rules.ts`): `ruleLevel` (3 اسم/دور · 2 منتج/مصدر · 1 متجر · 0 الكل) ← عدد الشروط ← `effectiveFrom` الأحدث ← `createdAt` ← id. كل رقم بيُحلّ لحاله (`ruleFor`).

**السحب.** المحرك الفعلي بـ`src/lib/confirmation-queue.ts` (2263 سطر) مو بـ`confirmation-center/`.
`POST /api/confirmation/pull` (`route.ts:37`) → `centerPickFor` (`center-pull.ts:68`) → `pullNextOrder` (`confirmation-queue.ts:2127`) → `pickNextCandidate` (:2001): إذا `opts.center` موجود **بيستبدل** كل شي تحته (null = ما في طلب، ولا شي بينزل لتحت). `PullStep = HELD_FOR_HER | PRIORITY | NEW | PROMISE | POSTPONED_DUE | RETRY_DUE | OLDEST`.
- `centerPickFor` بيرجع null (= سحب اليوم) لما: MANUAL · ما في إعدادات محفوظة · `agentFlowOn` false · أي خطأ.
- **نقطة الربط الوحيدة للمحرك:** داخل `centerPickFor` بين `decidePull` و`pickByDecision` (~`center-pull.ts:82-87`)، قبل الtransaction (ما في شبكة/AI جوّا الـ`CenterPick`؛ فيه `tx` فقط ومهلة 10 ث).
- ترتيب كل سلة اليوم: NEW `createdAt asc` · DEFERRED_DUE (وعد ثم `postponedUntil asc`) · NO_ANSWER_DUE (أقدم مستحق / نافذة الخطة 60) · **WINBACK = stub `async () => null` (`center-pull.ts:120`)**.
- حد اليد/العشرين دقيقة/الوتيرة: `CLAIM_CAPS`, `returnsLimits`→`limitsOf`, `releaseIdleReturns`, `pullPaceRefusal` (كلها جوّا `pullNextOrder` وبتضل مصدر الحقيقة؛ المحرك ما بيلمسها، حصصه تُطبّق قبلها).
- مستخدم ثاني لـ`opts.center`: اليدوي (`manual-door.ts:262`، `step:'OLDEST'`) — عقد `CenterPick` ما بيتغيّر. `ai-limits.ts:132` و`ai-state.ts:176` بيعكسوا `decidePull`/شروط الطلبات: أي سلة/فلتر جديد لازم ينعكس عليهم أو القاضي الذكي بيختلف عن السحب.

**الاسترجاع.**
- ⚠️ **اكتشاف:** `winback-flow-gate.ts:16` = stub `winbackFlowOn() → false` لكل متجر (واختبار `the-win-back-flow-gate-is-off-until-wired` بيثبّته). النتيجة: `winbackPolicy()` دايماً null ← **قواعد الاسترجاع الجديدة للمتجر (النزول التلقائي، التسعير من العروض، «لا يرد = إغلاق نهائي»، كرت الاسترجاع) ما بتشتغل بالإنتاج اليوم**. المرحلة 2 لازم تسلكها (`export { agentFlowOn as winbackFlowOn }`) — بند مراجعة مالك (بيفعّل `offerOne`/auto-drop لأي متجر flow-ON).
- المسار: `autoDropForStore` (`winback-auto-drop.ts:70`, ثوابت `AUTO_DROP_GRACE_DAYS=2`, `PER_RUN=50`, `SCAN=500`) ← `planBulk` ← `offerOne` (`winback-creator.ts:63`، **الباب الوحيد** لإنشاء الطلب؛ `replacesOrderId @unique` بيخلّي كل شي idempotent) ← `handToList` (`winback-private-list.ts:89`، يكتب `claimedById/currentOwnerId/winbackListUserId`).
- انتهاء 3 أيام: `expireLists` (`LIST_DAYS=3`) بيفرّغ الملكية ويترك `winbackListAt` (= «انعرض من قبل») ؛ نقل الدوام الكامل: `autoMoveIdleLists`. الاثنين بيشتغلوا على صفوف `winbackListUserId != null` فقط.
- إبقاء الاسترجاع برّا طابور «الجديد»: `notAWinbackListOrder = {OR:[{winbackListAt:null},{confirmationStatus:{not:'NEW'}}]}` (`winback-private-list.ts:45`) بـ`claimableWhere` (`confirmation-queue.ts:1660`) + `notOnAPrivateList` بمواضع التحميل.
- الرفض (بالقوائم وبـ`offerOne` مرة ثانية): عميل واحد مرة (`SAME_CUSTOMER`) · مرفوض مرتين (`customerVerdict`) · مسكّر نهائي (`winbackNeverAt`) · طلب حي (`customersWithALiveOrder`) · أسباب ممنوعة.
- الجوب: `winback-lists` كل 900 ث، بيلف على `activeStores()`، `now` منحقن، idempotent. ساعة الجوب `at:'HH:mm'` بتوقيت **عالمي واحد** (`SCHEDULER_TZ`/دمشق) مو حسب المتجر ← «ساعة يومية بتوقيت المتجر» = نفس الجوب القصير + `zonedParts(now, store.country.timezone)` + حارس «اشتغل اليوم» (سطر audit بتاريخ محلي؛ `JobRun` لكل جوب مو لكل متجر). أي ملف جوب جديد لازم صف بـ`definitions-are-pinned.test.ts`.
- تغيير الاسم: `PATCH /api/users/[id]` ما بيقرأ `name` أبداً (الحقل بـ`POST /api/users` فقط، zod 3–80). الإضافة = action جديد أو حقل `updateContact` بنفس الملف + audit قبل/بعد + `users.edit` + تعديل `UserDetailScreen.tsx:299` (عنوان قراءة فقط).

## 2. قائمة التطابق (Parity Checklist) — كل عنصر موجود اليوم بـ`/confirmation/rules`

الصفحة: `guardRoute('/confirmation/rules')` (`rules_view`) ← `ConfirmationRulesScreen` ← صندوق «القاعدة بالمختصر» ← `AgentFlowCard` ← `RulesCenter` (سطرين حالة + عمودين + SaveBar). كلها `<details>` مطوية، مركز واحد فقط بيمرّ بالـdraft/SaveBar؛ البطاقات القديمة لكل وحدة بابها وزر حفظها. اختبار يقرأ المصدر: `the-rules-page-holds-the-eight-cards.test.tsx` (يجب يضل أخضر أو يُبدَّل عن قصد مع بدل مكافئ).

| ID | القسم · العنصر | المفتاح اللي بيعدّله | صلاحية | ملف | اختبار اليوم |
|---|---|---|---|---|---|
| P01 | عنوان الصفحة + وصف | — | view | `ConfirmationRulesScreen.tsx:27` | holds-the-eight-cards |
| P02 | شارة «شغّال هلّق: {وضع} — من …» | — | view (أو supervise+tm) | `ModeIndicatorGate.tsx`, `mode/ModeIndicator.tsx` | the-mode-bar-says-what-the-server-says |
| P03 | «القاعدة بالمختصر» + `RULE_REPLACED_LINE` | — | view | `ConfirmationRulesScreen.tsx:29-42` | holds-the-eight-cards, `confirmation-rule-summary.test.ts` |
| P04 | كرت «شاشة البنات الجديدة»: «شغّل الشاشة الجديدة» + تأكيد | `agentFlow` | mode | `AgentFlowCard.tsx` | the-flow-switch-is-one-press-off |
| P05 | «إطفاء — رجّع الشاشة القديمة» (كبسة وحدة بلا سؤال) | `agentFlow` | mode | `AgentFlowCard.tsx:73` | نفسه |
| P06 | نص «بيشغّلها ويطفّيها صاحب صلاحية …» + سطر «مش مفهومة» | — | — | `AgentFlowCard.tsx:71,82` | نفسه / لا شي |
| P07 | أسطر الحالة: «شغّال هلّق»، LoadFailed، `READ_ONLY`، `UNREADABLE`، **بانر المعلّق** `WAITING_CHANGE`، `SOMEONE_SAVED_FIRST` | — | — | `RulesCenter.tsx:79-95` | mounts-the-plan… (قراءة فقط جزئياً) |
| P08 | «الأدوار وقواعد كل دور» (`AgentsColumn`): بطاقة موظفة، قدّم/أخّر الدور، «مين قاعدة بهالدور»، «بالدوام»، «ساعات دوامها»+رابط، «دورها بالدورة» | `seats[].turn/userId` | edit | `AgentsColumn.tsx:68-117` | the-agent-card-lists-every-effective-rule (جزئي) |
| P09 | «ساعة لا رد» (خصّصها/رجّعها للعامة + من الساعة) · «بتاخد استرجاع» · «ساعة الاسترجاع» | `seats[].noAnswerHour/takesWinback/winbackHour` | edit | `AgentsColumn.tsx:118-146` | لا شي |
| P10 | «حد اليد» (عامة/خاصة + «خصّصها» بيفتح قواعد خاصة) + جملتي الأرقام | — | edit | `AgentsColumn.tsx:154-170` | the-agent-card… |
| P11 | «عطيها دور» · «شيل هالدور» · «زيد دور فاضي» | `seats` | edit | `AgentsColumn.tsx:173-190` | لا شي |
| P12 | «قواعد خاصة»: «قوالب جاهزة» (8) + «شغّلها» | `ConfirmationRule` | edit+uv | `OwnRulesCard.tsx:315-337` | the-own-rules-card-says-what-the-server-says |
| P13 | «قاعدة جديدة» + حوار «اكتب قاعدتك» (اسم، على مين، متجر، منتج، مصدر، نوع، ساعات، بداية، كم يوم، الرقم) + «شوف مين بتمسك» + «احفظ وشغّل» + `confirmBindsNobody` | `ConfirmationRule` | edit+uv | `OwnRulesCard.tsx:557-896` | الاختبار نفسه + the-rule-dialog-sends-roles |
| P14 | «القواعد المكتوبة»: غيّر الاسم · غيّر المدة · وقّفها (بتتأكد، ما بتنحذف) · «حوّل لأدوار» | `ConfirmationRule` | edit | `OwnRulesCard.tsx:357-519` | الاختبار نفسه (`MoveToRolesDialog` بلا اختبار) |
| P15 | «أدوار المتجر والمناوبات»: عدّل · وقّفه/رجّعه · دور جديد · حوار الدور (اسم، أعضاء، مناوبات) | `JobRole*` | edit+uv | `JobRolesSection.tsx:45-240` | لا شي |
| P16 | «مين مربوطة بالقواعد» + عدّادات «اليوم/أمس» (`fired`) + رابط «صفحتها بالموظفين» | — | view+uv(+tm) | `DeskPeopleTable.tsx` | the-bound-table-* (3) |
| P17 | «افحص موظفة» (اختيار + «افحص» + جملة «لو ضغطت اسحب») | — | view+uv | `DeskPersonCheck.tsx` | the-check-says-what-the-pull-would-say |
| P18 | «ترتيب السحب» («رتّبه إنت»، 4 صفوف، «الجديد» مقفول، «رجّعه متل اليوم») | `pullOrder` | edit | `PullOrderEditor.tsx` | لا شي |
| P19 | «خطة لا رد» + `PlanBuilder` (2–7 محاولات، يوم/إيمتى/مين، أقل فاصل، تعارضات بالصف) + «رجّعها متل اليوم» | `noAnswerPlan` | edit | `PlanEditor.tsx`, `plan/PlanBuilder.tsx` | the-plan-builder-says… |
| P20 | «الساعات الإجبارية وجدول اليوم»: ساعة لا رد + ساعة الاسترجاع (شغّالة، من، مدة، كم وحدة، «الجديد» بيقطعها) + جدول اليوم | `forced.*` | edit | `ForcedEditor.tsx` | لا شي (مموّه بالاختبار) |
| P21 | «المؤجلة»: «إيمتى بيرجع المؤجل» | `deferred.returnLeadDays` | edit | `DeferredAndIssues.tsx:18` | لا شي |
| P22 | «الاسترجاع» (`WinbackRulesSection`): بعد كم يوم، أسباب الإلغاء + سعر كل سبب، خصم كل عرض (نوع/قيمة/«بعد الخصم»)، «ارجع لقاعدة الشركة» | `winback` | edit | `WinbackRulesSection.tsx` | mounts-the-plan… (فاضي) |
| P23 | «الإشكالات»: «الزبون ما بيرد ← لا رد» + رابط | `issues.noAnswerToCadence` | edit | `DeferredAndIssues.tsx:35` | لا شي |
| P24 | «الأرقام الأساسية» (`ConfirmationRuleEditor`): الخطوات، 6 أرقام، موعد الصبح/المسا، «يسري»، «احفظ الأرقام»، «رجّع الافتراضي»، المعلّق، النسخ | أرقام الشركة | edit | `ConfirmationRuleEditor.tsx` | the-rule-editor-says-what-the-server-says |
| P25 | إثبات المكالمات (مفتاح) | `callProof.enabled` | edit | `CallProofCard.tsx` | الاختبار الخاص |
| P26 | أولوية الطابور (مفتاح) + «ساعات وضعَي الطابور» | `queuePriority`, `queueModes.*` | edit | `QueuePriorityCard.tsx`, `QueueModesCard.tsx` | الأول فقط |
| P27 | «أدوات ومفاتيح»: فلتر الاستقبال · الاسترجاع اليومي · ليدز الصفحات + رابط «المتابعة» | `intakeFilter`, `winbackV2`, `leadsV2` | edit | `*Card.tsx` | اختبار لكل وحدة |
| P28 | «نسخ إعدادات المتجر»: «مين بيقدر يعدّل»، «آخر حفظ»، «رجّع الافتراضي»، «رجّع هالنسخة»، «إلغاء التعديل المعلّق» | نسخ المتجر | edit | `StoreVersions.tsx` | لا شي |
| P29 | «صلاحيات متناقضة» + رابط الصلاحيات | — | view | `RulesCenter.tsx:169-178` | لا شي |
| P30 | **SaveBar**: «ما في تعارض»/قائمة التعارضات + «ورجيني»، «إيمتى بتسري»، «احفظ» (مقفول مع تعارض)، «تراجع عن التعديل» | `PUT /confirmation-center` | edit | `SaveBar.tsx`, `useCenter.ts` | the-save-stays-shut-while-anything-is-wrong |

**الأدوار الثلاثة.** مالك: كل شي. مشرفة (`CONFIRMATION_SUPERVISOR`، قراءة فقط بقرار 30/11): الصفحة بتفتح، الشارة، كل المحررات معطّلة/مخفية، SaveBar غايب، أسماء البنات بتتحول «الموظفة رقم N» بلا `users.view`. موظفة: `forbidden()` من الخادم والمسار مخفي. **عدم اتساق لازم يُصلح بالمرحلة 3 (قرار، مو سؤال):** بدون `users.view` أبواب `people/check/preview/job-roles` بترجّع فاضي/LoadFailed، و`winback/offers` بيطلب `settings.view` مو `rules_view` — المشرفة بتشوف أقسام مكسورة؛ المحرر بيعرض وضع القراءة بصدق (نص «بدها صلاحية …») بدل LoadFailed، بدون تغيير مفاتيح.

**اختبارات عقد لازم تضل خضرا (أو تتبدّل عن قصد بمكافئ):** `the-rules-page-holds-the-eight-cards`, `the-staff-rules-page-holds-the-two-cards`, `route-registry.test`, `the-menu-follows-the-work`, `the-regroup-opened-no-door`, `the-confirmation-center-keys-keep-every-door`, واختبارات الأبواب `src/app/api/confirmation/rules/**/the-*.test.ts` و`…/settings/confirmation-center/**`.

## 3. الملفات اللي بتلمسها كل مرحلة

| المرحلة | جديد | بيتعدّل (أقل ما يمكن) | ما بيتلمس |
|---|---|---|---|
| 1 محرك (lib فقط) | `confirmation-center/rules-engine/{registry,model,resolve,conflicts,storage,quotas}.ts` + اختبارات (property-based, golden, benchmark) | `settings-model.test.ts` (قائمة who-acts إذا لزم)، `nothing-unused-ships.test.ts` (PLANNED_BUT_UNUSED لكل export لسا ما استُعمل) | `center-pull.ts`, `confirmation-queue.ts`, أي باب, أي شاشة |
| 2 توصيل | `rules-engine/pull.ts` (CenterPick adapter)، `rules-engine/jobs.ts`، باب `PUT /api/settings/confirmation-center/rules-engine` | `center-pull.ts` (نقطة الربط + bucket WINBACK)، `winback-flow-gate.ts` + اختباره، `winback-auto-drop.ts` (خيار pool)، `winback-private-list.ts` (قراءة pool)، `jobs/definitions/winback-lists.ts` + `definitions-are-pinned.test.ts` (إذا ملف جوب جديد)، `replay/memory-db.ts` (حقول جديدة)، `ai-limits.ts`/`ai-state.ts` (انعكاس)، `api/users/[id]/route.ts` + `UserDetailScreen.tsx` (اسم)، `permission-*` إذا صلاحية جديدة | `offerOne`/`winback-creator.ts`، `confirmation-queue.ts`، `manual-door.ts` |
| 3 محرر بسيط | `components/confirmation/rules-editor/**`، `src/app/api/confirmation/rules-editor/**` (قراءة مكتبة/تعيين) | `ConfirmationRulesScreen.tsx`, `RulesCenter.tsx` (يصير جزء من المحرر)، `route-registry.ts`/`route-guide-texts.ts`, `ui-inventory.json`, `the-rules-page-holds-the-eight-cards.test.tsx` | البطاقات القديمة تنعاد استعمالها داخل المحرر بدون كسر أبوابها |
| 4 محرر محترف | `rules-editor/pro/**` (canvas، tool rail، panels، history، minimap، workspaces) | نفسه | — |
| 5 تجربة وأداء | `rules-engine/dry-run.ts`, `performance.ts` + لوحة `الأداء` | `api` قراءة فقط | بيانات الطلبات (قراءة فقط) |
| 6 قطع | — | إزالة المسار القديم بـPR مستقل بعد 14 يوم | — |

كل مرحلة بتنقسم لـPRات ≤ ~800 سطر (بدون اختبارات/صور): المرحلة 1 ≈ 4 PR (registry+model · resolve+blend · conflicts+quotas+guards · storage+versions+golden)؛ المرحلة 2 ≈ 4 PR (pull adapter+WINBACK · gate wiring+shared pool · backlog release+one-off ends · rename)؛ 3 ≈ 5؛ 4 ≈ 5؛ 5 ≈ 3.

## 4. Registry (A0) — الشكل

```ts
// rules-engine/registry.ts — الملف الوحيد اللي بيعرف الحقول والمعاملات والأفعال
type FieldType = 'enum' | 'text' | 'number' | 'minutes' | 'time' | 'weekday' | 'date' | 'bool' | 'id'
type Operator = 'is' | 'isNot' | 'in' | 'notIn' | 'gt' | 'gte' | 'lt' | 'lte' | 'between' | 'olderThan' | 'newerThan'

interface FieldDef {
  key: string                    // 'order.source' | 'order.cancelReason' | 'agent.inHand' | 'queue.count.NEW' | 'time.hour' ...
  noun: 'ORDER' | 'AGENT' | 'QUEUE' | 'TIME'
  labelAr: string                // قصير بصوت الصفحة
  type: FieldType
  operators: readonly Operator[]
  options?: () => Promise<{ value: string; labelAr: string }[]>   // مصادر حيّة: groupBy source، المنتجات، أسباب الإلغاء، المحافظات
  read: (facts: Facts) => Value  // من الحقيقة، مو من الـUI
  reason: ConflictReasoning      // كيف بيفكّر فيها فاحص المنطق: domain, emptiness, overlap
}
interface BucketDef  { key: 'NEW'|'DEFERRED_DUE'|'NO_ANSWER_DUE'|'WINBACK_NEW'|'WINBACK_OLD'|'RETURNS'|'ISSUES'; labelAr; query: BucketQuery; sortKeys: SortPieceKey[] }
interface SortPieceDef { key: 'SOURCE_RANK'|'OLDEST'|'NEWEST'|'TIME_WINDOW'|'FRESH_UNDER'|'LATE_RETRY_SHARE'|'PROMISED_TIME'; labelAr; params: ParamSchema }
interface ActionDef  { key: 'PULL'|'QUOTA'|'LIST'|'MOVE'|'POSTPONE'|'NOTIFY'|'SWITCH_RULE'|'SWITCH_PLAN'; labelAr; blend: readonly BlendMode[]; apply: ... }
```
إضافة حقل/سلة/معامل/فعل = سطر بالـregistry؛ المحرر بيقرأ منه (الخانات، المعاملات، الخيارات). كل entry بيعلن `labelAr`, النوع, المعاملات المسموحة, وكيف بيحكم عليه فاحص التعارض. **حدود مطلقة ثابتة بالتعريف:** ما في field/action بيقرأ/بيعرض اسم/هاتف/عنوان زبون، ولا بيلمس مال/سعر خارج عروض الاسترجاع، ولا بيغيّر طلب مؤكد؛ المحرك بيقرر «مين تسحب شو، إيمتى، كم» فقط. المقترح لحقول الطلب الأولى (من `model Order`، بأسماء فقط): `confirmationStatus`، `source`/`channelKind`، `productId`/`offerId`، `rejectionReason`/`winbackTerms` (سبب الإلغاء)، `regionId` (محافظة)، عمر (`createdAt`)، عدد المحاولات (`contactAttempts`)، آخر نتيجة، `postponedUntil`/`nextFollowUpAt`. (قيمة الطلب: أُضيفت 30/11 — شوف D9.)

**الشكل الأساسي للقاعدة.** `Rule = { id, nameAr, enabled, locked, mask:{who:[userId|roleId]|null, when:Schedule|Event, filters:Selection}, blend, then:Action[], limits:{count?, perRun?, perHour?, perDay?, perAgent?, handAtOnce?, perBucket?}, end?:{at?|duration?|count?|until?}, oneOff?:bool }`. `Plan = { id, nameAr, ruleIds[], enabled }`. `Assignment = { ruleId, who:{userIds:[]|roleIds:[]} }` — القاعدة ما فيها أشخاص (قاعدة بتضل لما موظفة تروح). **Selection** = فلتر مسمّى مع جمع/طرح/تقاطع وAND/OR متداخل.

## 5. جدول حقيقة طرق الدمج (Blend modes) — بيتكتب بـAGENTS.md بالمرحلة 1 ويتختبر

الحل: لكل (موظفة، دقيقة) بنرتّب الطبقات اللي قناعها ينطبق (`who` ∈، الوقت/الأيام/الصلاحية، الحدث فعّال، ما انتهت) من الأقل أسبقية للأعلى، وبنطبقها بالتسلسل على حالة ابتدائية = **القاعدة الأساسية اليوم** (`pullOrder`+`forced`+`noAnswerPlan`+الأرقام + قواعد خاصة قائمة). الأسبقية = `ruleLevel` الموجود (اسم/دور 3 ← منتج/مصدر 2 ← متجر 1 ← الكل 0) ← ترتيب الطبقة بالخطة ← عدد الشروط ← الأحدث ← id (نفس سلسلة `better` اليوم)؛ **العابرة** فوق كل شي ضمن نطاقها. نفس المدخلات ← نفس الجواب دايماً.

الحالة `S = { buckets: قائمة مرتبة، filters: لكل سلة، caps: لكل سلة، stack: قطع الترتيب لكل سلة }`:

| طريقة الدمج | buckets | filters (لكل سلة) | caps (لكل سلة) | stack (الترتيب) |
|---|---|---|---|---|
| **يستبدل** | `:= L.buckets` | `:= L.filters` للسلل المذكورة | `:= L.caps` للسلل المذكورة (غير المذكورة بتضل) | `:= L.stack` للسلل المذكورة |
| **يضيف** | `S ∪ L` (الجديدة بعد الموجودة بترتيب L) | السلة المضافة بتجيب فلاترها؛ الموجودة ما بتتغيّر | سلة مضافة: `L.cap`؛ سلة موجودة: `S.cap + L.cap`؛ «بلا حد» بتغلب | سلة مضافة: `L.stack`؛ موجودة: ما بتتغيّر |
| **يقيّد** | `S ∩ L` (ما بيطلع فاضي: يتم رفضه كفجوة تغطية) | `S.filter AND L.filter` | `min(S.cap, L.cap)` | ما بيتغيّر |
| **يرتّب** | ما بيتغيّر | ما بيتغيّر | ما بيتغيّر | `:= L.stack` للسلل المذكورة (القطع غير المذكورة بتضل بعدها بترتيبها) |

خصائص مضمونة بالاختبار: (1) الطبقة المطفية أو المقفولة أو برّا قناعها = هوية (ما بتغيّر شي)؛ (2) كل قطعة ترتيب مطفية بتنقفز وبتحتفظ بإعداداتها، ومع كل القطع مطفية الترتيب = اليوم بالضبط؛ (3) «بلا» = قطعة بلا أثر؛ (4) المحصلة دايماً جواب واحد (لا مجموعة، لا عشوائية)؛ (5) `يقيّد` ما بيقدر يوسّع و`يرتّب` ما بيقدر يغيّر العضوية؛ (6) لا فجوة: كل دقيقة دوام عند موظفة وحدة على الأقل بتسحب «الجديد» (أو القاعدة بتتحفظ بالرفض)؛ (7) النتيجة بدون أي طبقة محرك = بالضبط `decidePull` اليوم (اختبار golden).

**المحلّل الواحد** `resolve(state, agent, minute) → { buckets, filters, caps, stack, quotaLeft, why[] }` pure، يستعمله: السحب، «جدول اليوم»، «القاعدة بالمختصر»، «افحص موظفة»، التجربة على أمس، والـcanvas — ولا نسخة منطق ثانية. ميزانية: < 5 ms عند 50 قاعدة/20 موظفة (اختبار benchmark).

## 6. الاختبارات والبوابات (مختصر)

- **Golden**: المحرك OFF = `the-seven-day-pull-replay.golden.txt` (2243 سطر) + `the-pull-deals-the-same-under-the-live-rules` بايت ببايت؛ ومحرك ON بقواعد «اليوم» = نفس الأسطر. ⚠️ الـreplay اليوم بيثبّت «محفوظ-كله-متل-اليوم = اليوم» (بيرجع null قبل `agentFlowOn`)، أما «قواعد غير افتراضية + flow OFF = اليوم» فمثبتة بوحدات `center-pull.test.ts:245`. المحرك الجديد لازم يتختبر بالاتنين. أي حقل/علاقة جديدة بالسحب لازم تنضاف لـ`replay/memory-db.ts` وإلا `faults` بيفشّل.
- **بوابة التعارض (property-based)**: آلاف مجموعات عشوائية (قواعد/تعيينات/عابرة/خطط/دوامات/أيام راحة/حصص/blend) ← جواب واحد لكل (موظفة، دقيقة)؛ ما في حالة محفوظة/مجدولة فيها تعارض؛ كل دقيقة دوام فيها حدا على «الجديد»؛ والسحب/جدول اليوم/التجربة بيتفقوا مع المحلّل. ⚠️ يتطلب توسيع `readDeskBase` ليشمل أيام الراحة ودوام الموظفة والحضور (اليوم بيتجاهلهم).
- **صحة الاسترجاع**: طلب استرجاع ما بيظهر بـNEW؛ WINBACK بس لما قاعدة بتقول؛ ما في انتهاء 3 أيام بوضع pool؛ الإطلاق اليومي ≤ الحد وidempotent؛ تغيير الاسم audited. اليوم ما في اختبار لـ`autoDropForStore`/`winbackTakers` نفسهم (فجوة بتنسدّ بالمرحلة 2).
- **الصحة العامة** كل PR: `tsc` · lint · `npx vitest run src/lib src/components` · build · `nothing-unused-ships` · `ui-inventory` (`npx tsx scripts/ui-inventory.ts --write`) · `permission-model` · `quality-gates` (⚠️ CSS) · replay · PARITY re-run PASS على الجولات 1–4 بكل مرحلة · قائمة «ما تأثّر» بالـPR.

## 7. أسئلة حقيقية (مرتبة؛ توصيتي أولاً) — للمالك فقط

| # | السؤال | التوصية | متى بيوقفنا |
|---|---|---|---|
| **Q1** | **ميزانية الـCSS**: `CSS_BUDGET_KB = 91.99`، المقاس اليوم 89.868 KB (فاضي ~2.1 KB) على **كل** `.next/static/**/*.css`. محرر بمستوى أدوبي (canvas، panels، tool rail، minimap، heatmap) ما بيدخل بـ2 KB من Tailwind utilities. القاعدة «ما بترتفع أبداً». | (أ) المحرر كله بـCSS Module/ملف CSS تابع للمسار مفصول ومحمّل lazy بس بصفحة `/confirmation/rules` ويُقاس بسقف خاص بالمسار (الميزانية الحالية للباقي ما بتتغيّر)، أو (ب) رفع سقف رسمي بقرارك مرة وحدة. أنا أوصي (أ). | قبل المرحلة 3 |
| **Q2** ✅ جاوب المالك «تم ضيفو» (30/11) — «قيمة الطلب» كفلتر (مثلاً «طلبات فوق 50$ أول») — قرارك 20/11 كان المبلغ مو شرط قاعدة. بيدخل بالـregistry كحقل قراءة فقط (ما بيغيّر سعر ولا حساب مال) لكن بيعاكس قرار قديم. | ما نضيفه إلا إذا بتقول «أيوه». | قبل المرحلة 1 (الحقل بالـregistry) أو بعدين، ما بيوقف شي |
| **Q3** | **تفعيل بوابة الاسترجاع**: سلك `winbackFlowOn = agentFlowOn` بيفعّل (لأي متجر flow-ON) النزول التلقائي للقوائم + تسعير العروض + «لا يرد = إغلاق نهائي». مفتاح البنات OFF بالإنتاج اليوم فمافي أثر حالي، بس لما تقلبه ON هالمجموعة كلها بتشتغل. هاد جزء من طلبك (الاسترجاع بالسحب) بس بيمرّ من `offerOne` = بند «مراجعة المالك». | نسلكها بالمرحلة 2 بـPR لحاله، OFF افتراضياً بمفتاح الاسترجاع الجديد، ومراجعتك قبل الدمج. | المرحلة 2 (PR البوابة) |

الباقي (الأيقونات، dnd-kit، مكان المجلد، التخزين، الوضع، التمييز جديد/قديم، مشرفة بلا users.view) **قرّرته** فوق ومكتوب بـ«قرارات أخدتها».

## 8. وين أنا وقفت

Phase 0 خلص: خريطة + قائمة تطابق (30 عنصر) + ملفات كل مرحلة + registry + جدول blend + أسئلة Q1–Q3. ما كتبت كود ولا لمست migration. أنتظر «نفّذ» للمرحلة 1 (والجواب على Q1 قبل المرحلة 3، وQ3 قبل PR بوابة الاسترجاع).

**RE1d (Phase 1، PR 4 من 4) — تصحيح ملاحظة:** التخزين والمفتاح صاروا كود lib (`rules-engine/storage.ts` + `engine-switch.ts`)، والبوابة الذهبية (`today.golden.test.ts`) بتثبّت «المحرك الفاضي/المطفي = `decidePull` بالدقيقة». ملاحظتين تعدّلوا عن النص فوق: (1) «الاسترجاع» اليوم = سلتين بالمحرك (`WINBACK_NEW` ثم `WINBACK_OLD`، D7) فالمقارنة بتتم بعد هالتحويل؛ (2) «بداية الدوام الجاي» بتجي من المستدعي (الباب بالمرحلة 2 بيحسبها من نافذة الدولة) مو من المخزن، وحفظ معلّق بيتحكّم عليه بلحظة سريانه. كل entries الـregistry لسا `PLANNED` — المرحلة 2 بتقلبهم مع إثباتهم e2e.
