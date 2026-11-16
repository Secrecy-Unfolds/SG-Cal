import { describe, expect, it } from "vitest";
import { eventBadgeClass, eventTypeLabel } from "@/lib/eventDisplay";
import { ITEM_STATUS_BADGE_CLASS } from "@/lib/itemStatus";

const meeting = (status: "pending" | "cancelled", is_tentative = false) => ({
  type: "meeting" as const,
  is_tentative,
  start_at: "2026-11-20T09:00:00Z",
  end_at: null,
  status,
});

describe("a cancelled meeting stays on the calendar, tagged (0.4.82)", () => {
  it("is labelled Cancelled meeting", () => {
    expect(eventTypeLabel(meeting("cancelled"))).toBe("Cancelled meeting");
    expect(eventTypeLabel(meeting("cancelled", true))).toBe("Cancelled meeting");
    expect(eventTypeLabel(meeting("pending"))).toBe("Meeting");
  });

  it("gets the greyed-out Cancelled badge", () => {
    expect(eventBadgeClass(meeting("cancelled"))).toBe(ITEM_STATUS_BADGE_CLASS.cancelled);
  });
});
