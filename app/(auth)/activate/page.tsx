import { redirect } from "next/navigation";
import { getSessionProfile } from "@/lib/auth/session";
import { previewPendingInviteForUser } from "@/lib/auth/staff-invites";

export default async function ActivatePage() {
  const profile = await getSessionProfile();
  if (!profile) {
    redirect("/login");
  }
  if (!profile.mustChangeCredentials) {
    redirect("/");
  }
  const pending = await previewPendingInviteForUser(profile.userId);
  if (pending.token && pending.state === "ready") {
    redirect(`/join/${pending.token}`);
  }
  return (
    <div className="rounded-xl p-8 text-center">
      <h1 className="text-xl font-bold tracking-tight">Invite closed</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {pending.state === "expired"
          ? "The 24-hour link expired before a username and password were saved. Ask the owner for a new link."
          : "This login is not ready. Ask the owner to send a new invite."}
      </p>
    </div>
  );
}
