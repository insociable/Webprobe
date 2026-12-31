"use server";

import { redirect } from "next/navigation";
import { requireCurrentSession } from "@/lib/current-session";
import {
  acceptOrganizationInvitationByToken,
  OrganizationInvitationError,
} from "@/lib/organization-invitations";

export type AcceptInvitationState = {
  error: string | null;
};

export async function acceptInvitationTokenAction(
  _previous: AcceptInvitationState,
  formData: FormData,
): Promise<AcceptInvitationState> {
  void _previous;
  const session = await requireCurrentSession();
  const token = formData.get("jeton");
  if (typeof token !== "string" || !token.trim()) {
    return { error: "Cette invitation ne peut pas être acceptée." };
  }

  try {
    await acceptOrganizationInvitationByToken({
      userId: session.user.id,
      userEmail: session.user.email,
      token,
    });
  } catch (error) {
    if (
      error instanceof OrganizationInvitationError &&
      error.code === "rate-limited"
    ) {
      return { error: "Trop de tentatives. Réessayez dans quelques minutes." };
    }
    return { error: "Cette invitation ne peut pas être acceptée." };
  }

  redirect("/dashboard");
}
