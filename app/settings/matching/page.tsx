import { MatchingSettings } from "@/components/settings/matching-settings";
import { requireSettingsManagePage } from "@/lib/auth/settings-page-guard";

export default async function SettingsMatchingPage() {
  await requireSettingsManagePage();
  return <MatchingSettings />;
}
