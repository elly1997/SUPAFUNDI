"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { acceptStaffInviteAction } from "@/lib/actions/staff-invites";
import { signInWithPasswordClient } from "@/lib/auth/client-auth";

type Props = {
  token: string;
  fullName: string;
  roleLabel: string;
  outletName: string | null;
  tempUsername: string;
  expiresAt: string;
};

export function AcceptInviteForm({
  token,
  fullName,
  roleLabel,
  outletName,
  tempUsername,
  expiresAt,
}: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const expiresLabel = new Date(expiresAt).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const username = String(fd.get("username") ?? "");
    const password = String(fd.get("password") ?? "");
    const confirm = String(fd.get("confirm") ?? "");
    if (password !== confirm) {
      toast.error("Passwords do not match");
      return;
    }

    setLoading(true);
    try {
      const result = await acceptStaffInviteAction({ token, username, password });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      const signedIn = await signInWithPasswordClient(result.email, password);
      if (!signedIn.ok) {
        toast.success("Username and password saved. Sign in with them.");
        router.replace("/login?password_set=1");
        return;
      }
      toast.success("You're signed in");
      router.replace("/");
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={(e) => void onSubmit(e)}>
      <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
        <p className="font-medium">{fullName}</p>
        <p className="text-muted-foreground">
          {roleLabel}
          {outletName ? ` · ${outletName}` : ""}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Set your own username and password before {expiresLabel}. After that
          this link stops working.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="temp-username">Temporary username</Label>
        <Input id="temp-username" value={tempUsername} readOnly />
      </div>
      <div className="space-y-2">
        <Label htmlFor="username">Your username</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          required
          minLength={3}
          placeholder="e.g. amina or amina@email.com"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="new-password">Your password</Label>
        <Input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm-password">Confirm password</Label>
        <Input
          id="confirm-password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
        />
      </div>
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? "Saving…" : "Save and sign in"}
      </Button>
    </form>
  );
}
