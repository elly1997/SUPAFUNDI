import { AcceptInviteForm } from "@/components/auth/accept-invite-form";
import { previewStaffInvite } from "@/lib/auth/staff-invites";

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
};

export default async function JoinInvitePage({
  params,
}: {
  params: { token: string };
}) {
  const preview = await previewStaffInvite(params.token);

  return (
    <div className="rounded-xl p-8">
      <div className="mb-6 text-center">
        <h1 className="text-xl font-bold tracking-tight">Set up your login</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          This link is only for you. Choose a username and password you will
          remember.
        </p>
      </div>
      {preview.state === "ready" ? (
        <AcceptInviteForm
          token={params.token}
          fullName={preview.fullName}
          roleLabel={ROLE_LABEL[preview.role] ?? preview.role}
          outletName={preview.outletName}
          tempUsername={preview.tempUsername}
          expiresAt={preview.expiresAt}
        />
      ) : (
        <p className="text-center text-sm text-muted-foreground">
          {preview.state === "activated"
            ? "This login is already set up. Sign in with the username and password you chose."
            : preview.state === "expired"
              ? "This link has expired. Ask the owner to send a new one."
              : "This invite link is not valid."}
        </p>
      )}
    </div>
  );
}
