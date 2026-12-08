import { describe, expect, it } from "vitest";
import { importedEventsEmail } from "@/lib/emailTemplates";
import type { EventRow } from "@/lib/events";

// 0.5.15: one email per person for a calendar import, every item listed.
const event = (id: number, title: string, start: string): EventRow => ({
  id,
  title,
  description: "",
  type: "meeting",
  is_tentative: false,
  start_at: new Date(start),
  end_at: null,
  created_by: 1,
  created_by_username: "importer",
  created_at: new Date(start),
  assignee_id: null,
  assignee_username: null,
  status: "pending",
  attendees: [],
  requires_deliverable: false,
});

describe("importedEventsEmail", () => {
  it("lists every item once, grouped, earliest first, in one email", () => {
    const { subject, html } = importedEventsEmail("sara", [
      { event: event(2, "Later <meeting>", "2030-01-11T05:00:00Z"), change: "added" },
      { event: event(1, "Earlier meeting", "2030-01-10T05:00:00Z"), change: "added" },
      { event: event(3, "Moved meeting", "2030-01-12T05:00:00Z"), change: "updated" },
      { event: event(4, "Dropped meeting", "2030-01-13T05:00:00Z"), change: "removed" },
    ]);
    expect(subject).toBe("Calendar: 4 items from sara's import");
    expect(html).toContain("Added for you (2)");
    expect(html).toContain("Changed (1)");
    expect(html).toContain("You were taken off (1)");
    expect(html.indexOf("Earlier meeting")).toBeLessThan(html.indexOf("Later &lt;meeting&gt;"));
    expect(html).not.toContain("<meeting>");
  });

  it("leaves out sections with nothing in them", () => {
    const { subject, html } = importedEventsEmail("sara", [{ event: event(1, "Only one", "2030-01-10T05:00:00Z"), change: "added" }]);
    expect(subject).toBe("Calendar: 1 item from sara's import");
    expect(html).not.toContain("Changed (");
    expect(html).not.toContain("You were taken off");
  });
});
