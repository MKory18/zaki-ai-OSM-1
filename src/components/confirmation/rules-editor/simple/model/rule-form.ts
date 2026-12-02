import { choiceBlocked, type GuardState } from '@/lib/confirmation-center/rules-engine/guard';
import { validateRule, type Action, type Check, type OrderingStack, type Rule } from '@/lib/confirmation-center/rules-engine/model';
import { bucketByKey, type BucketKey, type Option, type SortPieceKey } from '@/lib/confirmation-center/rules-engine/registry';
import { describeRule, type Names } from './describe';
import { EMPTY_STACK, WIRED, addPiece, moveByKeyboard, removePiece, reorderStack, reorderSources, setPieceOn, setPieceParams, sourceParamsOf, sourceParamsToPiece, toggleSource, type SourceParams } from './stack';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE RULE BUILDER'S FORM (RE3b; pure, nothing reads it yet): «اسم · شو بتسحب · من / لـ · الأيام · الترتيب · ترتيب المصدر · احفظ القاعدة».
 *
 * The form is a `Rule` in editable pieces. Whatever the form does not edit (a one-off's end, the filters, the quotas, a schedule that is not «كل أسبوع»…) rides in `keep` and
 * comes back untouched, so opening a rule and saving it again changes nothing the owner did not touch (`ruleOfForm(formOfRule(r))` is `r`). Validation is the engine's
 * own (`validateRule`, one Arabic sentence); whether the CHOICES conflict is asked of the engine's `choiceBlocked` — never judged here.
 * ═══════════════════════════════════════════════════════════════════════
 */

export interface RuleForm {
  id: string;
  nameAr: string;
  enabled: boolean;
  buckets: BucketKey[];
  /** `HH:mm`, or '' for «all day». */
  from: string;
  to: string;
  /** Empty = every day. */
  weekdays: number[];
  /** RECURRING: the form edits «كل أسبوع / كل يوم». FIXED: the rule has its own timing (a date, tomorrow, an event) and the three fields above are only shown. */
  timing: 'RECURRING' | 'FIXED';
  stack: OrderingStack;
  /** The pieces «بلا» put aside, so un-choosing «بلا» brings them back with their settings. */
  stashed: OrderingStack['pieces'];
  keep: Rule;
}

export const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;

const SKELETON = (id: string): Rule => ({
  id,
  nameAr: '',
  enabled: true,
  locked: false,
  blend: 'REPLACE',
  when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [] } },
  filters: null,
  then: [{ action: 'PULL', buckets: [] }],
  limits: {},
  end: null,
  oneOff: false,
});

export const emptyForm = (id: string): RuleForm => formOfRule(SKELETON(id));

const pullOf = (rule: Rule): Action | undefined => rule.then.find((a) => a.action === 'PULL');

export function formOfRule(rule: Rule): RuleForm {
  const pull = pullOf(rule);
  const when = rule.when;
  const recurring = when.kind === 'SCHEDULE' && when.schedule.kind === 'RECURRING' ? when.schedule : null;
  return {
    id: rule.id,
    nameAr: rule.nameAr,
    enabled: rule.enabled,
    buckets: [...((pull?.buckets as BucketKey[] | undefined) ?? [])],
    from: recurring?.window?.from ?? '',
    to: recurring?.window?.to ?? '',
    weekdays: recurring ? [...recurring.weekdays] : [],
    timing: recurring ? 'RECURRING' : 'FIXED',
    stack: (pull?.stack as OrderingStack | undefined) ?? EMPTY_STACK,
    stashed: [],
    keep: rule,
  };
}

export function ruleOfForm(form: RuleForm): Rule {
  const { keep } = form;
  const hasStack = form.stack.none || form.stack.pieces.length > 0;
  const pull = (a: Action): Action => {
    const rest = Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'stack' && k !== 'buckets'));
    return { ...rest, action: 'PULL', buckets: [...form.buckets], ...(hasStack && { stack: form.stack }) };
  };
  const at = keep.then.findIndex((a) => a.action === 'PULL');
  const then = at < 0 ? [pull({ action: 'PULL' }), ...keep.then] : keep.then.map((a, i) => (i === at ? pull(a) : a));
  const window = form.from !== '' && form.to !== '' ? { from: form.from, to: form.to } : undefined;
  const when: Rule['when'] = form.timing === 'RECURRING' ? { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [...form.weekdays], ...(window && { window }) } } : keep.when;
  return { ...keep, id: form.id, nameAr: form.nameAr, enabled: form.enabled, when, then };
}

/** The sentence a save would be refused with, or the checked rule. The engine's validators speak; only «what is not wired yet» and the half-window are said here. */
export function validateForm(form: RuleForm): Check<Rule> {
  if ((form.from === '') !== (form.to === '')) return { ok: false, field: 'window', errorAr: 'حددي ساعة البداية وساعة النهاية مع بعض، أو اتركيهم فاضيين' };
  const unwiredBucket = form.buckets.find((b) => !WIRED.buckets.some((w) => w.key === b));
  if (unwiredBucket) return { ok: false, field: 'buckets', errorAr: `«${bucketByKey(unwiredBucket)?.labelAr ?? unwiredBucket}» لسا مش شغّالة بالسحب — شيليها من القاعدة` };
  const unwiredPiece = form.stack.pieces.find((p) => !WIRED.sortPieces.some((w) => w.key === p.piece));
  if (unwiredPiece) return { ok: false, field: 'stack', errorAr: `قطعة الترتيب «${unwiredPiece.piece}» لسا مش شغّالة — شيليها من الترتيب` };
  return validateRule(ruleOfForm(form));
}

export interface FormPreview {
  rule: Rule | null;
  /** The live sentence under the form («القاعدة بالمختصر»); null while the form is not a valid rule. */
  sentenceAr: string | null;
  errorAr: string | null;
}

export function previewOf(form: RuleForm, names?: Names): FormPreview {
  const checked = validateForm(form);
  return checked.ok ? { rule: checked.value, sentenceAr: describeRule(checked.value, names), errorAr: null } : { rule: null, sentenceAr: null, errorAr: checked.errorAr };
}

// ───────────────────────── the chips ─────────────────────────

export interface BucketChip {
  key: BucketKey;
  labelAr: string;
  on: boolean;
  /** The reason the chip is greyed (its tooltip); null when choosing it is fine. */
  blockedAr: string | null;
}

/** «شو بتسحب»: only the WIRED buckets. With the saved state, each chip carries the engine's own `choiceBlocked` reason for the set it would make. */
export function bucketChips(form: RuleForm, state?: GuardState): BucketChip[] {
  const draft = ruleOfForm({ ...form, nameAr: form.nameAr.trim() === '' ? 'قاعدة' : form.nameAr });
  return WIRED.buckets.map((b) => {
    const on = form.buckets.includes(b.key);
    const next = toggled(form.buckets, b.key);
    const blockedAr = next.length === 0 ? 'لازم تبقى سلة وحدة على الأقل' : state ? choiceBlocked(state, { rule: draft }, 'pullBuckets', next) : null;
    return { key: b.key, labelAr: b.labelAr, on, blockedAr };
  });
}

const toggled = <T,>(xs: readonly T[], x: T): T[] => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

// ───────────────────────── the reducer ─────────────────────────

export type FormAction =
  | { type: 'NAME'; nameAr: string }
  | { type: 'ENABLED'; enabled: boolean }
  | { type: 'BUCKET'; key: BucketKey }
  | { type: 'TIME'; from: string; to: string }
  | { type: 'DAY'; day: number }
  | { type: 'ADD_PIECE'; piece: SortPieceKey }
  | { type: 'PIECE_ON'; piece: SortPieceKey; on: boolean }
  | { type: 'PIECE_PARAMS'; piece: SortPieceKey; params: Record<string, unknown> }
  | { type: 'REMOVE_PIECE'; piece: SortPieceKey }
  | { type: 'NONE'; none: boolean }
  | { type: 'REORDER_STACK'; from: number; to: number }
  | { type: 'KEY_MOVE'; index: number; direction: 'up' | 'down' }
  | { type: 'SOURCE_TOGGLE'; source: string }
  | { type: 'SOURCE_REORDER'; from: number; to: number; live: readonly Option[] };

const withStack = (f: RuleForm, stack: OrderingStack): RuleForm => (stack === f.stack ? f : { ...f, stack });

function onSources(f: RuleForm, change: (s: SourceParams) => SourceParams): RuleForm {
  const piece = f.stack.pieces.find((p) => p.piece === 'SOURCE_RANK');
  return piece ? withStack(f, setPieceParams(f.stack, 'SOURCE_RANK', sourceParamsToPiece(change(sourceParamsOf(piece.params))))) : f;
}

export function reduceForm(f: RuleForm, a: FormAction): RuleForm {
  switch (a.type) {
    case 'NAME':
      return { ...f, nameAr: a.nameAr };
    case 'ENABLED':
      return { ...f, enabled: a.enabled };
    case 'BUCKET':
      return WIRED.buckets.some((b) => b.key === a.key) || f.buckets.includes(a.key) ? { ...f, buckets: toggled(f.buckets, a.key) } : f;
    case 'TIME':
      return { ...f, from: a.from, to: a.to };
    case 'DAY':
      return Number.isInteger(a.day) && a.day >= 0 && a.day <= 6 ? { ...f, weekdays: toggled(f.weekdays, a.day).sort((x, y) => x - y) } : f;
    case 'ADD_PIECE':
      return withStack(f, addPiece(f.stack, a.piece));
    case 'PIECE_ON':
      return withStack(f, setPieceOn(f.stack, a.piece, a.on));
    case 'PIECE_PARAMS':
      return withStack(f, setPieceParams(f.stack, a.piece, a.params));
    case 'REMOVE_PIECE':
      return withStack(f, removePiece(f.stack, a.piece));
    case 'NONE':
      if (a.none === f.stack.none) return f;
      return a.none ? { ...f, stack: { none: true, pieces: [] }, stashed: f.stack.pieces } : { ...f, stack: { none: false, pieces: f.stashed }, stashed: [] };
    case 'REORDER_STACK':
      return withStack(f, reorderStack(f.stack, a.from, a.to));
    case 'KEY_MOVE':
      return withStack(f, moveByKeyboard(f.stack, a.index, a.direction));
    case 'SOURCE_TOGGLE':
      return onSources(f, (s) => toggleSource(s, a.source));
    case 'SOURCE_REORDER':
      return onSources(f, (s) => reorderSources(s, a.live, a.from, a.to));
  }
}
