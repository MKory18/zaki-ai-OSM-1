import { guardRoute, requireShellContext } from '@/lib/page-guard';
import { db } from '@/lib/db';
import { ConfirmationRulesScreen } from '@/components/screens/ConfirmationRulesScreen';
import { RulesEditorLoader } from '@/components/confirmation/rules-editor/shell/RulesEditorLoader';
import { rulesEditorOn } from '@/lib/confirmation-center/rules-engine/engine-switch';
import { readRuleFacts, ruleSummaryLines } from '@/lib/confirmation-rule-summary';

export default async function Page({ searchParams }: { searchParams: Promise<{ classic?: string }> }) {
  await guardRoute('/confirmation/rules');
  // The box at the top reads what the engine reads: the two switches, the selected country's work hours and this store's win-back bucket. A failed read is «off» (each reader says so for itself).
  const { companyId, store } = await requireShellContext();
  const country = await db.country.findUnique({ where: { id: store.country.id }, select: { workHoursStart: true, workHoursEnd: true } }).catch(() => null);
  const facts = await readRuleFacts(db, companyId, country ?? {}, store.id);
  const lines = ruleSummaryLines(facts);
  // The new editor (RE3a) takes this address over only when the store's «المحرر الجديد (تجريبي)» switch is ON (fails closed: any doubt is the old page), and `?classic=1` is the
  // way back to the old layout. The switch OFF is today's page, untouched.
  const classic = (await searchParams).classic === '1';
  if (!classic && (await rulesEditorOn(companyId, store.id))) return <RulesEditorLoader lines={lines} />;
  return <ConfirmationRulesScreen lines={lines} />;
}
