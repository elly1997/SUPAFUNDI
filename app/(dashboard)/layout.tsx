import { redirect } from "next/navigation";
import { SessionHydrator } from "@/components/auth/session-hydrator";
import { OrgSettingsHydrator } from "@/components/settings/org-settings-hydrator";
import { ConfigRequired } from "@/components/shared/config-required";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { getSessionProfile } from "@/lib/auth/session";
import { getPublicSupabaseEnv } from "@/lib/env/public";
import { getCachedOutlets } from "@/lib/server/cached-outlets";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!getPublicSupabaseEnv().ok) {
    return <ConfigRequired />;
  }

  const profile = await getSessionProfile();
  if (!profile) {
    redirect("/setup");
  }
  if (profile.mustChangeCredentials) {
    redirect("/activate");
  }

  const outlets = await getCachedOutlets(profile.organizationId);

  return (
    <SessionHydrator profile={profile} outlets={outlets}>
      <OrgSettingsHydrator>
        <DashboardShell outlets={outlets}>{children}</DashboardShell>
      </OrgSettingsHydrator>
    </SessionHydrator>
  );
}
