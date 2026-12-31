import { legalPagesEnabled } from "../../lib/legal-pages";
import { SignInClient } from "./sign-in-client";

export const dynamic = "force-dynamic";

export default function SignInPage() {
  return <SignInClient legalPagesEnabled={legalPagesEnabled()} />;
}
