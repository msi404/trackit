import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRouter } from "@/router";
import * as planning from "@/services/planning";
import * as stories from "@/services/story";

async function renderWorkspace(path = "/") {
  const user = userEvent.setup();
  const history = createMemoryHistory({ initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={makeRouter(history)} />
    </QueryClientProvider>,
  );
  await screen.findByText("WEB-248");
  return user;
}

async function chooseMenuItem(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
) {
  await user.click(screen.getByRole("button", { name: label }));
  await user.click(
    await screen.findByRole("menuitemradio", {
      name: (name) => name.startsWith(option),
    }),
  );
}

describe("Sample workspace", () => {
  afterEach(() => {
    localStorage.removeItem("trackit.sidebar");
    localStorage.removeItem("trackit.timeUnit");
    localStorage.removeItem("trackit.localAi");
  });

  it("blocks direct story links until opt-in and leaves the planner when disabled", async () => {
    const models = vi.spyOn(stories, "storyModels").mockResolvedValue([]);
    const list = vi.spyOn(planning, "listStories").mockResolvedValue([]);
    try {
      const user = await renderWorkspace("/stories");
      const pageLink = () =>
        screen.queryByRole("link", { name: "User stories" });
      expect(pageLink()).toBeNull();
      expect(models).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
      const toggle = async () => {
        await user.click(screen.getByRole("button", { name: "Settings" }));
        const option = await screen.findByRole("checkbox", {
          name: "Enable local AI",
        });
        await user.click(option);
        await waitFor(() => expect(option).toBeEnabled());
        await user.keyboard("{Escape}");
      };
      await toggle();
      expect(localStorage.getItem("trackit.localAi")).toBe("on");
      await user.click(
        await screen.findByRole("link", { name: "User stories" }),
      );
      expect(
        await screen.findByText("No stories in this selection"),
      ).toBeVisible();
      expect(models).toHaveBeenCalledOnce();
      expect(list).toHaveBeenCalledOnce();
      await toggle();
      expect(await screen.findByText("WEB-248")).toBeVisible();
      expect(pageLink()).toBeNull();
      expect(localStorage.getItem("trackit.localAi")).toBe("off");
      expect(models).toHaveBeenCalledOnce();
      expect(list).toHaveBeenCalledOnce();
    } finally {
      models.mockRestore();
      list.mockRestore();
    }
  }, 15000);

  it("opens Overview reports by keyboard and switches between charts and ticket lists", async () => {
    const user = await renderWorkspace();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Time in status" }),
    ).toBeVisible();
    const nav = within(
      await screen.findByRole("navigation", { name: "Available reports" }),
    );
    expect(
      screen.getByRole("heading", { name: "Burndown chart" }),
    ).toBeVisible();
    const full = screen.getByRole("checkbox", { name: "Show full sprint" });
    await user.click(full);
    expect(full).toBeChecked();
    nav.getByText("Control chart").closest("button")?.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText(/Mean cycle time/)).toBeVisible();
    expect(screen.getByText(/Standard deviation/)).toBeVisible();
    await user.click(nav.getByText("Aging WIP report"));
    const aging = screen.getByRole("table", { name: "Aging work" });
    expect(aging).toBeVisible();
    for (const row of within(aging).getAllByRole("row").slice(1)) {
      expect(
        within(row).getAllByRole("cell")[1].querySelector("svg"),
      ).toBeInTheDocument();
    }
    expect(screen.getByText("Total work age")).toBeVisible();
    expect(screen.getByText("Time in current status")).toBeVisible();
    expect(screen.getByText("6 low")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Show thresholds" }));
    expect(
      screen.getByRole("table", { name: "Risk thresholds" }),
    ).toBeVisible();
    expect(screen.getByText("In Progress / In development")).toBeVisible();
    expect(screen.getByText("Code review / Progress review")).toBeVisible();
    await user.click(nav.getByText("Velocity chart"));
    expect(screen.getByText(/4 of 9 points completed/)).toBeVisible();
    await user.click(nav.getByText("Sprint report"));
    expect(screen.getByText("2 completed")).toBeVisible();
  });

  it("shows scope additions, opens a ticket by keyboard and resets counts on sprint change", async () => {
    const user = await renderWorkspace();
    await user.click(await screen.findByText("Scope chart"));
    const chart = within(
      await screen.findByRole("region", { name: "Scope chart" }),
    );
    expect(chart.getByText("8 added")).toBeVisible();
    expect(chart.getByText("Actual additions")).toBeVisible();
    expect(chart.getByText("Ideal scope")).toBeVisible();
    const full = chart.getByRole("checkbox", { name: "Show full sprint" });
    await user.click(full);
    expect(full).toBeChecked();
    await user.click(chart.getByRole("button", { name: "Show additions" }));
    const table = within(
      chart.getByRole("table", { name: "Sprint additions" }),
    );
    expect(table.getAllByText("Task")).toHaveLength(2);
    expect(table.getByText("User Story")).toBeVisible();
    expect(table.getAllByText("Sub-task")).toHaveLength(5);
    const key = table.getByRole("button", { name: "WEB-239" });
    key.focus();
    await user.keyboard("{Enter}");
    expect(
      within(await screen.findByRole("dialog")).getByText(
        "Add CSV export to reports",
      ),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(key).toHaveFocus());
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(await screen.findByText("2 added")).toBeVisible();
    expect(screen.queryByText("8 added")).toBeNull();
  });

  it("opens the matching ticket from Control chart keys and keyboard-accessible points", async () => {
    const user = await renderWorkspace();
    await user.click(await screen.findByText("Control chart"));
    const chart = within(
      await screen.findByRole("region", { name: "Control chart" }),
    );
    await user.click(await chart.findByText("WEB-232"));
    expect(
      within(await screen.findByRole("dialog")).getByText(
        "Add profile photo upload",
      ),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const point = await chart.findByRole("button", { name: /Open WEB-229/ });
    point.focus();
    await user.keyboard("{Enter}");
    expect(
      within(await screen.findByRole("dialog")).getByText(
        "Refresh empty search results",
      ),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(point).toHaveFocus());
  });

  it("opens a filtered ticket list without charts and returns to Overview", async () => {
    const user = await renderWorkspace();
    const sidebar = within(
      screen.getByRole("navigation", { name: "Workspace" }),
    );
    expect(sidebar.queryByRole("link", { name: "Linked work" })).toBeNull();
    expect(sidebar.queryByRole("link", { name: "About" })).toBeNull();
    expect(
      within(screen.getByRole("banner")).getByRole("link", { name: "About" }),
    ).toBeVisible();
    expect(sidebar.queryByRole("link", { name: "Dashboard" })).toBeNull();
    expect(sidebar.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await user.click(screen.getByRole("button", { name: "Expand sidebar" }));
    const overview = sidebar.getByRole("link", { name: "Overview" });
    const pendingFilter = sidebar.getByRole("button", { name: /^Pending 2/ });
    expect(sidebar.getByRole("link", { current: "page" })).toBe(overview);
    pendingFilter.focus();
    expect(pendingFilter).toHaveFocus();
    expect(overview).toHaveAttribute("aria-current", "page");
    await user.keyboard("{Enter}");
    expect(pendingFilter).toHaveFocus();
    await waitFor(() =>
      expect(pendingFilter).toHaveAttribute("aria-current", "page"),
    );
    expect(overview).not.toHaveAttribute("aria-current");
    const table = within(screen.getByRole("table"));
    expect(table.getAllByRole("row")).toHaveLength(3);
    expect(
      screen.queryByRole("heading", { name: "Time in status" }),
    ).toBeNull();
    expect(
      screen.queryByRole("navigation", { name: "Available reports" }),
    ).toBeNull();
    await user.click(overview);
    await user.click(await screen.findByRole("link", { name: "Review" }));
    await screen.findByRole("button", { name: "Filter by Pending reason" });
    await chooseMenuItem(user, "Filter by Pending reason", "Clarification");
    const pending = within(
      await screen.findByRole("region", { name: "Pending review tickets" }),
    );
    expect(
      pending.getAllByRole("article", { name: /Pending history for/ }),
    ).toHaveLength(2);
    expect(pending.queryByText("WEB-236")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Show all reasons" }));
    expect(await screen.findByText("WEB-236")).toBeVisible();
  });

  it("marks today in the Jira time zone and clears it after local midnight", async () => {
    const now = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse("2026-12-22T21:30:00Z"));
    try {
      const user = await renderWorkspace();
      await user.click(screen.getByRole("link", { name: "Worklog" }));
      expect(await screen.findByText("Today")).toBeVisible();
      expect(screen.getByText(/Wed, Dec 23, 2026/)).toHaveAttribute(
        "aria-current",
        "date",
      );
      expect(screen.getByText(/Tue, Dec 22, 2026/)).not.toHaveAttribute(
        "aria-current",
      );
      now.mockReturnValue(Date.parse("2026-12-23T21:00:00Z"));
      fireEvent.focus(window);
      await waitFor(() => expect(screen.queryByText("Today")).toBeNull());
    } finally {
      now.mockRestore();
    }
  });

  it("distinguishes work start, logging and edit times and drills into ticket totals", async () => {
    const user = await renderWorkspace();
    await user.click(screen.getByRole("link", { name: "Worklog" }));
    const entries = () =>
      screen.getByRole("table", { name: "Worklog entries" });
    expect(await screen.findByText("8h 45m")).toBeVisible();
    expect(
      screen.getByRole("tab", { name: "By day", selected: true }),
    ).toBeVisible();
    expect(
      screen.getByRole("progressbar", {
        name: /Dec 22.*2h logged against 7h daily target/,
      }),
    ).toHaveAttribute("aria-valuenow", String(2 / 7));
    expect(screen.getByText("15m left")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Entries" }));
    expect(within(entries()).getAllByRole("row")).toHaveLength(8);
    await chooseMenuItem(user, "Sort worklogs", "Longest first");
    expect(within(entries()).getAllByRole("row")[2]).toHaveTextContent("#104");
    await user.type(
      screen.getByRole("searchbox", { name: "Search worklogs" }),
      "#104",
    );
    const rows = within(entries()).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("9:15:00 AM");
    expect(rows[1]).toHaveTextContent("11:21:19 AM");
    expect(rows[1]).toHaveTextContent(/Updated.*12:03:20 PM/);
    await user.click(screen.getByRole("tab", { name: "By day" }));
    await user.click(
      screen.getByRole("button", { name: /Dec 22, 2026 worklog entries/ }),
    );
    const previousDay = within(entries()).getAllByRole("row");
    expect(previousDay).toHaveLength(3);
    expect(previousDay[1]).toHaveTextContent(/Dec 22.*Dec 23.*#102/);
    await user.click(screen.getByRole("tab", { name: "By ticket" }));
    expect(screen.getByText("Jira total / original estimate")).toBeVisible();
    expect(screen.getByText("Your time")).toBeVisible();
    expect(
      screen.getByRole("progressbar", {
        name: /WEB-246.*4h original estimate/,
      }),
    ).toHaveAttribute("aria-valuenow", "0.9375");
    expect(
      screen.getByRole("progressbar", {
        name: /WEB-236.*1h 40m logged by all contributors against 1h 30m original estimate/,
      }),
    ).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByText("1h 30m")).toBeVisible();
    expect(screen.getByText("10m over")).toBeVisible();
    expect(screen.getByText("8h 45m")).toBeVisible();
    expect(screen.getByText("Original estimate unavailable")).toBeVisible();
    expect(screen.queryByRole("progressbar", { name: /WEB-243/ })).toBeNull();
    screen.getByRole("button", { name: "WEB-246 worklog entries" }).focus();
    await user.keyboard("{Enter}");
    expect(within(entries()).getAllByRole("row")).toHaveLength(3);
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(await screen.findByText("2h 30m")).toBeVisible();
    expect(screen.queryByText("WEB-246")).toBeNull();
  });

  it("shows personal sprint insights and switches the progress and burndown with the saved sprint", async () => {
    const user = await renderWorkspace();
    await user.click(await screen.findByText("Sprint report"));
    await screen.findByText("25% done");
    expect(screen.queryByRole("tab", { name: "Sprint insights" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    const panel = within(screen.getByRole("main"));
    expect(panel.getByText("25% done")).toBeVisible();
    expect(panel.getByText("4 points done, 12 to go")).toBeVisible();
    expect(panel.getByText("Flagged")).toBeVisible();
    expect(panel.getByText("84.62% of planned time elapsed")).toBeVisible();
    expect(panel.getByText("Planned end")).toBeVisible();
    expect(panel.getByText(/2 of 8 tickets done/)).toBeVisible();
    expect(panel.getByText("Remaining work")).toBeVisible();
    expect(panel.getByText("4h 15m")).toBeVisible();
    expect(panel.getAllByRole("row")).toHaveLength(3);
    expect(panel.queryByRole("tab")).toBeNull();
    await chooseMenuItem(user, "Sprint ticket filter", "Remaining");
    expect(panel.getByRole("table", { name: "Remaining" })).toBeVisible();
    expect(panel.getAllByRole("row")).toHaveLength(7);
    await chooseMenuItem(user, "Sprint ticket filter", "All tickets");
    expect(panel.getAllByRole("row")).toHaveLength(9);
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(await screen.findByText("100% done")).toBeVisible();
    expect(screen.getByText("4 points done, 0 to go")).toBeVisible();
    const closed = within(screen.getByRole("main"));
    expect(closed.getByText("Historical flags unavailable.")).toBeVisible();
    expect(closed.queryByText("WEB-248")).toBeNull();
    expect(closed.getByText("WEB-222")).toBeVisible();
    await chooseMenuItem(user, "Sprint ticket filter", "Needs attention");
    expect(closed.getByText(/No matching tickets/)).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Overview" }));
    expect(
      await screen.findByRole("button", { name: "View WEB-222" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Sprint" })).toHaveTextContent(
      "Sprint 23",
    );
  });

  it("keeps sprint ticket pagination separate by filter and resets it for another scope", async () => {
    const user = await renderWorkspace();
    await user.click(await screen.findByText("Sprint report"));
    await screen.findByRole("button", { name: "Sprint ticket filter" });
    await chooseMenuItem(user, "Sprint ticket filter", "All tickets");
    await chooseMenuItem(user, "Tickets per page", "5 per page");
    await user.click(screen.getByRole("button", { name: "Next Page" }));
    expect(screen.getByText("6–8 of 8 tickets")).toBeVisible();
    expect(screen.getAllByRole("row")).toHaveLength(4);
    await chooseMenuItem(user, "Sprint ticket filter", "Remaining");
    expect(screen.getByText("1–6 of 6 tickets")).toBeVisible();
    await chooseMenuItem(user, "Sprint ticket filter", "All tickets");
    expect(screen.getByText("6–8 of 8 tickets")).toBeVisible();
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(await screen.findByText("1–2 of 2 tickets")).toBeVisible();
  });

  it("opens a ticket history from sprint insights using the keyboard", async () => {
    const user = await renderWorkspace();
    await user.click(await screen.findByText("Sprint report"));
    const ticket = await screen.findByRole("button", { name: /WEB-248/ });
    expect(within(ticket).getByRole("img", { name: "Subtask" })).toBeVisible();
    ticket.focus();
    await user.keyboard("{Enter}");
    expect(
      await screen.findByRole("list", { name: "Status history" }),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(ticket).toHaveFocus());
    expect(
      screen.getByRole("button", { name: "Sprint ticket filter" }),
    ).toHaveTextContent("Needs attention (2)");
  });

  it("explains when a comment reaches the local model and when analysis is skipped", async () => {
    const user = await renderWorkspace();
    await user.click(screen.getByRole("link", { name: "About" }));
    await screen.findByRole("heading", { name: "About Trackit" });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("2 cited · 3 reviewed")).toBeVisible();
    const chooseExample = async (name: string) => {
      await user.click(
        screen.getByRole("combobox", { name: "Example scenario" }),
      );
      await user.click(await screen.findByRole("option", { name }));
    };
    await chooseExample("No visit to Pending");
    expect(screen.getByText("Model skipped")).toBeVisible();
    expect(screen.getByText("No comments analyzed")).toBeVisible();
    await chooseExample("An indirect failure");
    expect(screen.getByText("Built-in model · Similar wording")).toBeVisible();
    expect(screen.getByText("1 cited · 1 reviewed")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Pending reasons" }));
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByText("Answered")).toBeVisible();
    expect(panel.getByText("Resolved")).toBeVisible();
    for (const reason of [
      "Bug",
      "Clarification",
      "Business question",
      "Dependency blocker",
      "Test environment",
      "Missing access",
      "Missing test data",
      "Deployment delay",
      "Accidental move",
      "Uncategorized",
    ]) {
      expect(panel.getByText(reason)).toBeVisible();
    }
    await user.keyboard("{ArrowRight}");
    expect(await screen.findByText("Potion Base 8M")).toBeVisible();
    expect(screen.getByText("Local AI off")).toBeVisible();
    expect(screen.getByText("Enable local AI")).toBeVisible();
    await user.click(screen.getByText("More about the technology"));
    expect(screen.getByText("Operations research")).toBeVisible();
  });

  it("shows the active AI setting and lets readers practice one return exclusion offline", async () => {
    localStorage.setItem("trackit.localAi", "on");
    const models = vi.spyOn(stories, "storyModels").mockResolvedValue([]);
    try {
      const user = await renderWorkspace();
      await user.click(screen.getByRole("link", { name: "About" }));
      await user.click(await screen.findByRole("tab", { name: "Local AI" }));
      expect(screen.getByText("Local AI on")).toBeVisible();
      expect(models).not.toHaveBeenCalled();
      await user.click(screen.getByRole("tab", { name: "KPI Center" }));
      const example = within(
        screen.getByRole("region", { name: "One ticket, two returns" }),
      );
      expect(example.getByRole("status")).toHaveTextContent(
        "1 code review return · 1 QA return",
      );
      await user.click(
        example.getByRole("button", { name: "Exclude from Quality" }),
      );
      expect(example.getByRole("status")).toHaveTextContent(
        "0 code review returns · 1 QA return",
      );
      expect(example.getByText("Excluded by you")).toBeVisible();
      await user.click(
        example.getByRole("button", { name: "Restore to Quality" }),
      );
      expect(example.queryByText("Excluded by you")).not.toBeInTheDocument();
      expect(example.getByRole("status")).toHaveTextContent(
        "1 code review return · 1 QA return",
      );
    } finally {
      models.mockRestore();
    }
  });

  it("keeps the example conversion independent of Overview and its status filter", async () => {
    const user = await renderWorkspace();
    await chooseMenuItem(user, "Filter by current status", "Pending");
    await user.click(screen.getByRole("link", { name: "About" }));
    await user.click(await screen.findByRole("tab", { name: "Time & scope" }));
    expect(screen.getByText("65h")).toBeVisible();
    await chooseMenuItem(user, "Example time unit", "Days");
    expect(screen.getByText("2.71d")).toBeVisible();
    await chooseMenuItem(user, "Example time unit", "Precise");
    expect(screen.getByText("2d and 17h")).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Overview" }));
    expect(await screen.findByText("4.58d")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Filter by current status" }),
    ).toHaveTextContent("Pending");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(
      3,
    );
  });

  it("previews time without filtering and combines chart filters with current status", async () => {
    const user = await renderWorkspace();
    const table = within(screen.getByRole("table"));
    const qa = screen.getByRole("button", { name: /^In QA / });
    await user.hover(qa);
    expect(screen.getByText(/9.8% of total time/)).toBeVisible();
    expect(table.getAllByRole("row")).toHaveLength(9);
    await user.click(qa);
    expect(qa).toHaveAttribute("aria-pressed", "true");
    expect(table.getAllByRole("row")).toHaveLength(6);
    expect(table.getByText("WEB-229")).toBeVisible();
    const clarification = screen.getByRole("button", {
      name: /^Clarification/,
    });
    await user.hover(clarification);
    expect(screen.getByText("50%")).toBeVisible();
    await user.click(clarification);
    expect(table.getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("4.58d")).toBeVisible();
    await chooseMenuItem(user, "Filter by current status", "Done");
    expect(table.getAllByRole("row")).toHaveLength(2);
    expect(table.getByText("WEB-232")).toBeVisible();
    await user.click(
      screen.getByRole("button", {
        name: "Remove reason filter Clarification",
      }),
    );
    expect(table.getAllByRole("row")).toHaveLength(3);
    await user.click(qa);
    expect(screen.queryByText("Active filters")).toBeNull();
  });

  it("filters with the keyboard and clears chart selections on reset or sprint change", async () => {
    const user = await renderWorkspace();
    const bug = screen.getByRole("button", { name: /^Bug/ });
    bug.focus();
    await user.keyboard("{Enter}");
    expect(bug).toHaveAttribute("aria-pressed", "true");
    await user.type(screen.getByRole("searchbox"), "WEB-248");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(bug).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("WEB-248")).toBeVisible();
    await user.click(bug);
    expect(
      screen.getByRole("status", { name: "Sprint status" }),
    ).toHaveTextContent("Active");
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(
      screen.getByRole("status", { name: "Sprint status" }),
    ).toHaveTextContent("Closed");
    expect(screen.queryByText("Active filters")).toBeNull();
    expect(await screen.findByText("WEB-222")).toBeVisible();
  });

  it("uses the selected units across views and preserves table state", async () => {
    const user = await renderWorkspace();
    expect(screen.getByText("4.58d")).toHaveAttribute(
      "aria-description",
      "110h",
    );
    await chooseMenuItem(user, "Time unit", "Hours");
    expect(screen.getByText("110h")).toBeVisible();
    await chooseMenuItem(user, "Time unit", "Precise");
    expect(screen.getByText("4d and 14h")).toHaveAttribute(
      "aria-description",
      "110h",
    );
    expect(localStorage.getItem("trackit.timeUnit")).toBe("Precise");
    await user.type(screen.getByRole("searchbox"), "WEB-248");
    await user.click(screen.getByRole("button", { name: "Total time" }));
    await chooseMenuItem(user, "Time unit", "Days");
    const table = within(screen.getByRole("table"));
    expect(table.getAllByRole("row")).toHaveLength(2);
    expect(
      table.getByRole("columnheader", { name: "Total time" }),
    ).toHaveAttribute("aria-sort", "descending");
    expect(table.getByText("0.81d")).toHaveAttribute(
      "aria-description",
      "19h 30m",
    );
    await user.click(table.getByText("WEB-248"));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("button", { name: "Node view" })).toBeVisible();
    expect(dialog.getByText("0.81d")).toBeVisible();
    expect(
      within(dialog.getByRole("list", { name: "Status history" })).getByText(
        "0.18d",
      ),
    ).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Close ticket" }));
    await chooseMenuItem(user, "Time unit", "Weeks");
    expect(screen.getByText("0.65wk")).toBeVisible();
    await chooseMenuItem(user, "Time unit", "Months");
    expect(screen.getByText("0.15mo")).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Pending review" }));
    await screen.findByRole("region", { name: "Pending review tickets" });
    expect(screen.getByText("WEB-248")).toBeVisible();
    expect(screen.queryByText("@Maya Chen")).toBeNull();
    const firstVisit = screen.getByRole("button", { name: /^WEB-236 ·/ });
    firstVisit.focus();
    await user.keyboard("{Enter}");
    expect(firstVisit).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
    const mention = screen.getByText("@Maya Chen");
    expect(mention.closest("mark")).toBeVisible();
    expect(mention.closest("article")).toHaveAttribute("data-reply");
    expect(firstVisit).toHaveFocus();
    const nextVisit = screen.getByRole("button", { name: /^WEB-248 ·/ });
    nextVisit.focus();
    await user.keyboard("{Enter}");
    expect(firstVisit).toHaveAttribute("aria-expanded", "false");
    expect(nextVisit).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByText("@Maya Chen")).toBeNull();
    expect(nextVisit).toHaveFocus();
    expect(screen.getByRole("button", { name: "Time unit" })).toHaveTextContent(
      "Months",
    );
    expect(screen.getAllByText("<0.01mo").length).toBeGreaterThan(0);
  });

  it("changes the display theme and restores it and the sidebar on reopening", async () => {
    const user = await renderWorkspace();
    try {
      await chooseMenuItem(user, "Appearance", "Dark");
      await waitFor(() =>
        expect(screen.queryByRole("menu", { name: "Appearance" })).toBeNull(),
      );
      await waitFor(() =>
        expect(document.documentElement).toHaveAttribute(
          "data-color-mode",
          "dark",
        ),
      );
      await user.click(screen.getByRole("button", { name: "Expand sidebar" }));
      expect(
        screen.getByRole("button", { name: "Collapse sidebar" }),
      ).toHaveAttribute("aria-expanded", "true");
      await user.click(screen.getByRole("button", { name: /^Pending 2/ }));
      expect(
        within(screen.getByRole("table")).getAllByRole("row"),
      ).toHaveLength(3);
      expect(
        screen.getByRole("button", { name: "Filter by current status" }),
      ).toHaveTextContent("Pending");
      const all = screen.getByRole("button", { name: /^All tickets/ });
      await user.click(all);
      expect(all).toHaveAttribute("aria-current", "page");
      expect(
        screen.queryByRole("heading", { name: "Time in status" }),
      ).toBeNull();
      expect(
        screen.queryByRole("navigation", { name: "Available reports" }),
      ).toBeNull();
      expect(
        within(screen.getByRole("table")).getAllByRole("row"),
      ).toHaveLength(9);
      cleanup();
      await renderWorkspace();
      expect(
        screen.getByRole("button", { name: "Collapse sidebar" }),
      ).toBeVisible();
      await waitFor(() =>
        expect(document.documentElement).toHaveAttribute(
          "data-color-mode",
          "dark",
        ),
      );
      await chooseMenuItem(user, "Appearance", "Light");
      await waitFor(() =>
        expect(document.documentElement).toHaveAttribute(
          "data-color-mode",
          "light",
        ),
      );
    } finally {
      localStorage.removeItem("trackit.appearance");
    }
  });

  it("filters the list, clears empty results and sorts by total time", async () => {
    const user = await renderWorkspace();
    const table = within(screen.getByRole("table"));
    await chooseMenuItem(user, "Filter by current status", "Pending");
    expect(table.getAllByRole("row")).toHaveLength(3);
    await user.type(screen.getByRole("searchbox"), "redirect");
    expect(table.getByText("WEB-236")).toBeVisible();
    expect(table.queryByText("WEB-248")).toBeNull();
    await user.type(screen.getByRole("searchbox"), "x");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(table.getAllByRole("row")).toHaveLength(9);
    await user.click(table.getByRole("button", { name: "Total time" }));
    expect(table.getAllByRole("row")[1]).toHaveTextContent("WEB-248");
    expect(table.getAllByRole("row")[2]).toHaveTextContent("WEB-239");
    await user.click(table.getByRole("button", { name: "Total time" }));
    expect(table.getAllByRole("row")[1]).toHaveTextContent("WEB-229");
  });

  it("opens repeated QA visits and supporting comments from the keyboard", async () => {
    const user = await renderWorkspace();
    screen.getByRole("button", { name: "View WEB-243" }).focus();
    await user.keyboard("{Enter}");
    const panel = within(await screen.findByRole("dialog"));
    const history = panel.getByRole("list", { name: "Status history" });
    expect(within(history).getAllByText("In QA")).toHaveLength(2);
    expect(panel.getByText(/Can you share the device size/)).toBeVisible();
    await user.click(panel.getByRole("button", { name: /^In QA / }));
    expect(within(history).getAllByRole("listitem")).toHaveLength(2);
    expect(panel.queryByText(/Can you share the device size/)).toBeNull();
    await user.click(panel.getByRole("button", { name: "Show all visits" }));
    expect(panel.getByText(/Can you share the device size/)).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "View WEB-243" }),
      ).toHaveFocus(),
    );
  });

  it("keeps sprint context through navigation and isolates missing evidence", async () => {
    const user = await renderWorkspace();
    await user.click(screen.getByRole("link", { name: "Worklog" }));
    expect(await screen.findByText("8h 45m")).toBeVisible();
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(await screen.findByText("2h 30m")).toBeVisible();
    expect(screen.queryByText("8h 45m")).toBeNull();
    await user.click(screen.getByRole("link", { name: "KPI Center" }));
    expect(await screen.findByText("Insufficient data")).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Pending review" }));
    expect(await screen.findByText("Uncategorized")).toBeVisible();
    expect(screen.getByText("No comments")).toBeVisible();
    await user.click(screen.getByRole("button", { name: /^WEB-222 ·/ }));
    expect(screen.getByText(/No comment clearly explains/)).toBeVisible();
    expect(screen.queryByText("Business question")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Overview" }));
    expect(await screen.findByText("WEB-222")).toBeVisible();
    expect(screen.queryByText("WEB-248")).toBeNull();
  });
});
