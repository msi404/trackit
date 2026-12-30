import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import sample from "@/fixtures/workspace.json";
import { workspaceSchema } from "@/types/workspace";
import { DashboardContext } from "../context";
import { TimeProvider } from "../Duration";
import { VisitSelection } from "./useVisitTimeline";
import { VisitTimeline } from "./VisitTimeline";

it("opens repeated visits separately and marks only the latest as current", async () => {
  const report = workspaceSchema.parse(sample)[0];
  const ticket = report.tickets.find((t) => t.key === "WEB-243")!;
  const user = userEvent.setup();
  const select = vi.fn();
  render(
    <DashboardContext
      value={{
        report,
        sample: true,
        editing: false,
        refreshing: false,
        missingComments: [],
        status: "",
        activityDate: (iso) => iso,
        setEditing: vi.fn(),
        open: vi.fn(),
        filter: vi.fn(),
      }}
    >
      <TimeProvider>
        <VisitSelection value={select}>
          <VisitTimeline
            id="link-0/timeline"
            data={{ ticket, asOf: report.asOf, visibleRows: 4 }}
          />
        </VisitSelection>
      </TimeProvider>
    </DashboardContext>,
  );
  const history = screen.getByRole("list", { name: "WEB-243 status history" });
  const rows = within(history).getAllByRole("button");
  expect(rows).toHaveLength(6);
  expect(
    screen.queryByRole("navigation", { name: "WEB-243 timeline pages" }),
  ).toBeNull();
  expect(rows[4]).toHaveTextContent("Clarification");
  expect(rows[3]).toHaveTextContent("In QA");
  expect(rows[5]).toHaveTextContent("In QA");
  expect(within(history).getByRole("button", { current: "step" })).toBe(
    rows[5],
  );
  await user.click(rows[3]);
  rows[5].focus();
  await user.keyboard("{Enter}");
  expect(
    select.mock.calls.map(([visit]) => [visit.ticket.key, visit.index]),
  ).toEqual([
    ["WEB-243", 3],
    ["WEB-243", 5],
  ]);
});
