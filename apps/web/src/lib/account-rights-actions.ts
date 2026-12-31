"use server";

import { redirect } from "next/navigation";
import { requireCurrentSession } from "@/lib/current-session";
import { AccountRightsError, deleteAccountForUser } from "@/lib/account-rights";
import { auth } from "@/lib/auth";

export type DeleteAccountActionState = {
  error: string | null;
  message?: string | null;
};

export async function requestAccountDeletionOtpAction(): Promise<DeleteAccountActionState> {
  const session = await requireCurrentSession();
  try {
    await auth.api.sendVerificationOTP({
      body: {
        email: session.user.email,
        type: "email-verification",
      },
    });
  } catch {
    return { error: "Impossible d’envoyer le code pour le moment." };
  }
  return {
    error: null,
    message: "Un code à 6 chiffres vient d’être envoyé.",
  };
}

export async function deleteAccountAction(
  _previous: DeleteAccountActionState,
  formData: FormData,
): Promise<DeleteAccountActionState> {
  const session = await requireCurrentSession();
  const confirmation = formData.get("confirmationEmail");
  const otp = formData.get("otp");
  if (typeof confirmation !== "string") {
    return { error: "Saisissez l’adresse e-mail du compte pour confirmer." };
  }
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp.trim())) {
    return { error: "Saisissez le code à 6 chiffres reçu par e-mail." };
  }

  try {
    await auth.api.checkVerificationOTP({
      body: {
        email: session.user.email,
        type: "email-verification",
        otp: otp.trim(),
      },
    });
  } catch {
    return { error: "Code invalide ou expiré. Demandez un nouveau code." };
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
