import { guardRoute } from '@/lib/page-guard';
import { deskLayoutFor } from '@/lib/shughli/screen-layout';
import { ConfirmationMineScreen } from '@/components/screens/ConfirmationMineScreen';

export default async function Page() {
  const { user } = await guardRoute('/confirmation/mine');
  // «شغلي» or «طلباتي»: decided here, on the server, for this person (`screen-layout.ts`); anything wrong is «طلباتي».
  return <ConfirmationMineScreen layout={deskLayoutFor(user)} />;
}
