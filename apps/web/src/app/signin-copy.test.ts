import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("sign-in and onboarding copy", () => {
  it("explains email-code login without changing the OTP flow", () => {
    const signIn = readFileSync(
      new URL("./sign-in/sign-in-client.tsx", import.meta.url),
      "utf8",
    );
    const onboarding = readFileSync(
      new URL("./onboarding/page.tsx", import.meta.url),
      "utf8",
    );
    expect(signIn).toContain("sendVerificationOtp");
    expect(signIn).toContain("emailOtp");
    expect(signIn).toContain("code à 6 chiffres");
    expect(signIn).not.toContain("OTP ·");
    expect(onboarding).toContain("ajouter l’adresse de votre site");
  });
});
