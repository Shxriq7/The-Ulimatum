import { describe, expect, it } from "vitest";
import { isInSendWindow, hourInTimezone } from "@/server/modules/schedule";

describe("send window", () => {
  it("uses the mailbox timezone", () => {
    // 2026-12-14 is a Monday. 06:00 UTC = 10:00 Dubai.
    expect(hourInTimezone(new Date("2026-12-14T06:00:00Z"), "Asia/Dubai")).toBe(10);
    expect(isInSendWindow(new Date("2026-12-14T06:00:00Z"), "Asia/Dubai", 9, 17)).toBe(true);
  });
  it("blocks outside hours", () => {
    expect(isInSendWindow(new Date("2026-12-14T14:00:00Z"), "Asia/Dubai", 9, 17)).toBe(false); // 18:00 Dubai
  });
  it("blocks weekends", () => {
    expect(isInSendWindow(new Date("2026-12-13T06:00:00Z"), "Asia/Dubai", 9, 17)).toBe(false); // Sunday
  });
});
