import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getHousehold, getMember } from "@/lib/auth/household";
import { currentSecretSlug } from "@/actions/household";
import { PageHeader } from "@/components/shared/page-header";
import { BackupCard } from "@/components/settings/backup-card";
import { IdentityCard } from "@/components/settings/identity-card";
import { ShareCard } from "@/components/settings/share-card";
import { Separator } from "@/components/ui/separator";

export default async function SettingsPage() {
  const household = await getHousehold();
  const member = await getMember();

  if (!household) redirect("/");
  if (!member) redirect("/welcome");

  const [slug, headerList] = await Promise.all([
    currentSecretSlug(),
    headers(),
  ]);

  if (!slug) redirect("/");

  const host = headerList.get("host") ?? "localhost:3000";
  const protocol = host.startsWith("localhost") ? "http" : "https";

  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
      <PageHeader title="הגדרות" subtitle={household.name} />

      <main className="space-y-6 px-4 pb-12">
        <ShareCard origin={`${protocol}://${host}`} initialSlug={slug} />
        <Separator />
        <IdentityCard householdName={household.name} memberName={member.name} />
        <Separator />
        <BackupCard />
      </main>
    </div>
  );
}
