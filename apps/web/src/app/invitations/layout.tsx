import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default function InvitationLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
