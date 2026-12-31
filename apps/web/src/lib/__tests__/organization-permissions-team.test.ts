import { describe, expect, it } from "vitest";
import {
  canAssignOrganizationRole,
  canManageMembershipTarget,
} from "../organization-permissions";

describe("team permission boundaries", () => {
  it("lets owners assign any role and blocks members", () => {
    expect(canAssignOrganizationRole("owner", "owner")).toBe(true);
    expect(canAssignOrganizationRole("admin", "owner")).toBe(false);
    expect(canAssignOrganizationRole("admin", "member")).toBe(true);
    expect(canAssignOrganizationRole("member", "member")).toBe(false);
  });

  it("prevents admins from managing owners", () => {
    expect(canManageMembershipTarget("admin", "owner")).toBe(false);
    expect(canManageMembershipTarget("owner", "owner")).toBe(true);
    expect(canManageMembershipTarget("member", "member")).toBe(false);
  });
});
