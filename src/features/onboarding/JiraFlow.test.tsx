import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { makeRouter } from "@/router";
import * as api from "@/services/workspace";
import synthetic from "@/fixtures/workspace.json";
import cards from "@/fixtures/kpi.json";
import { scorecardSchema } from "@/types/kpi";
import {
  workspaceSchema,
  type Project,
  type Snapshot,
  type WorkspaceData,
} from "@/types/workspace";

vi.mock("@/services/workspace", async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  loadWorkspace: vi.fn(),
  connectJira: vi.fn(),
  disconnectJira: vi.fn(),
  syncJira: vi.fn(),
  refreshJira: vi.fn(),
  saveKpi: vi.fn(),
  projects: vi.fn(),
  sprints: vi.fn(),
  openIssue: vi.fn(),
}));

const project: Project = { id: "12", name: "Test", key: "T" };
const second: Project = { id: "15", name: "Another project", key: "A" };
const scope = { project, sprint: { id: 30, name: "Active sprint" } };
const empty: WorkspaceData = {
  sample: false,
  site: null,
  connected: false,
  snapshots: [],
};
const account: WorkspaceData = {
  ...empty,
  site: "team.atlassian.net",
  connected: true,
};
const saved: WorkspaceData = {
  ...account,
  snapshots: [
    {
      scope,
      minutePrecision: false,
      excluded: [],
      missingComments: [],
      report: workspaceSchema.parse(synthetic)[0],
    },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.refreshJira).mockResolvedValue(null);
  localStorage.removeItem("trackit.autoRefresh");
});

function renderDesktop(workspace: WorkspaceData) {
  vi.mocked(api.loadWorkspace).mockResolvedValue(workspace);
  const router = makeRouter(createMemoryHistory({ initialEntries: ["/"] }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

it("shows unknown for an old snapshot and separates scheduled end from actual sprint closure", async () => {
  const update = pendingCheck();
  const user = renderDesktop(saved);
  const status = await screen.findByRole("status", { name: "Sprint status" });
  expect(status).toHaveTextContent("Unknown");
  const snapshot = structuredClone(saved.snapshots[0]);
  snapshot.scope.sprint!.details = {
    state: "closed",
    startDate: "2026-12-12T15:00:00Z",
    endDate: "2026-12-22T15:00:00Z",
    completeDate: "2026-12-23T15:00:00Z",
  };
  snapshot.kpi = scorecardSchema.parse(cards[0]);
  update(snapshot);
  await waitFor(() => expect(status).toHaveTextContent("Closed"));
  await user.click(screen.getByRole("link", { name: "KPI Center" }));
  const overview = await screen.findByRole("region", {
    name: "Sprint overview",
  });
  expect(overview).toHaveTextContent("Team sub-tasks done");
  expect(overview).toHaveTextContent("Planned end");
  expect(
    [...overview.querySelectorAll("time")].map((time) => time.dateTime),
  ).toEqual([
    "2026-12-12T15:00:00Z",
    "2026-12-22T15:00:00Z",
    "2026-12-23T15:00:00Z",
  ]);
});

it("separates earlier returns from an empty sprint and opens the right ticket", async () => {
  const data = structuredClone(saved);
  const card = scorecardSchema.parse(cards[0]);
  const auto = card.observed!.automatic!;
  const event = auto.returns![0];
  auto.outside = {
    before: [{ ...event, at: "2026-12-11T10:00:00Z" }],
    after: [],
  };
  auto.returns = [];
  card.inputs.qaReturns = 0;
  card.baseline.qaReturns = 0;
  card.metrics[1] = { weight: 20, points: 20, percent: 100 };
  data.snapshots[0].kpi = card;
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await user.click(await screen.findByRole("tab", { name: "Returns (0)" }));
  expect(
    screen.getByText(/No code review or QA returns during Sprint 24/),
  ).toBeVisible();
  expect(screen.queryByText("In QA → Pending")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Before sprint (1)" }));
  expect(screen.getByText("In QA → Pending")).toBeVisible();
  expect(
    screen.getByText(/excluded from its automatic Quality score/),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: event.key }));
  expect(await screen.findByRole("dialog")).toHaveTextContent(event.key);
  expect(api.syncJira).not.toHaveBeenCalled();
}, 20000);

it("saves a sprint draft without coercing a missing assessment to zero", async () => {
  const data = structuredClone(saved);
  const card = scorecardSchema.parse(cards[0]);
  data.snapshots[0].kpi = card;
  const partial = {
    ...card,
    edited: true,
    overall: null,
    inputs: { ...card.inputs, lead: null },
    metrics: card.metrics.map((metric, i) =>
      i === 5 ? { ...metric, percent: null, points: null } : metric,
    ),
  };
  vi.mocked(api.saveKpi)
    .mockResolvedValueOnce(partial)
    .mockResolvedValueOnce(card);
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await user.click(await screen.findByRole("tab", { name: "Returns (4)" }));
  expect(screen.getAllByText("In QA → Pending")).toHaveLength(4);
  await user.click(screen.getByRole("tab", { name: "Worklog days" }));
  expect(screen.getAllByText("Logged")).toHaveLength(8);
  expect(screen.getByText("No log")).toBeVisible();
  await user.click(
    await screen.findByRole("button", { name: "Review inputs" }),
  );
  await user.clear(await screen.findByLabelText("Tech lead"));
  await user.click(screen.getByRole("button", { name: "Save inputs" }));
  await screen.findByText("2 of 3 assessor scores");
  expect(api.saveKpi).toHaveBeenCalledWith(
    scope,
    data.snapshots[0].report.asOf,
    partial.inputs,
  );
  expect(screen.getByText("Measured / 100")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Review inputs" }));
  await user.clear(await screen.findByLabelText("Team Done"));
  await user.click(
    screen.getByRole("button", { name: "Use latest Jira counts" }),
  );
  expect(screen.getByLabelText("Team Done")).toHaveValue(23);
  expect(screen.getByLabelText("Project manager")).toHaveValue(85);
  await user.click(
    await screen.findByRole("button", { name: "Reset to Jira" }),
  );
  await user.click(screen.getByRole("button", { name: "Clear inputs" }));
  await screen.findByText("3 of 3 assessor scores");
  expect(api.saveKpi).toHaveBeenLastCalledWith(
    scope,
    data.snapshots[0].report.asOf,
    null,
  );
  expect(api.syncJira).not.toHaveBeenCalled();
}, 20000);

it("explains privacy before sign-in without connecting or losing the site draft", async () => {
  const user = renderDesktop(empty);
  const site = await screen.findByLabelText("Jira site");
  await user.type(site, "team.atlassian.net");
  await user.click(screen.getByRole("link", { name: "About" }));
  await user.click(await screen.findByRole("tab", { name: "Privacy" }));
  expect(site).not.toBeVisible();
  expect(
    within(screen.getByRole("tabpanel")).getByText(
      /Windows Credential Manager/,
    ),
  ).toBeVisible();
  await user.click(screen.getByRole("link", { name: "Back to Trackit" }));
  await waitFor(() => expect(site).toBeVisible());
  expect(site).toHaveValue("team.atlassian.net");
  expect(api.connectJira).not.toHaveBeenCalled();
  expect(api.projects).not.toHaveBeenCalled();
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("makes the guide available even when no complete ticket histories exist", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  snapshot.report.tickets = [];
  snapshot.excluded = ["WEB-248"];
  const user = renderDesktop(data);
  await screen.findByText("No complete histories available.");
  await user.click(screen.getByRole("link", { name: "About" }));
  expect(
    await screen.findByRole("heading", { name: "About Trackit" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Refresh from Jira" }),
  ).toBeNull();
  await user.click(screen.getByRole("link", { name: "Overview" }));
  expect(
    await screen.findByText("No complete histories available."),
  ).toBeVisible();
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("uses Windows sign-in, then selects a project and sprint without sending a token through React", async () => {
  vi.mocked(api.connectJira).mockResolvedValue(account);
  vi.mocked(api.projects).mockResolvedValue([project]);
  vi.mocked(api.sprints).mockResolvedValue([scope.sprint]);
  vi.mocked(api.syncJira).mockResolvedValue(saved);
  const user = renderDesktop(empty);
  const site = await screen.findByLabelText("Jira site");
  expect(document.querySelector("input[type=password]")).toBeNull();
  await user.type(site, "team.atlassian.net");
  await user.click(screen.getByRole("checkbox"));
  await user.click(
    screen.getByRole("button", { name: "Continue with Windows" }),
  );
  expect(api.connectJira).toHaveBeenCalledWith("team.atlassian.net", false);
  await user.click(await screen.findByRole("combobox", { name: "Project" }));
  await user.click(await screen.findByRole("option", { name: "Test (T)" }));
  await user.click(
    await screen.findByRole("combobox", { name: "Active sprint" }),
  );
  expect(
    screen.getByRole("button", { name: "Load my tickets" }),
  ).toBeDisabled();
  await user.click(
    await screen.findByRole("option", { name: "Active sprint" }),
  );
  await user.click(screen.getByRole("button", { name: "Load my tickets" }));
  await screen.findByText("WEB-248");
  expect(api.syncJira).toHaveBeenCalledWith(scope, expect.any(Function));
  expect(screen.queryByText("Sample data")).toBeNull();
});

it("sorts all visible comments, keeps unknown counts last and opens the full conversation", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  snapshot.missingComments = ["WEB-246"];
  const ticket = snapshot.report.tickets[2];
  ticket.comments.push({
    ...ticket.comments[0],
    id: "42",
    text: "A second reply",
  });
  const user = renderDesktop(data);
  const table = within(await screen.findByRole("table"));
  const header = table.getByRole("button", { name: "Comments" });
  const rows = () => table.getAllByRole("row");
  await user.click(header);
  expect(rows()[1]).toHaveTextContent("WEB-243");
  expect(rows().at(-1)).toHaveTextContent("WEB-246");
  expect(
    table.getByRole("button", { name: "Comments unavailable for WEB-246" }),
  ).toHaveTextContent("—");
  await user.click(header);
  expect(
    within(rows()[1]).getByRole("button", { name: /Open 0 comments/ }),
  ).toHaveTextContent("0");
  expect(rows().at(-1)).toHaveTextContent("WEB-246");
  const count = table.getByRole("button", {
    name: "Open 2 comments for WEB-243",
  });
  await user.click(count);
  const dialog = within(await screen.findByRole("dialog"));
  expect(
    dialog.getByRole("tab", { name: "Comments (2)", selected: true }),
  ).toBeVisible();
  expect(dialog.getByText("A second reply")).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(count).toHaveFocus());
});

it("opens linked work from the keyboard, expands the list and opens only the chosen Jira key", async () => {
  const data = structuredClone(saved);
  const ticket = data.snapshots[0].report.tickets[0];
  const link = ticket.links[0];
  ticket.links = Array.from({ length: 6 }, (_, index) => ({
    ...link,
    key: "API-" + (index + 1),
    assignee: index === 5 ? undefined : "Alex Kim",
  }));
  vi.mocked(api.openIssue).mockResolvedValue(undefined);
  const user = renderDesktop(data);
  const trigger = await screen.findByRole("button", {
    name: "Linked work items for WEB-248 (6)",
  });
  trigger.focus();
  await user.keyboard("{Enter}");
  const dialog = within(await screen.findByRole("dialog"));
  const table = within(
    dialog.getByRole("table", {
      name: "Linked work items for WEB-248",
    }),
  );
  expect(table.getAllByRole("row")).toHaveLength(6);
  const row = within(table.getAllByRole("row")[1]);
  for (const value of ["Blocked by", "High", "Alex Kim", "In Progress"]) {
    expect(row.getByText(value)).toBeVisible();
  }
  expect(table.queryByText("API-6")).toBeNull();
  await user.click(
    dialog.getByRole("button", { name: /Show more linked work items/ }),
  );
  expect(table.getByText("Unavailable")).toBeVisible();
  await user.click(table.getByRole("button", { name: /API-6/ }));
  expect(api.openIssue).toHaveBeenCalledWith("API-6", undefined);
  await user.click(dialog.getByRole("button", { name: /Show fewer/ }));
  expect(table.queryByText("API-6")).toBeNull();
  await user.click(dialog.getByRole("button", { name: /Choose columns/ }));
  await user.click(
    await screen.findByRole("menuitemcheckbox", { name: "Priority" }),
  );
  expect(table.queryByRole("columnheader", { name: "Priority" })).toBeNull();
  await user.keyboard("{Escape}");
  await user.click(dialog.getByRole("tab", { name: "History" }));
  expect(dialog.getByRole("list", { name: "Status history" })).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
});

function pendingCheck() {
  let resolve!: (changed: Snapshot) => void;
  const promise = new Promise<Snapshot>((done) => {
    resolve = done;
  });
  vi.mocked(api.refreshJira).mockReturnValueOnce(promise);
  return resolve;
}

it("automatically updates stale Jira tickets without clearing the current search", async () => {
  const next = structuredClone(saved);
  next.snapshots[0].report.asOf = "2027-01-01T09:00:00Z";
  next.snapshots[0].report.tickets[0].title = "Changed in Jira";
  const change = pendingCheck();
  const user = renderDesktop(saved);
  await user.type(await screen.findByRole("searchbox"), "248");
  expect(api.refreshJira).toHaveBeenCalledWith(
    scope,
    saved.snapshots[0].report.asOf,
    "check",
  );
  expect(api.syncJira).not.toHaveBeenCalled();
  change(next.snapshots[0]);
  await screen.findByText("Changed in Jira");
  expect(screen.getByRole("searchbox")).toHaveValue("248");
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("opens cached details immediately, then replaces them and checks the next screen", async () => {
  const user = renderDesktop(saved);
  const button = await screen.findByRole("button", { name: "View WEB-248" });
  const finish = pendingCheck();
  await user.click(button);
  const dialog = within(await screen.findByRole("dialog"));
  const cached = saved.snapshots[0];
  expect(dialog.getByText(cached.report.tickets[0].title)).toBeVisible();
  expect(api.refreshJira).toHaveBeenLastCalledWith(scope, cached.report.asOf, {
    ticket: "WEB-248",
  });
  const fresh = structuredClone(cached);
  fresh.report.asOf = "2027-01-01T09:00:00Z";
  fresh.report.tickets[0].title = "QA has replied";
  finish(fresh);
  await dialog.findByText("QA has replied");
  await user.keyboard("{Escape}");
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await waitFor(() =>
    expect(api.refreshJira).toHaveBeenLastCalledWith(
      scope,
      fresh.report.asOf,
      "reconcile",
    ),
  );
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("keeps the cached ticket visible if Jira can't refresh its details", async () => {
  const user = renderDesktop(saved);
  const button = await screen.findByRole("button", { name: "View WEB-248" });
  vi.mocked(api.refreshJira).mockRejectedValueOnce("Cannot reach Jira.");
  await user.click(button);
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByText("Showing saved ticket details");
  expect(
    dialog.getByText(saved.snapshots[0].report.tickets[0].title),
  ).toBeVisible();
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("ignores a late automatic check after switching projects", async () => {
  const first = pendingCheck();
  const data = structuredClone(saved);
  data.snapshots.push({
    ...data.snapshots[0],
    scope: { project: second, sprint: null },
    report: { ...data.snapshots[0].report, tickets: [] },
  });
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("button", { name: "Project" }));
  await user.click(
    await screen.findByRole("menuitemradio", { name: /Another project/ }),
  );
  await screen.findByText(/No tickets are currently assigned/);
  expect(screen.queryByRole("status", { name: "Sprint status" })).toBeNull();
  first(saved.snapshots[0]);
  await waitFor(() => expect(api.refreshJira).toHaveBeenCalledTimes(2));
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("honors manual mode and checks the saved sprint when automatic refresh is enabled", async () => {
  localStorage.setItem("trackit.autoRefresh", "off");
  const user = renderDesktop(saved);
  await user.click(
    await screen.findByRole("button", { name: "Jira settings" }),
  );
  const checkbox = await screen.findByRole("checkbox", {
    name: "Refresh automatically from Jira",
  });
  expect(checkbox).not.toBeChecked();
  expect(api.refreshJira).not.toHaveBeenCalled();
  await user.click(checkbox);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(api.refreshJira).toHaveBeenCalledOnce());
  expect(localStorage.getItem("trackit.autoRefresh")).toBe("on");
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("shows errors without erasing the available snapshot on failed refresh", async () => {
  vi.mocked(api.syncJira).mockRejectedValue("Jira denied read access.");
  const user = renderDesktop(saved);
  await user.click(
    await screen.findByRole("button", { name: "Refresh from Jira" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Jira denied read access.",
  );
  expect(screen.getByText("WEB-248")).toBeVisible();
  expect(screen.queryByText("Sample data")).toBeNull();
});

it("keeps partial records visible and requires confirmation to remove an account", async () => {
  const user = renderDesktop({
    ...saved,
    snapshots: [
      {
        ...saved.snapshots[0],
        excluded: ["TEST-1"],
        missingComments: ["TEST-2"],
      },
    ],
  });
  const warning = await screen.findByText(/Excluded from totals/);
  expect(warning).toHaveTextContent("TEST-1");
  expect(screen.getByText(/Comments unavailable/)).toHaveTextContent("TEST-2");
  await user.click(screen.getByRole("button", { name: "Jira settings" }));
  const modal = within(await screen.findByRole("dialog"));
  await user.click(modal.getByText("Disconnect and remove local data"));
  expect(api.disconnectJira).not.toHaveBeenCalled();
  await user.click(modal.getByRole("button", { name: "Remove local data" }));
  expect(api.disconnectJira).toHaveBeenCalledOnce();
  expect(await screen.findByText("Connect Jira Cloud")).toBeVisible();
  expect(screen.queryByText("WEB-248")).toBeNull();
});

it("switching project ignores a pending sprint lookup for the previous project", async () => {
  let resolveFirst!: (values: (typeof scope.sprint)[]) => void;
  const first = new Promise<(typeof scope.sprint)[]>((resolve) => {
    resolveFirst = resolve;
  });
  vi.mocked(api.projects).mockResolvedValue([project, second]);
  vi.mocked(api.sprints).mockImplementation(async (id) =>
    id === "12" ? first : [{ id: 11, name: "Sprint two" }],
  );
  vi.mocked(api.syncJira).mockResolvedValue({
    ...saved,
    snapshots: [
      {
        ...saved.snapshots[0],
        scope: { project: second, sprint: null },
        report: { ...saved.snapshots[0].report, tickets: [] },
      },
    ],
  });
  const user = renderDesktop(account);
  const list = await screen.findByRole("combobox", { name: "Project" });
  await user.click(list);
  await user.click(await screen.findByRole("option", { name: "Test (T)" }));
  await user.click(list);
  await user.click(
    await screen.findByRole("option", { name: "Another project (A)" }),
  );
  await user.click(
    await screen.findByRole("combobox", { name: "Active sprint" }),
  );
  await screen.findByRole("option", { name: "Sprint two" });
  resolveFirst([scope.sprint]);
  await waitFor(() =>
    expect(screen.queryByRole("option", { name: "Active sprint" })).toBeNull(),
  );
  await user.click(screen.getByRole("option", { name: /Entire project/ }));
  await user.click(screen.getByRole("button", { name: "Load my tickets" }));
  expect(api.syncJira).toHaveBeenCalledWith(
    { project: second, sprint: null },
    expect.any(Function),
  );
  expect(
    await screen.findByText(/No tickets are currently assigned/),
  ).toBeVisible();
});

it("sorts the whole result and returns to the first page when filtering from another page", async () => {
  const workspace = structuredClone(saved);
  const report = workspace.snapshots[0].report;
  const example = report.tickets[0];
  report.tickets = Array.from({ length: 51 }, (_, index) => ({
    ...example,
    key: "TEST-" + (index + 1),
    totalMs: (index + 1) * 60000,
    totals: [],
  }));
  const user = renderDesktop(workspace);
  const table = within(await screen.findByRole("table"));
  expect(table.getAllByRole("row")).toHaveLength(11);
  expect(screen.getByText("1–10 of 51 tickets")).toBeVisible();
  screen.getByRole("button", { name: "Page 2" }).focus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("11–20 of 51 tickets")).toBeVisible();
  await user.click(table.getByRole("button", { name: "Total time" }));
  expect(await table.findByText("TEST-51")).toBeVisible();
  expect(table.getAllByRole("row")[1]).toHaveTextContent("TEST-51");
  await user.click(screen.getByRole("button", { name: "Page 6" }));
  expect(screen.getByText("51–51 of 51 tickets")).toBeVisible();
  expect(table.getAllByRole("row")).toHaveLength(2);
  expect(table.getByText("TEST-1")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Previous Page" }));
  expect(screen.getByText("41–50 of 51 tickets")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Tickets per page" }));
  await user.click(
    await screen.findByRole("menuitemradio", { name: "50 per page" }),
  );
  expect(screen.getByText("1–50 of 51 tickets")).toBeVisible();
  expect(table.getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Next Page" }));
  expect(table.getAllByRole("row")).toHaveLength(2);
  expect(table.getAllByRole("row")[1]).toHaveTextContent("TEST-1");
  await user.type(screen.getByRole("searchbox"), "TEST-51");
  expect(await table.findByText("TEST-51")).toBeVisible();
  expect(screen.getByText("1–1 of 1 ticket")).toBeVisible();
  expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
});

it("closes an open sprint menu before closing the dialog with Escape", async () => {
  vi.mocked(api.projects).mockResolvedValue([project]);
  vi.mocked(api.sprints).mockResolvedValue([scope.sprint]);
  const user = renderDesktop(saved);
  await user.click(
    await screen.findByRole("button", {
      name: "Track another project or sprint",
    }),
  );
  const dialog = within(await screen.findByRole("dialog"));
  const sprint = await dialog.findByRole("combobox", { name: "Active sprint" });
  await waitFor(() => expect(sprint).toBeEnabled());
  await user.click(sprint);
  expect(
    await screen.findByRole("option", { name: "Active sprint" }),
  ).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.getByRole("dialog")).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.syncJira).not.toHaveBeenCalled();
});
