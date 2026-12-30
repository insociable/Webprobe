#!/usr/bin/env node
// GHSA-vfj7-8cjw-p6xm was withdrawn on 2026-10-23. Keep the production
// graph guard without requiring an obsolete OSV waiver.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

assert.doesNotMatch(readFileSync("osv-scanner.toml", "utf8"), /IgnoredVulns/i);
const projects = JSON.parse(
  execFileSync("pnpm", ["-r", "list", "--prod", "--json", "--depth", "30"], {
    maxBuffer: 64 * 1024 * 1024,
    encoding: "utf8",
    timeout: 90_000,
  }),
);
assert.equal(projects.length, 6, "Review the workspace list");
function visit(node) {
  for (const kind of ["dependencies", "optionalDependencies"]) {
    for (const [name, pkg] of Object.entries(node[kind] ?? {})) {
      assert.notEqual(
        name,
        "braces",
        "Unexpected runtime dependency on braces",
      );
      visit(pkg);
    }
  }
}
projects.forEach(visit);
console.log("Production dependency graphs checked, no OSV waiver.");
