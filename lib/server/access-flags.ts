import "server-only";

import {
  canAdjustInventory,
  canDownloadBackups,
  canEditReports,
  isUserRole,
  type UserRole,
} from "@/lib/auth/roles";
import { requireOrgContext, type OrgContext } from "@/lib/server/org-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type AccessFlags = {
  ctx: OrgContext;
  role: UserRole | null;
  canAdjust: boolean;
  canDownloadBackups: boolean;
  canEditReports: boolean;
};

export async function loadAccessFlags(): Promise<AccessFlags> {
  const ctx = await requireOrgContext();
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("profiles")
    .select("role, can_adjust, can_download_backups")
    .eq("id", ctx.userId)
    .maybeSingle();
  const role = data?.role && isUserRole(data.role) ? data.role : null;
  return {
    ctx,
    role,
    canAdjust: canAdjustInventory(role, Boolean(data?.can_adjust)),
    canDownloadBackups: canDownloadBackups(
      role,
      Boolean(data?.can_download_backups)
    ),
    canEditReports: canEditReports(role),
  };
}

export async function assertCanAdjustInventory(): Promise<
  { ok: true } | { ok: false; message: string }
> {
  const access = await loadAccessFlags();
  if (!access.canAdjust) {
    return {
      ok: false,
      message:
        "Adjustments are locked. A manager or owner must authorize this cashier first.",
    };
  }
  return { ok: true };
}

export async function assertCanDownloadBackups(): Promise<void> {
  const access = await loadAccessFlags();
  if (!access.canDownloadBackups) {
    throw new Error(
      "Backup downloads stay with the owner until they grant that access."
    );
  }
}
