import { expect, it } from "vitest";
import { safePath } from "@/lib/safe-path";

it("only redirects to paths on this site after sign-in", () => {
  expect(safePath("/portal/profile?x=1")).toBe("/portal/profile?x=1");
  for (const bad of ["//evil.com", "/\\evil.com", "/\t/evil.com", "https://evil.com", "", null]) expect(safePath(bad)).toBeNull();
});
