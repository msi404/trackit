import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { makeRouter } from "@/router";

async function renderDashboard() {
  const user = userEvent.setup();
  const history = createMemoryHistory({ initialEntries: ["/"] });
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
  it("shows personal sprint insights and switches the progress and burndown with the saved sprint", async () => {
    const user = await renderDashboard();
    await user.click(screen.getByRole("link", { name: "Sprint insights" }));
    await screen.findByRole("heading", { name: "Sprint insights", level: 1 });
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
    panel.getByRole("tab", { name: "Needs attention (2)" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(panel.getByRole("table", { name: "Remaining" })).toBeVisible();
    expect(panel.getAllByRole("row")).toHaveLength(7);
    await user.click(panel.getByRole("tab", { name: "All tickets (8)" }));
    expect(panel.getAllByRole("row")).toHaveLength(9);
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(await screen.findByText("100% done")).toBeVisible();
    expect(screen.getByText("4 points done, 0 to go")).toBeVisible();
    const closed = within(screen.getByRole("main"));
    expect(closed.getByText("Historical flags unavailable.")).toBeVisible();
    expect(closed.queryByText("WEB-248")).toBeNull();
    expect(closed.getByText("WEB-222")).toBeVisible();
    await user.click(closed.getByRole("tab", { name: "Needs attention (0)" }));
    expect(closed.getByText(/No matching tickets/)).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Overview" }));
    expect(await screen.findByText("WEB-222")).toBeVisible();
    expect(screen.getByRole("button", { name: "Sprint" })).toHaveTextContent(
      "Sprint 23",
    );
  });

  it("keeps sprint ticket pagination separate by tab and resets it for another scope", async () => {
    const user = await renderDashboard();
    await user.click(screen.getByRole("link", { name: "Sprint insights" }));
    const all = await screen.findByRole("tab", { name: "All tickets (8)" });
    await user.click(all);
    await chooseMenuItem(user, "Tickets per page", "5 per page");
    await user.click(screen.getByRole("button", { name: "Next Page" }));
    expect(screen.getByText("6–8 of 8 tickets")).toBeVisible();
    expect(screen.getAllByRole("row")).toHaveLength(4);
    await user.click(screen.getByRole("tab", { name: "Remaining (6)" }));
    expect(screen.getByText("1–6 of 6 tickets")).toBeVisible();
    await user.click(all);
    expect(screen.getByText("6–8 of 8 tickets")).toBeVisible();
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(await screen.findByText("1–2 of 2 tickets")).toBeVisible();
  });

  it("opens a ticket history from sprint insights using the keyboard", async () => {
    const user = await renderDashboard();
    await user.click(screen.getByRole("link", { name: "Sprint insights" }));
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
      screen.getByRole("tab", { name: "Needs attention (2)" }),
    ).toHaveAttribute("aria-selected", "true");
  });
  afterEach(() => localStorage.removeItem("trackit.timeUnit"));

  it("explains when a comment reaches the local model and when analysis is skipped", async () => {
    const user = await renderDashboard();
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
    expect(screen.getByText("Local model · Similar wording")).toBeVisible();
    expect(screen.getByText("1 cited · 1 reviewed")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Pending reasons" }));
    const panel = within(screen.getByRole("tabpanel"));
    for (const reason of [
      "Bug",
      "Clarification",
      "Business question",
      "Uncategorized",
    ]) {
      expect(panel.getByText(reason)).toBeVisible();
    }
    await user.keyboard("{ArrowRight}");
    expect(await screen.findByText("Potion Base 8M")).toBeVisible();
    expect(screen.getByText("Operations research")).toBeVisible();
  });

  it("keeps the example conversion independent of the dashboard and its status filter", async () => {
    const user = await renderDashboard();
    await chooseMenuItem(user, "Filter by current status", "Pending");
    await user.click(screen.getByRole("link", { name: "About" }));
    await user.click(await screen.findByRole("tab", { name: "Time & scope" }));
    expect(screen.getByText("65h")).toBeVisible();
    await chooseMenuItem(user, "Example time unit", "Days");
    expect(screen.getByText("2.71d")).toBeVisible();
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
    const user = await renderDashboard();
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
    const user = await renderDashboard();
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
    const user = await renderDashboard();
    expect(screen.getByText("4.58d")).toHaveAttribute(
      "aria-description",
      "110h",
    );
    await chooseMenuItem(user, "Time unit", "Hours");
    expect(screen.getByText("110h")).toBeVisible();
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
    await screen.findByText(/Sample categories are shown/);
    expect(screen.getByText("WEB-248")).toBeVisible();
    expect(screen.getByRole("button", { name: "Time unit" })).toHaveTextContent(
      "Months",
    );
    expect(screen.getAllByText("<0.01mo").length).toBeGreaterThan(0);
  });

  it("changes the display theme and restores it and the sidebar on reopening", async () => {
    const user = await renderDashboard();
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
      await user.click(screen.getByRole("button", { name: /^All tickets/ }));
      expect(
        within(screen.getByRole("table")).getAllByRole("row"),
      ).toHaveLength(9);
      cleanup();
      await renderDashboard();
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
      localStorage.removeItem("trackit.sidebar");
    }
  });

  it("filters the list, clears empty results and sorts by total time", async () => {
    const user = await renderDashboard();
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
    const user = await renderDashboard();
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
    const user = await renderDashboard();
    await user.click(screen.getByRole("link", { name: "Linked work" }));
    expect(await screen.findByText("API-126")).toBeVisible();
    await chooseMenuItem(user, "Sprint", "Sprint 23");
    expect(screen.queryByText("API-126")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Pending review" }));
    expect(await screen.findByText("Uncategorized")).toBeVisible();
    expect(screen.getByText(/No comment clearly explains/)).toBeVisible();
    expect(screen.queryByText("Business question")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Overview" }));
    expect(await screen.findByText("WEB-222")).toBeVisible();
    expect(screen.queryByText("WEB-248")).toBeNull();
  });
});
