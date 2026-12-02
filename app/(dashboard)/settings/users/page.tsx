export const dynamic = "force-dynamic";

import { UsersSettingsClient } from "@/components/settings/users-settings-client";
import { PageHeader } from "@/components/ui/page-header";

export default function UsersSettingsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Users"
        description="Owners invite managers and cashiers with a 24-hour WhatsApp or email link. They set their own username and password on first open."
      />
      <UsersSettingsClient />
    </div>
  );
}
