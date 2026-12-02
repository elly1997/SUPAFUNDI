import "server-only";

import { randomBytes } from "crypto";
import { canAssignOwnerRole, canInviteUsers, isUserRole } from "@/lib/auth/roles";
import { getAppOrigin } from "@/lib/env/app-url";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const INVITE_HOURS = 24;
const STAFF_EMAIL_DOMAIN = "staff.supafundi.local";

export type InviteChannel = "whatsapp" | "email";
export type InviteRole = "owner" | "manager" | "cashier";

export type StaffInviteShare = {
  link: string;
  message: string;
  whatsappUrl: string | null;
  mailtoUrl: string | null;
  expiresAt: string;
  role: InviteRole;
  fullName: string;
  channel: InviteChannel;
  tempUsername: string;
};

export type InvitePreview =
  | {
      state: "ready";
      fullName: string;
      role: InviteRole;
      outletName: string | null;
      tempUsername: string;
      expiresAt: string;
    }
  | { state: "expired" }
  | { state: "activated" }
  | { state: "missing" };

const ROLE_TITLES: Record<InviteRole, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
};

function inviteRole(value: string): value is InviteRole {
  return value === "owner" || value === "manager" || value === "cashier";
}

function randomToken(): string {
  return randomBytes(24).toString("base64url");
}

function tempUsername(): string {
  return `user${randomBytes(3).toString("hex")}`;
}

function tempPassword(): string {
  return randomBytes(18).toString("base64url");
}

export function authEmailForUsername(username: string): string {
  const normalized = username.trim().toLowerCase();
  if (normalized.includes("@")) return normalized;
  return `${normalized}@${STAFF_EMAIL_DOMAIN}`;
}

export function normalizeLoginName(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateNewUsername(
  raw: string,
  tempName: string
): { ok: true; username: string } | { ok: false; message: string } {
  const username = normalizeLoginName(raw);
  if (username.length < 3 || username.length > 64) {
    return { ok: false, message: "Username must be 3–64 characters." };
  }
  if (username === tempName.trim().toLowerCase()) {
    return {
      ok: false,
      message: "Choose your own username. The temporary one cannot be kept.",
    };
  }
  if (username.includes("@")) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username)) {
      return { ok: false, message: "Enter a valid email or a short username." };
    }
    return { ok: true, username };
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(username)) {
    return {
      ok: false,
      message: "Use letters, numbers, dots, or dashes. No spaces.",
    };
  }
  return { ok: true, username };
}

function waNumber(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `255${digits.slice(1)}`;
  if (digits.length < 10) return null;
  return digits;
}

function shareMessage(input: {
  fullName: string;
  role: InviteRole;
  outletName: string | null;
  link: string;
  expiresAt: string;
}): string {
  const when = new Date(input.expiresAt).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const place = input.outletName ? ` at ${input.outletName}` : "";
  return [
    `SUPAFUNDI TRADERS`,
    `${input.fullName}, you are invited as ${ROLE_TITLES[input.role]}${place}.`,
    `Open this link and set your own username and password before ${when}.`,
    `The link stops working after 24 hours if you have not done that.`,
    input.link,
  ].join("\n");
}

async function buildShare(row: {
  token: string;
  full_name: string;
  role: string;
  channel: string;
  contact: string;
  expires_at: string;
  temp_username: string;
  outlet_id: string | null;
}): Promise<StaffInviteShare> {
  const origin = await getAppOrigin();
  const link = `${origin}/join/${row.token}`;
  const role = inviteRole(row.role) ? row.role : "cashier";
  const channel: InviteChannel = row.channel === "email" ? "email" : "whatsapp";
  let outletName: string | null = null;
  if (row.outlet_id) {
    const admin = createAdminSupabaseClient();
    const { data: outlet } = await admin
      .from("outlets")
      .select("name")
      .eq("id", row.outlet_id)
      .maybeSingle();
    outletName = outlet?.name ?? null;
  }
  const message = shareMessage({
    fullName: row.full_name,
    role,
    outletName,
    link,
    expiresAt: row.expires_at,
  });
  const wa = channel === "whatsapp" ? waNumber(row.contact) : null;
  const whatsappUrl = wa
    ? `https://wa.me/${wa}?text=${encodeURIComponent(message)}`
    : null;
  const mailtoUrl =
    channel === "email"
      ? `mailto:${encodeURIComponent(row.contact)}?subject=${encodeURIComponent(
          "SUPAFUNDI TRADERS login link"
        )}&body=${encodeURIComponent(message)}`
      : null;
  return {
    link,
    message,
    whatsappUrl,
    mailtoUrl,
    expiresAt: row.expires_at,
    role,
    fullName: row.full_name,
    channel,
    tempUsername: row.temp_username,
  };
}

async function requireOwner() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("You must be signed in.");
  const { data: profile } = await supabase
    .from("profiles")
    .select("organization_id, role")
    .eq("id", user.id)
    .maybeSingle();
  const role = profile?.role && isUserRole(profile.role) ? profile.role : null;
  if (!profile?.organization_id || !canInviteUsers(role)) {
    throw new Error("Only an owner can invite users.");
  }
  return { userId: user.id, organizationId: profile.organization_id, role };
}

export async function collapseInvite(inviteId: string): Promise<void> {
  const admin = createAdminSupabaseClient();
  const { data: invite } = await admin
    .from("staff_invites")
    .select("id, user_id, collapsed_at, activated_at")
    .eq("id", inviteId)
    .maybeSingle();
  if (!invite || invite.activated_at || invite.collapsed_at) return;
  if (invite.user_id) {
    await admin.auth.admin.updateUserById(invite.user_id, {
      ban_duration: "876000h",
    });
    await admin
      .from("profiles")
      .update({ is_active: false, must_change_credentials: true })
      .eq("id", invite.user_id);
  }
  await admin
    .from("staff_invites")
    .update({ collapsed_at: new Date().toISOString() })
    .eq("id", invite.id);
}

async function collapseIfExpired(invite: {
  id: string;
  expires_at: string;
  activated_at: string | null;
  collapsed_at: string | null;
}): Promise<boolean> {
  if (invite.activated_at) return false;
  if (invite.collapsed_at) return true;
  if (new Date(invite.expires_at).getTime() > Date.now()) return false;
  await collapseInvite(invite.id);
  return true;
}

export async function createStaffInvite(input: {
  fullName: string;
  role: InviteRole;
  outletId: string | null;
  channel: InviteChannel;
  contact: string;
}): Promise<{ ok: true; share: StaffInviteShare } | { ok: false; message: string }> {
  try {
    const owner = await requireOwner();
    if (input.role === "owner" && !canAssignOwnerRole(owner.role)) {
      return { ok: false, message: "Only an owner can invite another owner." };
    }
    const fullName = input.fullName.trim();
    if (fullName.length < 2) {
      return { ok: false, message: "Enter the person's name." };
    }
    const contact = input.contact.trim();
    if (input.channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
      return { ok: false, message: "Enter the email address to send the link to." };
    }
    if (input.channel === "whatsapp" && !waNumber(contact)) {
      return { ok: false, message: "Enter a WhatsApp number, for example 0712 000 000." };
    }
    if ((input.role === "manager" || input.role === "cashier") && !input.outletId) {
      return { ok: false, message: "Choose the outlet this person will work in." };
    }

    const admin = createAdminSupabaseClient();
    if (input.outletId) {
      const { data: outlet } = await admin
        .from("outlets")
        .select("id")
        .eq("id", input.outletId)
        .eq("organization_id", owner.organizationId)
        .maybeSingle();
      if (!outlet) return { ok: false, message: "That outlet is not in this business." };
    }

    const username = tempUsername();
    const email =
      input.channel === "email"
        ? contact.toLowerCase()
        : authEmailForUsername(username);
    const password = tempPassword();
    const expiresAt = new Date(Date.now() + INVITE_HOURS * 60 * 60 * 1000).toISOString();

    const { data: existing } = await admin
      .from("profiles")
      .select("id, must_change_credentials")
      .eq("organization_id", owner.organizationId)
      .eq("email", email)
      .maybeSingle();
    if (existing && !existing.must_change_credentials) {
      return {
        ok: false,
        message: "That email already has an active login. Edit the user instead of inviting again.",
      };
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
      app_metadata: { organization_id: owner.organizationId },
    });
    if (createErr || !created.user) {
      const msg = createErr?.message ?? "Could not create the login.";
      if (/already|registered|exists/i.test(msg)) {
        return {
          ok: false,
          message:
            "That email is already registered. If they never finished setup, use New link on their row.",
        };
      }
      return { ok: false, message: msg };
    }

    const { error: profileErr } = await admin.from("profiles").upsert(
      {
        id: created.user.id,
        organization_id: owner.organizationId,
        outlet_id: input.outletId,
        full_name: fullName,
        email,
        username,
        role: input.role,
        is_active: true,
        must_change_credentials: true,
        credentials_deadline: expiresAt,
        can_download_backups: false,
        can_adjust: false,
      },
      { onConflict: "id" }
    );
    if (profileErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return { ok: false, message: profileErr.message };
    }

    const token = randomToken();
    const { error: inviteErr } = await admin.from("staff_invites").insert({
      organization_id: owner.organizationId,
      outlet_id: input.outletId,
      user_id: created.user.id,
      role: input.role,
      full_name: fullName,
      channel: input.channel,
      contact,
      token,
      temp_username: username,
      expires_at: expiresAt,
      created_by: owner.userId,
    });
    if (inviteErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return { ok: false, message: inviteErr.message };
    }

    const share = await buildShare({
      token,
      full_name: fullName,
      role: input.role,
      channel: input.channel,
      contact,
      expires_at: expiresAt,
      temp_username: username,
      outlet_id: input.outletId,
    });
    return { ok: true, share };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : "Invite failed",
    };
  }
}

export async function reissueStaffInvite(
  userId: string
): Promise<{ ok: true; share: StaffInviteShare } | { ok: false; message: string }> {
  try {
    const owner = await requireOwner();
    const admin = createAdminSupabaseClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("id, full_name, email, role, outlet_id, must_change_credentials, organization_id")
      .eq("id", userId)
      .eq("organization_id", owner.organizationId)
      .maybeSingle();
    if (!profile) return { ok: false, message: "User not found." };
    if (!profile.must_change_credentials) {
      return {
        ok: false,
        message: "This person already set their username and password.",
      };
    }
    if (!inviteRole(profile.role)) {
      return { ok: false, message: "This role cannot be re-invited from here." };
    }

    const { data: previous } = await admin
      .from("staff_invites")
      .select("id, channel, contact, temp_username")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const expiresAt = new Date(Date.now() + INVITE_HOURS * 60 * 60 * 1000).toISOString();
    const token = randomToken();
    const username = previous?.temp_username ?? tempUsername();
    await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
    await admin
      .from("profiles")
      .update({
        is_active: true,
        must_change_credentials: true,
        credentials_deadline: expiresAt,
        username,
      })
      .eq("id", userId);

    if (previous) {
      await admin
        .from("staff_invites")
        .update({ collapsed_at: new Date().toISOString() })
        .eq("id", previous.id)
        .is("activated_at", null);
    }

    const channel: InviteChannel = previous?.channel === "email" ? "email" : "whatsapp";
    const contact = previous?.contact ?? profile.email ?? "";
    const { error } = await admin.from("staff_invites").insert({
      organization_id: owner.organizationId,
      outlet_id: profile.outlet_id,
      user_id: userId,
      role: profile.role,
      full_name: profile.full_name ?? "Staff",
      channel,
      contact,
      token,
      temp_username: username,
      expires_at: expiresAt,
      created_by: owner.userId,
    });
    if (error) return { ok: false, message: error.message };

    const share = await buildShare({
      token,
      full_name: profile.full_name ?? "Staff",
      role: profile.role,
      channel,
      contact,
      expires_at: expiresAt,
      temp_username: username,
      outlet_id: profile.outlet_id,
    });
    return { ok: true, share };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : "Could not create a new link",
    };
  }
}

export async function previewPendingInviteForUser(
  userId: string
): Promise<InvitePreview & { token: string | null }> {
  const admin = createAdminSupabaseClient();
  const { data: invite } = await admin
    .from("staff_invites")
    .select("token")
    .eq("user_id", userId)
    .is("activated_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!invite?.token) return { state: "missing", token: null };
  const preview = await previewStaffInvite(invite.token);
  return { ...preview, token: invite.token };
}

export async function previewStaffInvite(token: string): Promise<InvitePreview> {
  const admin = createAdminSupabaseClient();
  const { data: invite } = await admin
    .from("staff_invites")
    .select(
      "id, full_name, role, outlet_id, temp_username, expires_at, activated_at, collapsed_at"
    )
    .eq("token", token)
    .maybeSingle();
  if (!invite || !inviteRole(invite.role)) return { state: "missing" };
  if (invite.activated_at) return { state: "activated" };
  const expired = await collapseIfExpired(invite);
  if (expired || invite.collapsed_at) return { state: "expired" };

  let outletName: string | null = null;
  if (invite.outlet_id) {
    const { data: outlet } = await admin
      .from("outlets")
      .select("name")
      .eq("id", invite.outlet_id)
      .maybeSingle();
    outletName = outlet?.name ?? null;
  }
  return {
    state: "ready",
    fullName: invite.full_name,
    role: invite.role,
    outletName,
    tempUsername: invite.temp_username,
    expiresAt: invite.expires_at,
  };
}

export async function acceptStaffInvite(input: {
  token: string;
  username: string;
  password: string;
}): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
  const admin = createAdminSupabaseClient();
  const { data: invite } = await admin
    .from("staff_invites")
    .select(
      "id, user_id, organization_id, temp_username, expires_at, activated_at, collapsed_at"
    )
    .eq("token", input.token)
    .maybeSingle();
  if (!invite?.user_id) return { ok: false, message: "This invite link is not valid." };
  if (invite.activated_at) {
    return { ok: false, message: "This login is already set up. Sign in instead." };
  }
  const expired = await collapseIfExpired(invite);
  if (expired || invite.collapsed_at) {
    return {
      ok: false,
      message: "This link has expired. Ask the owner to send a new one.",
    };
  }

  const usernameCheck = validateNewUsername(input.username, invite.temp_username);
  if (!usernameCheck.ok) return usernameCheck;
  if (input.password.length < 8) {
    return { ok: false, message: "Password must be at least 8 characters." };
  }

  const email = authEmailForUsername(usernameCheck.username);
  const { data: clash } = await admin
    .from("profiles")
    .select("id")
    .eq("organization_id", invite.organization_id)
    .ilike("username", usernameCheck.username)
    .neq("id", invite.user_id)
    .maybeSingle();
  if (clash) return { ok: false, message: "That username is already taken." };

  const { error: authErr } = await admin.auth.admin.updateUserById(invite.user_id, {
    email,
    password: input.password,
    email_confirm: true,
    ban_duration: "none",
  });
  if (authErr) return { ok: false, message: authErr.message };

  const now = new Date().toISOString();
  const { error: profileErr } = await admin
    .from("profiles")
    .update({
      username: usernameCheck.username,
      email,
      must_change_credentials: false,
      credentials_deadline: null,
      is_active: true,
    })
    .eq("id", invite.user_id);
  if (profileErr) return { ok: false, message: profileErr.message };

  await admin
    .from("staff_invites")
    .update({ activated_at: now, collapsed_at: null })
    .eq("id", invite.id);

  return { ok: true, email };
}

export async function resolveLoginEmail(
  identifier: string
): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
  const raw = identifier.trim().toLowerCase();
  if (raw.length < 3) {
    return { ok: false, message: "Enter your username or email." };
  }
  const admin = createAdminSupabaseClient();
  const lookup = admin
    .from("profiles")
    .select("id, email, must_change_credentials, credentials_deadline, is_active");
  const { data: profile } = raw.includes("@")
    ? await lookup.eq("email", raw).maybeSingle()
    : await lookup.eq("username", raw).maybeSingle();
  if (!profile?.email) {
    return { ok: false, message: "Invalid username or password." };
  }
  if (
    profile.must_change_credentials &&
    profile.credentials_deadline &&
    new Date(profile.credentials_deadline).getTime() <= Date.now()
  ) {
    const { data: invite } = await admin
      .from("staff_invites")
      .select("id")
      .eq("user_id", profile.id)
      .is("activated_at", null)
      .is("collapsed_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (invite) await collapseInvite(invite.id);
    return {
      ok: false,
      message: "Your invite link expired before you set a username and password. Ask the owner for a new link.",
    };
  }
  if (profile.must_change_credentials) {
    return {
      ok: false,
      message: "Open the invite link from your owner and set your username and password first.",
    };
  }
  if (!profile.is_active) {
    return { ok: false, message: "This login is switched off. Ask the owner." };
  }
  return { ok: true, email: profile.email };
}
