"use server";

import { redirect } from "next/navigation";
import { requireCurrentSession } from "@/lib/current-session";
import { AccountRightsError, deleteAccountForUser } from "@/lib/account-rights";
import {
  AccountDeletionOtpError,
  consumeAccountDeletionOtp,
  invalidateAccountDeletionOtp,
  sendAccountDeletionOtp,
} from "@/lib/account-deletion-otp";
import {
  isProtectedOwnerAccount,
  logMissingHostedOwnerIdentity,
} from "@/lib/owner-account-guard";
import { getUserMemberships } from "@/lib/membership-context";

export type DeleteAccountActionState = {
  error: string | null;
  message?: string | null;
};

export async function requestAccountDeletionOtpAction(): Promise<DeleteAccountActionState> {
  const session = await requireCurrentSession();
  logMissingHostedOwnerIdentity();
  const memberships = await getUserMemberships(session.user.id);
  if (
    isProtectedOwnerAccount(
      session.user.id,
      memberships.map((membership) => membership.organizationId),
    )
  ) {
    return {
      error: "Le compte propriétaire du service ne peut pas être supprimé.",
    };
  }

  try {
    await sendAccountDeletionOtp({
      userId: session.user.id,
      email: session.user.email,
    });
  } catch (error) {
    if (error instanceof AccountDeletionOtpError) {
      if (error.code === "rate-limited") {
        return {
          error: "Trop de demandes de code. Réessayez dans quelques minutes.",
        };
      }
    }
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
    await consumeAccountDeletionOtp({
      userId: session.user.id,
      otp: otp.trim(),
    });
  } catch (error) {
    if (
      error instanceof AccountDeletionOtpError &&
      error.code === "rate-limited"
    ) {
      return {
        error: "Trop de tentatives. Demandez un nouveau code plus tard.",
      };
    }
    return { error: "Code invalide ou expiré. Demandez un nouveau code." };
  }

  try {
    await deleteAccountForUser(session.user.id, confirmation);
  } catch (error) {
    await invalidateAccountDeletionOtp(session.user.id);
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
      if (error.code === "owner-protected") {
        return {
          error: "Le compte propriétaire du service ne peut pas être supprimé.",
        };
      }
      if (error.code === "not-organization-owner") {
        return {
          error:
            "Seul le propriétaire de l’organisation peut supprimer le compte.",
        };
      }
    }
    console.error("Account deletion failed");
    return { error: "Impossible de supprimer le compte pour le moment." };
  }

  redirect("/sign-in");
}
