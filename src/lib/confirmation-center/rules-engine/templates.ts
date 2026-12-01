import { validateRule, type Check, type Rule } from './model';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE SAVED-RULE TEMPLATES (RE1d; lib only) — the owner's A4b examples, written as ORDINARY engine rules. There is no «template kind»: a template is a function that
 * fills in a normal `Rule` (and the assignment that goes with it), every one is checked by `validateRule`, and the editor saves it through `applyChange` like any
 * rule. No person is inside a rule: who takes it comes from the caller (`userIds` / `roleIds`).
 *
 * Decisions the sentences leave open (each is one line to change here):
 *   · «الساعة 2» is 14:00 — the desk's day is 10:00–22:00;
 *   · «من 3 أيام وأقدم» is a filter on the order's age, 3 × 1440 minutes;
 *   · the age filter of the first one is on the two buckets it names, so «الجديد» is not in it and stays as the base has it for everybody else;
 *   · the role template keeps «الجديد» last in her list, so she is never left without it;
 *   · «20 استرجاع» is 20 in each winback bucket, as «النوعين» are separate buckets.
 * ═══════════════════════════════════════════════════════════════════════
 */

export interface TemplateInput {
  /** The rule's id (the editor makes a fresh one). */
  id: string;
  userIds?: readonly string[];
  roleIds?: readonly string[];
  /** For «ترتيب المصدر»: the sources in the owner's order (read live from the orders, never written in code). */
  sources?: readonly string[];
  /** For «نطاق القيمة أول»: the ranges in order, in the orders' own currency. */
  ranges?: readonly { from: number; to: number }[];
}

export interface TemplateRule {
  rule: Rule;
  /** Present when the input named somebody; the editor passes it on as the rule's assignment. */
  assignment?: { userIds: string[]; roleIds: string[] };
}

export interface RuleTemplate {
  key: 'WINBACK_RETURNS_TOMORROW' | 'DAILY_NUMBERS' | 'NEXT_WEEK_ROLE_WINBACK' | 'NIGHT_FIRST' | 'SOURCE_THEN_OLDEST' | 'VALUE_RANGE_FIRST';
  titleAr: string;
  /** The owner's own sentence. */
  sentenceAr: string;
  build: (input: TemplateInput) => Rule;
}

const base = (id: string, nameAr: string): Pick<Rule, 'id' | 'nameAr' | 'enabled' | 'locked' | 'filters' | 'limits' | 'end' | 'oneOff'> => ({ id, nameAr, enabled: true, locked: false, filters: null, limits: {}, end: null, oneOff: false });

const EVERY_DAY: Rule['when'] = { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [] } };
const ALL_BUCKETS = ['NEW', 'DEFERRED_DUE', 'NO_ANSWER_DUE', 'WINBACK_NEW', 'WINBACK_OLD', 'RETURNS'] as const;
const THREE_DAYS_MINUTES = 3 * 1440;

export const RULE_TEMPLATES: readonly RuleTemplate[] = [
  {
    key: 'WINBACK_RETURNS_TOMORROW',
    titleAr: 'سحب استرجاع ومرتجع بكرا',
    sentenceAr: 'اسحب 20 استرجاع/مرتجع من الملغي من 3 أيام وأقدم، الساعة 2 بكرا',
    build: ({ id }) => ({
      ...base(id, 'سحب 20 استرجاع/مرتجع بكرا الساعة 2'),
      blend: 'REPLACE',
      when: { kind: 'SCHEDULE', schedule: { kind: 'RELATIVE', unit: 'DAY', offset: 1, at: '14:00' } },
      filters: { op: 'AND', items: [{ field: 'order.age', operator: 'gte', value: THREE_DAYS_MINUTES }] },
      then: [{ action: 'PULL', buckets: ['RETURNS', 'WINBACK_OLD'] }],
      limits: { count: 20 },
    }),
  },
  {
    key: 'DAILY_NUMBERS',
    titleAr: 'أرقام اليوم',
    sentenceAr: 'كل يوم: 100 جديد و20 استرجاع، والباقي بلا حد',
    build: ({ id }) => ({
      ...base(id, 'كل يوم: 100 جديد و20 استرجاع'),
      blend: 'REPLACE',
      when: EVERY_DAY,
      then: [{ action: 'PULL', buckets: [...ALL_BUCKETS] }],
      limits: { perBucket: { NEW: 100, WINBACK_NEW: 20, WINBACK_OLD: 20, DEFERRED_DUE: 'UNLIMITED', NO_ANSWER_DUE: 'UNLIMITED', RETURNS: 'UNLIMITED' } },
    }),
  },
  {
    key: 'NEXT_WEEK_ROLE_WINBACK',
    titleAr: 'الاسترجاع القديم للدور بالأسبوع الجاي',
    sentenceAr: 'الأسبوع الجاي من 4 لـ6: الاسترجاع القديم للدور X',
    build: ({ id }) => ({
      ...base(id, 'الأسبوع الجاي من 4 لـ6: الاسترجاع القديم'),
      blend: 'REPLACE',
      when: { kind: 'SCHEDULE', schedule: { kind: 'RELATIVE', unit: 'WEEK', offset: 1, window: { from: '16:00', to: '18:00' } } },
      then: [{ action: 'PULL', buckets: ['WINBACK_OLD', 'NEW'] }],
    }),
  },
  {
    key: 'NIGHT_FIRST',
    titleAr: 'طلبات الليل أول',
    sentenceAr: 'طلبات الليل أول',
    build: ({ id }) => ({
      ...base(id, 'طلبات الليل أول'),
      blend: 'ORDER',
      when: EVERY_DAY,
      then: [{ action: 'PULL', buckets: ['NEW'], stack: { none: false, pieces: [{ piece: 'TIME_WINDOW', on: true, params: { from: '22:00', to: '06:00' } }] } }],
    }),
  },
  {
    key: 'SOURCE_THEN_OLDEST',
    titleAr: 'ترتيب المصدر ثم الأقدم',
    sentenceAr: 'ترتيب المصدر + الأقدم أول',
    build: ({ id, sources = [] }) => ({
      ...base(id, 'ترتيب المصدر ثم الأقدم أول'),
      blend: 'ORDER',
      when: EVERY_DAY,
      then: [
        {
          action: 'PULL',
          buckets: ['NEW', 'NO_ANSWER_DUE', 'WINBACK_NEW', 'WINBACK_OLD', 'RETURNS'],
          stack: { none: false, pieces: [{ piece: 'SOURCE_RANK', on: true, params: { ranking: [...sources] } }, { piece: 'OLDEST', on: true, params: {} }] },
        },
      ],
    }),
  },
  {
    key: 'VALUE_RANGE_FIRST',
    titleAr: 'نطاق القيمة أول',
    sentenceAr: 'نطاق القيمة أول',
    build: ({ id, ranges = [{ from: 21, to: 35 }] }) => ({
      ...base(id, 'نطاق القيمة أول'),
      blend: 'ORDER',
      when: EVERY_DAY,
      then: [{ action: 'PULL', buckets: ['NEW'], stack: { none: false, pieces: [{ piece: 'VALUE_RANGE_FIRST', on: true, params: { ranges: ranges.map((r) => ({ ...r })) } }] } }],
    }),
  },
];

/** A template as a checked rule plus its assignment — or the one Arabic sentence that says what is wrong. */
export function templateRule(key: RuleTemplate['key'], input: TemplateInput): Check<TemplateRule> {
  const template = RULE_TEMPLATES.find((t) => t.key === key);
  if (!template) return { ok: false, field: 'key', errorAr: 'القالب مش معروف' };
  const checked = validateRule(template.build(input));
  if (!checked.ok) return checked;
  const userIds = [...(input.userIds ?? [])];
  const roleIds = [...(input.roleIds ?? [])];
  return { ok: true, value: { rule: checked.value, ...(userIds.length + roleIds.length > 0 && { assignment: { userIds, roleIds } }) } };
}
