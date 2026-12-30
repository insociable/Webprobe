"use server";

import { redirect } from "next/navigation";
import { requireCurrentSession } from "@/lib/current-session";
import { AccountRightsError, deleteAccountForUser } from "@/lib/account-rights";

export type DeleteAccountActionState = {
  error: string | null;
};

export async function deleteAccountAction(
  _previous: DeleteAccountActionState,
  formData: FormData,
): Promise<DeleteAccountActionState> {
  const session = await requireCurrentSession();
  const confirmation = formData.get("confirmationEmail");
  if (typeof confirmation !== "string") {
    return { error: "Saisissez l’adresse e-mail du compte pour confirmer." };
  }

  try {
    await deleteAccountForUser(session.user.id, confirmation);
  } catch (error) {
    if (error instanceof AccountRightsError) {
      if (error.code === "confirmation-mismatch") {
        return { error: "L’adresse e-mail ne correspond pas au compte." };
      }
      if (error.code === "shared-organization") {
        return {
          error:
            "Ce compte appartient à une organisation partagée. Retirez les autres membres avant de supprimer le compte.",
        };
      }
      if (error.code === "scan-active") {
        return {
          error:
            "Un scan est encore en cours. Attendez sa fin avant de supprimer le compte.",
        };
      }
    }
    console.error("Account deletion failed");
    return { error: "Impossible de supprimer le compte pour le moment." };
  }

  redirect("/sign-in");
}
