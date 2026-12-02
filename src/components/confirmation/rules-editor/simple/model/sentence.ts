import type { Check, Rule } from '@/lib/confirmation-center/rules-engine/model';
import { RULE_TEMPLATES, templateRule, type RuleTemplate, type TemplateInput } from '@/lib/confirmation-center/rules-engine/templates';
import { describeRule } from './describe';
import { emptyForm, formOfRule, reduceForm, ruleOfForm, validateForm, type RuleForm } from './rule-form';
import { WIRED } from './stack';
import type { BucketKey } from '@/lib/confirmation-center/rules-engine/registry';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE SENTENCE BUILDER OF «بسيط» (RE3b; pure): «خلّي [موظفة / دور] تسحب [سلة] من [من] لـ[لـ] [أيام]» ⇄ a `Rule` + its `Assignment`.
 * It is the form with a person added, so it can say nothing the form cannot: the rule is built through the same reducer and checked by the same validators.
 * ═══════════════════════════════════════════════════════════════════════
 */

export interface Sentence {
  userIds: string[];
  roleIds: string[];
  buckets: BucketKey[];
  from: string;
  to: string;
  /** Empty = every day. */
  weekdays: number[];
  /** Optional: a rule with no name takes its own sentence as the name. */
  nameAr?: string;
}

export interface SentenceRule {
  rule: Rule;
  assignment?: { userIds: string[]; roleIds: string[] };
}

const NAME_MAX = 80;

export function ruleOfSentence(s: Sentence, id: string): Check<SentenceRule> {
  let form: RuleForm = reduceForm(emptyForm(id), { type: 'TIME', from: s.from, to: s.to });
  for (const key of s.buckets) form = reduceForm(form, { type: 'BUCKET', key });
  for (const day of s.weekdays) form = reduceForm(form, { type: 'DAY', day });
  const named = s.nameAr?.trim() ? s.nameAr : describeRule(ruleOfForm({ ...form, nameAr: 'x' })).slice(0, NAME_MAX);
  const checked = validateForm({ ...form, nameAr: named });
  if (!checked.ok) return checked;
  const assignment = s.userIds.length + s.roleIds.length > 0 ? { userIds: [...s.userIds], roleIds: [...s.roleIds] } : undefined;
  return { ok: true, value: { rule: checked.value, ...(assignment && { assignment }) } };
}

/** The sentence a saved rule says — null when the rule is not one the sentence can say (its own date, an event, a one-off…): it opens in the form instead. */
export function sentenceOfRule(rule: Rule, assignment?: { userIds: readonly string[]; roleIds: readonly string[] }): Sentence | null {
  const form = formOfRule(rule);
  const plain = form.timing === 'RECURRING' && !rule.filters && !rule.oneOff && rule.blend === 'REPLACE' && rule.then.length === 1 && Object.keys(rule.limits).length === 0 && !form.stack.none && form.stack.pieces.length === 0;
  return plain ? { userIds: [...(assignment?.userIds ?? [])], roleIds: [...(assignment?.roleIds ?? [])], buckets: form.buckets, from: form.from, to: form.to, weekdays: form.weekdays, nameAr: rule.nameAr } : null;
}

export interface TemplateOffer {
  key: RuleTemplate['key'];
  titleAr: string;
  /** The owner's own sentence. */
  sentenceAr: string;
  rule: Rule;
}

/**
 * The empty state's offers: the engine's templates, minus any that reach for something the registry does not wire yet («ولا شي ديكور»).
 * `input.id` is the rule's fresh id; sources come live from the orders.
 */
export function templateOffers(input: TemplateInput): TemplateOffer[] {
  return RULE_TEMPLATES.flatMap((t) => {
    const built = templateRule(t.key, input);
    if (!built.ok) return [];
    const form = formOfRule(built.value.rule);
    const wired = form.buckets.every((b) => WIRED.buckets.some((w) => w.key === b)) && form.stack.pieces.every((p) => WIRED.sortPieces.some((w) => w.key === p.piece));
    return wired ? [{ key: t.key, titleAr: t.titleAr, sentenceAr: t.sentenceAr, rule: built.value.rule }] : [];
  });
}
