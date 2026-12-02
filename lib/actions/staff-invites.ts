"use server";

import { revalidatePath } from "next/cache";
import {
  acceptStaffInvite,
  createStaffInvite,
  reissueStaffInvite,
  resolveLoginEmail,
  type InviteChannel,
  type InviteRole,
  type StaffInviteShare,
} from "@/lib/auth/staff-invites";

export type { StaffInviteShare };

export async function createStaffInviteAction(input: {
  fullName: string;
  role: InviteRole;
  outletId: string | null;
  channel: InviteChannel;
  contact: string;
}): Promise<{ ok: true; share: StaffInviteShare } | { ok: false; message: string }> {
  const result = await createStaffInvite(input);
  if (result.ok) {
    revalidatePath("/settings/users");
  }
  return result;
}

export async function reissueStaffInviteAction(
  userId: string
): Promise<{ ok: true; share: StaffInviteShare } | { ok: false; message: string }> {
  const result = await reissueStaffInvite(userId);
  if (result.ok) {
    revalidatePath("/settings/users");
  }
  return result;
}

export async function acceptStaffInviteAction(input: {
  token: string;
  username: string;
  password: string;
}): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
  return acceptStaffInvite(input);
}

export async function resolveLoginEmailAction(
  identifier: string
): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
  return resolveLoginEmail(identifier);
}
