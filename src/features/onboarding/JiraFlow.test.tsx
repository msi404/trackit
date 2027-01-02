import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import cards from "@/fixtures/kpi.json";
import reportFixtures from "@/fixtures/reports.json";
import worklogs from "@/fixtures/worklogs.json";
import synthetic from "@/fixtures/workspace.json";
import { makeRouter } from "@/router";
import * as api from "@/services/workspace";
import { scorecardSchema } from "@/types/kpi";
import { reportsSchema } from "@/types/reports";
import {
  type Project,
  reason,
  type Snapshot,
  type WorkspaceData,
  worklogSchema,
  workspaceSchema,
} from "@/types/workspace";

vi.mock("@/services/workspace", async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  loadWorkspace: vi.fn(),
  connectJira: vi.fn(),
  disconnectJira: vi.fn(),
  syncJira: vi.fn(),
  refreshJira: vi.fn(),
  saveKpi: vi.fn(),
  setReturnExcluded: vi.fn(),
  saveCapacity: vi.fn(),
  projects: vi.fn(),
  sprints: vi.fn(),
  openIssue: vi.fn(),
  previewAttachment: vi.fn(),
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

it("opens a WIP row and returns focus to its ticket key", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  snapshot.reports = reportsSchema.parse(reportFixtures[0]);
  snapshot.ticketDetails = {
    "WEB-241": {
      statusCategory: "inProgress",
      description: "List the payments in chronological order.",
      document: {
        version: 1,
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Acceptance criteria" }],
          },
          {
            type: "orderedList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "List the payments in chronological order.",
                        marks: [{ type: "strong" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      priority: "Medium",
      attachments: [
        {
          id: "1",
          name: "Payments.png",
          image: true,
          created: "2026-12-25T12:00:00Z",
          author: "Tester",
        },
        {
          id: "2",
          name: "Orders.csv",
          image: false,
          created: null,
          author: null,
        },
      ],
      assignee: "Alex Lane",
      reporter: "Dana Chen",
      sprints: ["Sprint 23", "Sprint 24"],
      components: ["Portal", "Billing"],
      originalSeconds: 28800,
      spentSeconds: 9000,
      remainingSeconds: 19800,
      parent: {
        key: "WEB-123",
        title: "Payments dashboard",
        kind: "Story",
        status: "In Progress",
      },
    },
  };
  vi.mocked(api.openIssue).mockResolvedValue(undefined);
  const user = renderDesktop(data);
  const nav = await screen.findByRole(
    "navigation",
    { name: "Available reports" },
    { timeout: 30000 },
  );
  await user.click(within(nav).getByText("Aging WIP report"));
  const wip = within(await screen.findByRole("table", { name: "Aging work" }));
  await user.click(
    within(wip.getByRole("row", { name: /WEB-241/ })).getByText("Low"),
  );
  expect(
    within(await screen.findByRole("dialog")).getByText(
      "Build the payment history view",
    ),
  ).toBeVisible();
  const dialog = within(screen.getByRole("dialog"));
  await dialog.findByText("Acceptance criteria", {}, { timeout: 15000 });
  for (const field of [
    "Alex Lane",
    "Dana Chen",
    "Sprint 23, Sprint 24",
    "Portal, Billing",
    "8h",
    "2h 30m",
    "5h 30m",
    "Payments dashboard",

    "Medium",
    "Payments.png",
    "Orders.csv",
    "List the payments in chronological order.",
  ]) {
    expect(dialog.getByText(field)).toBeVisible();
  }
  await user.click(dialog.getByRole("button", { name: "Images only" }));
  expect(dialog.queryByText("Orders.csv")).toBeNull();
  expect(api.previewAttachment).not.toHaveBeenCalled();
  const preview = dialog.getByRole("button", { name: "Preview Payments.png" });
  vi.mocked(api.previewAttachment)
    .mockRejectedValueOnce({
      kind: "network",
      message: "Cannot reach Jira right now.",
    })
    .mockResolvedValueOnce({
      src: "data:image/png;base64,iVBORw0KGgo=",
      reduced: true,
    });
  await user.click(preview);
  expect(await screen.findByText("Cannot reach Jira right now.")).toBeVisible();
  expect(api.previewAttachment).toHaveBeenCalledWith("WEB-241", "1");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByRole("img", { name: "Payments.png" }),
  ).toBeVisible();
  expect(screen.getByText("Reduced preview")).toBeVisible();
  const image = screen.getByRole("img", { name: "Payments.png" });
  Object.defineProperties(image, {
    naturalWidth: { value: 200 },
    naturalHeight: { value: 113 },
  });
  const canvas = image.parentElement;
  Object.defineProperties(canvas, {
    clientWidth: { value: 1600 },
    clientHeight: { value: 904 },
  });
  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(image).toHaveStyle({ width: "2000px" });
  await user.click(screen.getByRole("button", { name: "Fit to window" }));
  expect(canvas).toHaveAttribute("data-fit", "true");
  await user.click(screen.getByRole("button", { name: "100% preview" }));
  expect(screen.getByRole("button", { name: "Fit to window" })).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(preview).toHaveFocus());
  await user.click(dialog.getByRole("button", { name: "Hide ticket details" }));
  expect(dialog.queryByRole("complementary")).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Show ticket details" }));
  await user.click(
    within(
      dialog.getByRole("complementary", { name: "Ticket details" }),
    ).getByRole("button", { name: /WEB-123/ }),
  );
  expect(api.openIssue).toHaveBeenCalledWith("WEB-123", undefined);
  expect(
    dialog.queryByRole("button", { name: "Add a comment in Jira" }),
  ).toBeNull();
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(wip.getByRole("button", { name: "WEB-241" })).toHaveFocus(),
  );
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("dialog")).toBeVisible();
});

it("shows anonymous workload and saves capacity for the selected sprint", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  snapshot.reports = reportsSchema.parse(reportFixtures[0]);
  snapshot.kpi = scorecardSchema.parse(cards[0]);
  const next = structuredClone(snapshot.kpi);
  const workload = next.observed?.automatic?.workload;
  if (!workload) throw new Error("Expected sample workload");
  workload.overridden = true;
  workload.mine.capacityHours = 90;
  workload.peers[0].capacityHours = 90;
  workload.peers[0].utilization = { percent: 100, band: "Balanced" };
  vi.mocked(api.saveCapacity)
    .mockResolvedValueOnce(next)
    .mockResolvedValueOnce(snapshot.kpi);
  const user = renderDesktop(data);
  await user.click(await screen.findByText("Workload report"));
  const table = within(
    await screen.findByRole("table", { name: "Team workload" }),
  );
  expect(table.getByText("Member 1")).toBeVisible();
  expect(table.getByText("128.6%")).toBeVisible();
  const hours = screen.getByRole("spinbutton", { name: "Hours per developer" });
  expect(hours).toHaveValue(70);
  expect(screen.getByText(/10 workdays × 7h = 70h/)).toBeVisible();
  fireEvent.change(hours, { target: { value: "90" } });
  await user.click(screen.getByRole("button", { name: "Save capacity" }));
  expect(api.saveCapacity).toHaveBeenCalledWith(
    scope,
    snapshot.report.asOf,
    90,
  );
  expect(await table.findByText("100.0%")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Use sprint capacity" }));
  expect(api.saveCapacity).toHaveBeenLastCalledWith(
    scope,
    snapshot.report.asOf,
    null,
  );
  expect(await table.findByText("128.6%")).toBeVisible();
  expect(hours).toHaveValue(70);
  expect(api.saveKpi).not.toHaveBeenCalled();
});

it("explains unavailable velocity and opens the Jira scope picker from the empty state", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  snapshot.reports = {
    ...reportsSchema.parse(reportFixtures[0]),
    velocity: null,
  };
  vi.mocked(api.projects).mockResolvedValue([project]);
  vi.mocked(api.sprints).mockResolvedValue([]);
  const user = renderDesktop(data);
  const nav = within(
    await screen.findByRole("navigation", { name: "Available reports" }),
  );
  await user.click(nav.getByText("Velocity chart"));
  const panel = within(screen.getByRole("region", { name: "Velocity chart" }));
  expect(
    panel.getByRole("heading", { name: "No velocity data yet" }),
  ).toBeVisible();
  expect(panel.getByText("Missing data in Active sprint.")).toBeVisible();
  const choose = panel.getByRole("button", { name: "Track another sprint" });
  choose.focus();
  await user.keyboard("{Enter}");
  expect(
    await screen.findByRole("dialog", { name: "Choose what to track" }),
  ).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(choose).toHaveFocus());
});

it("filters visits by all ten Pending reasons from charts and the review menu", async () => {
  const data = structuredClone(saved);
  const { report } = data.snapshots[0];
  const template = report.tickets.find((ticket) => ticket.key === "WEB-236")!;
  report.tickets = reason.options.map((value, index) => {
    const ticket = structuredClone(template);
    ticket.key = `TEST-${index + 1}`;
    ticket.visits.find((visit) => visit.reason)!.reason = value;
    return ticket;
  });
  report.pendingCount = reason.options.length;
  report.reasons = reason.options.map((value) => ({ reason: value, count: 1 }));
  const user = renderDesktop(data);
  await screen.findByRole("table");
  for (const value of reason.options) {
    expect(
      screen.getByRole("button", { name: `${value} · 1 transition` }),
    ).toBeVisible();
  }
  await user.click(
    screen.getByRole("button", { name: "Deployment delay · 1 transition" }),
  );
  expect(screen.getByRole("table")).toHaveTextContent("TEST-8");
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);
  await user.click(screen.getByRole("link", { name: "Review" }));
  await user.click(
    await screen.findByRole("button", { name: "Filter by Pending reason" }),
  );
  await user.click(
    await screen.findByRole("menuitemradio", { name: /^Deployment delay/ }),
  );
  expect(await screen.findByText("TEST-8")).toBeVisible();
  expect(
    screen.getAllByRole("article", { name: /Pending history for/ }),
  ).toHaveLength(1);
  await user.click(
    screen.getByRole("button", { name: "Filter by Pending reason" }),
  );
  const menu = within(
    await screen.findByRole("menu", { name: "Filter by Pending reason" }),
  );
  for (const value of reason.options) {
    expect(menu.getByText(value)).toBeVisible();
  }
  await user.click(menu.getByText("Missing access"));
  expect(await screen.findByText("TEST-6")).toBeVisible();
  expect(screen.queryByText("TEST-8")).toBeNull();
});

it("keeps missing worklogs and sprint scores unknown for an entire project", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  snapshot.scope.sprint = null;
  snapshot.report.name = "Entire project";
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "Worklog" }));
  expect(
    await screen.findByText("No worklog details in this snapshot"),
  ).toBeVisible();
  expect(screen.queryByText("0m")).toBeNull();
  await user.click(screen.getByRole("link", { name: "KPI Center" }));
  expect(
    await screen.findByText("Select a sprint to view your KPI"),
  ).toBeVisible();
  expect(screen.queryByText("0m")).toBeNull();
});

it("offers to refresh legacy snapshots without reporting zero time", async () => {
  const user = renderDesktop(saved);
  await user.click(await screen.findByRole("link", { name: "Worklog" }));
  expect(
    await screen.findByText("No worklog details in this snapshot"),
  ).toBeVisible();
  expect(screen.queryByText("0m")).toBeNull();
});

it("identifies tickets excluded from partial worklog totals", async () => {
  const data = structuredClone(saved);
  data.snapshots[0].worklogs = worklogSchema.parse({
    ...worklogs[0],
    unavailable: ["WEB-999"],
  });
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "Worklog" }));
  expect(await screen.findByText("Incomplete worklog")).toBeVisible();
  expect(screen.getByText("WEB-999")).toBeVisible();
  expect(screen.getByText("Known time")).toBeVisible();
});

it("distinguishes tasks, custom subtasks and older tickets without type data", async () => {
  const data = structuredClone(saved);
  const [task, custom, older] = data.snapshots[0].report.tickets;
  task.issueType = "Task";
  task.subtask = false;
  custom.issueType = "QA check";
  custom.subtask = true;
  delete older.issueType;
  delete older.subtask;
  renderDesktop(data);
  const table = within(await screen.findByRole("table"));
  const taskRow = within(
    table.getByRole("row", { name: new RegExp(task.key) }),
  );
  expect(taskRow.getByRole("img", { name: "Task" })).toBeVisible();
  expect(table.getByRole("img", { name: "Subtask · QA check" })).toBeVisible();
  expect(
    table.getByRole("img", { name: "Issue type unavailable" }),
  ).toBeVisible();
});

it("distinguishes a missing scope history from zero additions", async () => {
  const data = structuredClone(saved);
  const reports = reportsSchema.parse(reportFixtures[0]);
  data.snapshots[0].reports = reports;
  reports.scopeChart = {
    series: [{ at: 0, tasks: 0, stories: 0, subtasks: 0, total: 0 }],
    additions: [],
    unknown: 1,
  };
  const user = renderDesktop(data);
  await user.click(await screen.findByText("Scope chart"));
  expect(await screen.findByText("Addition count unavailable")).toBeVisible();
  expect(screen.getByText(/1 ticket uncounted/)).toBeVisible();
  expect(screen.getByText("Ideal scope")).toBeVisible();
  expect(screen.queryByText("Actual additions")).toBeNull();
  await waitFor(() =>
    expect(api.refreshJira).toHaveBeenCalledWith(
      scope,
      data.snapshots[0].report.asOf,
      { section: "scope" },
    ),
  );
});

it("shows known additions immediately while checking older sprint history", async () => {
  const data = structuredClone(saved);
  const reports = reportsSchema.parse(reportFixtures[0]);
  data.snapshots[0].reports = reports;
  const chart = reports.scopeChart!;
  chart.unknown = 13;
  chart.additions[0].earliest = true;
  const user = renderDesktop(data);
  await user.click(await screen.findByText("Scope chart"));
  expect(await screen.findByText("At least 8 added")).toBeVisible();
  expect(screen.getByText("Known additions")).toBeVisible();
  expect(screen.getByText(/13 tickets uncounted/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Show additions" }));
  expect(screen.getByText(/Earliest possible · created/)).toBeVisible();
});

it("keeps the ideal and actual lines on a sprint with zero additions", async () => {
  const data = structuredClone(saved);
  const reports = reportsSchema.parse(reportFixtures[0]);
  data.snapshots[0].reports = reports;
  const zero = { tasks: 0, stories: 0, subtasks: 0, total: 0 };
  reports.scopeChart = {
    series: [
      { at: 0, ...zero },
      { at: 86400000, ...zero },
    ],
    additions: [],
    unknown: 0,
  };
  const user = renderDesktop(data);
  await user.click(await screen.findByText("Scope chart"));
  expect(await screen.findByText("0 added")).toBeVisible();
  expect(screen.getByText("Ideal scope")).toBeVisible();
  expect(screen.getByText("Actual additions")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Show additions" })).toBeNull();
});

it("keeps sprint insights open when changing from project scope to a saved sprint", async () => {
  const projectView = {
    ...saved.snapshots[0],
    scope: { project, sprint: null },
    report: { ...saved.snapshots[0].report, name: "Entire project" },
  };
  const user = renderDesktop({
    ...saved,
    snapshots: [projectView, ...saved.snapshots],
  });
  await user.click(await screen.findByText("Sprint report"));
  expect(
    await screen.findByText("Select a sprint to see insights"),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Sprint" }));
  await user.click(
    await screen.findByRole("menuitemradio", { name: /^Sprint 24/ }),
  );
  expect(await screen.findByText("Sprint insights unavailable")).toBeVisible();
});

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
  card.metrics[1] = {
    weight: 20,
    points: 20,
    percent: 100,
    level: "Excellent",
  };
  data.snapshots[0].kpi = card;
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await user.click(await screen.findByRole("tab", { name: "Returns (0)" }));
  expect(
    screen.getByRole("progressbar", { name: "Quality score, Excellent" }),
  ).toHaveAttribute("aria-valuenow", "1");
  expect(
    screen.getByText(/No code review or QA returns during Sprint 24/),
  ).toBeVisible();
  expect(screen.queryByText("In QA → Pending")).toBeNull();
  screen.getByRole("tab", { name: "During sprint (0)" }).focus();
  await user.keyboard("{End}");
  expect(
    screen.getByRole("tab", { name: "Before sprint (1)", selected: true }),
  ).toHaveFocus();
  expect(screen.getByText("In QA → Pending")).toBeVisible();
  expect(
    screen.getByText(/excluded from its automatic Quality score/),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: event.key }));
  expect(await screen.findByRole("dialog")).toHaveTextContent(event.key);
  expect(api.syncJira).not.toHaveBeenCalled();
}, 20000);

it("reviews the cited thread before excluding and restoring a single QA change", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  const card = scorecardSchema.parse(cards[0]);
  const event = card.observed!.automatic!.returns![0];
  const ticket = snapshot.report.tickets.find((t) => t.key === event.key)!;
  const visitIndex = ticket.visits.findIndex((v) => v.at === event.at);
  const visit = ticket.visits[visitIndex];
  const question = ticket.comments[0];
  question.answeredBy = "901";
  ticket.comments.push({
    id: "901",
    at: "2026-12-23T11:15:00Z",
    author: "Product",
    text: "Yes, this is the intended behavior.",
    reply: { id: question.id, inferred: false },
  });
  visit.sources.push({ commentId: "901", signals: ["Answer"] });
  visit.reviewedCount = 2;
  event.source = { id: "WEB-248:77:1", visitIndex };
  snapshot.kpi = scorecardSchema.parse(card);
  const excluded = structuredClone(card);
  excluded.observed!.automatic!.returns![0].excluded = true;
  excluded.baseline.qaReturns = excluded.inputs.qaReturns = 3;
  vi.mocked(api.setReturnExcluded)
    .mockResolvedValueOnce(scorecardSchema.parse(excluded))
    .mockResolvedValueOnce(card);
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await user.click(await screen.findByRole("tab", { name: "Returns (4)" }));
  expect(screen.queryByText("Exclude from Quality")).toBeNull();
  const review = screen.getByRole("button", {
    name: /Review evidence for WEB-248 · Business question/,
  });
  expect(screen.queryByText("Review evidence")).toBeNull();
  expect(within(review).getByText("Business question")).toBeVisible();
  expect(screen.getByText("Bug")).toBeVisible();
  review.focus();
  expect(review).toHaveAttribute("aria-haspopup", "dialog");
  await user.keyboard("{Enter}");
  const dialog = within(
    await screen.findByRole("dialog", { name: /Review evidence · WEB-248/ }),
  );
  expect(dialog.getByText("Business question")).toBeVisible();
  expect(dialog.getByText("In QA → Pending")).toBeVisible();
  expect(screen.getByText("Answered · #901")).toBeVisible();
  expect(screen.getByText("Yes, this is the intended behavior.")).toBeVisible();
  expect(screen.getByText(/4 QA returns this sprint/)).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: "Exclude from Quality" }),
  );
  expect(await dialog.findByText("QA · excluded by you")).toBeVisible();
  expect(api.setReturnExcluded).toHaveBeenCalledWith(
    scope,
    snapshot.report.asOf,
    event.source.id,
    true,
  );
  expect(screen.getByText(/3 QA returns this sprint/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Restore to Quality" }));
  expect(await screen.findByText(/4 QA returns this sprint/)).toBeVisible();
  expect(api.setReturnExcluded).toHaveBeenLastCalledWith(
    scope,
    snapshot.report.asOf,
    event.source.id,
    false,
  );
  await user.keyboard("{Escape}");
  await waitFor(() => expect(review).toHaveFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Exclude from Quality")).toBeNull();
  expect(api.saveKpi).not.toHaveBeenCalled();
  expect(api.syncJira).not.toHaveBeenCalled();
}, 20000);

it("excludes and restores a code review blocker independently of QA returns", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  const card = scorecardSchema.parse(cards[0]);
  const event = card.observed!.automatic!.returns![0];
  const ticket = snapshot.report.tickets.find((t) => t.key === event.key)!;
  const index = event.source!.visitIndex;
  event.from = ticket.visits[index - 1].status = "Progress review";
  ticket.visits[index].reason = "Dependency blocker";
  event.kind = "Review";
  card.baseline.reviewReturns = card.inputs.reviewReturns = 1;
  card.baseline.qaReturns = card.inputs.qaReturns = 3;
  snapshot.kpi = card;
  const excluded = structuredClone(card);
  excluded.observed!.automatic!.returns![0].excluded = true;
  excluded.baseline.reviewReturns = excluded.inputs.reviewReturns = 0;
  vi.mocked(api.setReturnExcluded)
    .mockResolvedValueOnce(excluded)
    .mockResolvedValueOnce(card);
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await user.click(await screen.findByRole("tab", { name: "Returns (4)" }));
  await user.click(screen.getByText("Progress review → Pending"));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByText("Dependency blocker")).toBeVisible();
  await user.click(
    dialog.getByRole("button", { name: "Exclude from Quality" }),
  );
  expect(
    await dialog.findByText("Code review · excluded by you"),
  ).toBeVisible();
  expect(api.setReturnExcluded).toHaveBeenCalledWith(
    scope,
    snapshot.report.asOf,
    event.source!.id,
    true,
  );
  expect(screen.getByText(/0 review · 3 QA returns this sprint/)).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "Restore to Quality" }));
  expect(
    await screen.findByText(/1 review · 3 QA returns this sprint/),
  ).toBeVisible();
  expect(api.setReturnExcluded).toHaveBeenLastCalledWith(
    scope,
    snapshot.report.asOf,
    event.source!.id,
    false,
  );
  expect(api.syncJira).not.toHaveBeenCalled();
});

it("warns when a manual review count overrides an exclusion", async () => {
  const data = structuredClone(saved);
  const card = scorecardSchema.parse(cards[0]);
  const event = card.observed!.automatic!.returns![0];
  event.kind = "Review";
  event.from = "Progress review";
  event.excluded = true;
  card.inputs.reviewReturns = 2;
  card.baseline.reviewReturns = 0;
  card.baseline.qaReturns = card.inputs.qaReturns = 3;
  data.snapshots[0].kpi = card;
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await user.click(await screen.findByRole("tab", { name: "Returns (4)" }));
  expect(
    screen.getByText(/Code review returns use a manual total/),
  ).toBeVisible();
  expect(screen.queryByText(/QA returns use a manual total/)).toBeNull();
  await user.click(screen.getByText("Progress review → Pending"));
  expect(
    screen.getByText("A manual total overrides this count."),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Restore to Quality" }),
  ).toBeVisible();
});

it("shows the Done date while retaining the original Bug evidence", async () => {
  const data = structuredClone(saved);
  const report = data.snapshots[0].report;
  const ticket = report.tickets.find((t) => t.key === "WEB-236")!;
  const bug = ticket.visits.find((v) => v.reason === "Bug")!;
  bug.resolvedAt = report.asOf;
  bug.ongoing = false;
  ticket.visits.push({
    status: "Done",
    at: report.asOf,
    completed: true,
    elapsedMs: 0,
    ongoing: true,
    reason: null,
    reviewedCount: 0,
    sources: [],
    relatedKeys: [],
  });
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "Pending review" }));
  const row = await screen.findByRole("button", { name: /^WEB-236 ·/ });
  expect(within(row).getByText("Resolved")).toBeVisible();
  expect(within(row).getByText("Bug")).toBeVisible();
  await user.click(row);
  expect(
    screen.getByText(/Ticket moved to Done/).querySelector("time"),
  ).toHaveAttribute("dateTime", report.asOf);
  expect(screen.getByText("Failure reported")).toBeVisible();
});

it("shows excluded To Do moves separately from the QA count", async () => {
  const data = structuredClone(saved);
  const card = scorecardSchema.parse(cards[0]);
  const events = card.observed!.automatic!.returns!;
  const ticket = data.snapshots[0].report.tickets.find(
    (t) => t.key === events[0].key,
  )!;
  const at = "2026-12-23T14:10:00Z";
  ticket.visits.at(-1)!.ongoing = false;
  ticket.visits.push({
    status: "To Do",
    at,
    elapsedMs: 0,
    ongoing: true,
    completed: false,
    reason: null,
    reviewedCount: 0,
    sources: [],
    relatedKeys: [],
  });
  events.push({
    ...events[0],
    at,
    to: "To Do",
    kind: "ToDo",
    source: { id: "sample-todo", visitIndex: ticket.visits.length - 1 },
  });
  data.snapshots[0].kpi = scorecardSchema.parse(card);
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "KPI Center" }));
  await user.click(await screen.findByRole("tab", { name: "Returns (5)" }));
  expect(screen.getByText("In QA → To Do")).toBeVisible();
  expect(screen.getByText("To Do · excluded")).toBeVisible();
  expect(screen.getByText(/4 QA returns this sprint/)).toBeVisible();
  await user.click(screen.getByText("In QA → To Do"));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByText("In QA → To Do")).toBeVisible();
  expect(dialog.queryByText("Exclude from Quality")).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Close" }));
  await user.click(screen.getByRole("button", { name: "Review inputs" }));
  expect(await screen.findByLabelText("QA returns")).toHaveValue(4);
  expect(screen.getByText(/Exclude moves to To Do/)).toBeVisible();
});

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
      i === 5
        ? { ...metric, percent: null, points: null, level: null }
        : metric,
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
  expect(screen.getAllByText("Logged")).toHaveLength(2);
  expect(screen.getAllByText("No log")).toHaveLength(7);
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
  expect(screen.getByRole("checkbox")).not.toBeChecked();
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

async function toggleTicketFilter(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(await screen.findByRole("button", { name: /^Filters/ }));
  await user.click(await screen.findByRole("menuitemcheckbox", { name }));
  await user.keyboard("{Escape}");
}

it("matches any selected status over 24h even after a ticket moves on", async () => {
  const data = structuredClone(saved);
  const { tickets } = data.snapshots[0].report;
  const longVisit = { elapsedMs: 25 * 3_600_000, exceedsDay: true };
  Object.assign(tickets[0].visits[1], longVisit, { status: "Progress Review" });
  Object.assign(tickets[0].visits[3], longVisit);
  Object.assign(tickets[1].visits[1], longVisit);
  Object.assign(tickets[2].visits[3], longVisit);
  Object.assign(tickets[4].visits[2], longVisit);
  Object.assign(tickets[5].visits[4], longVisit);
  const user = renderDesktop(data);
  await toggleTicketFilter(user, "Progress review");
  const table = within(screen.getByRole("table", { name: "Tickets" }));
  expect(table.getByText(tickets[0].key)).toBeVisible();
  expect(table.getAllByRole("row")).toHaveLength(2);
  await toggleTicketFilter(user, "In QA");
  await toggleTicketFilter(user, "Ready for QA");
  await toggleTicketFilter(user, "Pending");
  expect(table.getAllByRole("row")).toHaveLength(5);
  expect(table.queryByText(tickets[1].key)).toBeNull();
  await user.click(
    screen.getByRole("button", {
      name: "Remove Over 24h in one visit filter Pending",
    }),
  );
  expect(table.queryByText(tickets[5].key)).toBeNull();
  await user.type(screen.getByRole("searchbox"), tickets[5].key);
  expect(screen.getByText("No matching tickets")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(table.getAllByRole("row")).toHaveLength(tickets.length + 1);
});

it("combines ticket filters across pages and distinguishes unavailable comments from zero", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  const example = snapshot.report.tickets[0];
  snapshot.report.tickets = Array.from({ length: 12 }, (_, i) => ({
    ...example,
    key: `FILTER-${i + 1}`,
    issueType: i < 10 ? "Task" : "Bug",
    subtask: false,
    comments: [],
  }));
  snapshot.missingComments = ["FILTER-11"];
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("button", { name: "Next Page" }));
  await toggleTicketFilter(user, "Bug");
  expect(await screen.findByText("1–2 of 2 tickets")).toBeVisible();
  await toggleTicketFilter(user, "No comments");
  expect(screen.getByText("1–1 of 1 ticket")).toBeVisible();
  expect(screen.getByText("FILTER-12")).toBeVisible();
  await toggleTicketFilter(user, "Comments unavailable");
  expect(screen.getByText("1–2 of 2 tickets")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("1–10 of 12 tickets")).toBeVisible();
});

it("shows a status report and cached photo on a ticket that never entered Pending", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  const ticket = snapshot.report.tickets.find((t) =>
    t.visits.every((v) => !v.reason),
  )!;
  ticket.comments = [
    {
      id: "71",
      at: ticket.visits[0].at,
      author: "Sam Lee",
      text: "QA Result: Passed on DEV.",
      statusUpdate: true,
    },
  ];
  const photo = "data:image/png;base64,iVBORw0KGgo=";
  vi.mocked(api.openIssue).mockResolvedValue(undefined);
  snapshot.commentDocuments = {
    "71": {
      version: 1,
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: ticket.comments[0].text,
              marks: [{ type: "strong" }],
            },
          ],
        },
      ],
    },
  };
  snapshot.avatars = { images: [photo], comments: { "71": 0 }, assignees: {} };
  const user = renderDesktop(data);
  await user.click(
    await screen.findByRole("button", { name: `View ${ticket.key}` }),
  );
  const dialog = within(await screen.findByRole("dialog"));
  const article = dialog.getByRole("article");
  expect(within(article).getByText("Status")).toBeVisible();
  expect(within(article).queryByText("Pending reason source")).toBeNull();
  await waitFor(
    () =>
      expect(article.querySelector("strong")).toHaveTextContent(
        "QA Result: Passed on DEV.",
      ),
    { timeout: 15000 },
  );
  await user.click(
    dialog.getByRole("button", { name: "Reply to #71 in Jira" }),
  );
  expect(api.openIssue).toHaveBeenCalledWith(ticket.key, "71");
  const image = article.querySelector("img")!;
  expect(image).toHaveAttribute("src", photo);
  fireEvent.error(image);
  expect(within(article).getByText("SL")).toBeVisible();
  await user.click(dialog.getByRole("tab", { name: "Comments (1)" }));
  expect(within(dialog.getByRole("article")).getByText("Status")).toBeVisible();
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

it("pages linked work from the keyboard and opens only the chosen Jira key", async () => {
  const data = structuredClone(saved);
  const photo = "data:image/png;base64,iVBORw0KGgo=";
  data.snapshots[0].avatars = {
    images: [photo],
    comments: {},
    assignees: { "API-1": 0 },
  };
  const ticket = data.snapshots[0].report.tickets[0];
  const link = ticket.links[0];
  ticket.links = Array.from({ length: 6 }, (_, index) => ({
    ...link,
    key: `API-${index + 1}`,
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
  expect(table.getAllByRole("row")[1].querySelector("img")).toHaveAttribute(
    "src",
    photo,
  );
  expect(within(table.getAllByRole("row")[2]).getByText("AK")).toBeVisible();
  expect(
    row.getByText("In Progress").closest("td")?.querySelector("svg"),
  ).toBeInTheDocument();
  for (const value of ["Blocked by", "High", "Alex Kim", "In Progress"]) {
    expect(row.getByText(value)).toBeVisible();
  }
  expect(table.queryByText("API-6")).toBeNull();
  dialog.getByRole("button", { name: "Page 2" }).focus();
  await user.keyboard("{Enter}");
  expect(dialog.getByText("6–6 of 6 links")).toBeVisible();
  expect(table.queryByText("API-1")).toBeNull();
  expect(table.getByText("Unavailable")).toBeVisible();
  await user.click(table.getByRole("button", { name: /API-6/ }));
  expect(api.openIssue).toHaveBeenCalledWith("API-6", undefined);
  await user.click(dialog.getByRole("button", { name: "Previous Page" }));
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

it("opens cached details immediately and loads only the KPI inputs on demand", async () => {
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
    expect(api.refreshJira).toHaveBeenLastCalledWith(scope, fresh.report.asOf, {
      section: "metrics",
    }),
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

it("keeps both local AI entry points off by default and restores an explicit preference", async () => {
  const user = renderDesktop(saved);
  const toggle = async (enabled: boolean) => {
    await user.click(screen.getByRole("button", { name: "Jira settings" }));
    const checkbox = await screen.findByRole("checkbox", {
      name: "Enable local AI",
    });
    expect((checkbox as HTMLInputElement).checked).toBe(!enabled);
    await user.click(checkbox);
    await waitFor(() =>
      expect((checkbox as HTMLInputElement).checked).toBe(enabled),
    );
    await user.keyboard("{Escape}");
  };
  const check = async (enabled: boolean) => {
    const ticket = await screen.findByRole("button", { name: "View WEB-248" });
    expect(!!screen.queryByRole("link", { name: "User stories" })).toBe(
      enabled,
    );
    await user.click(ticket);
    const detail = within(await screen.findByRole("dialog"));
    expect(!!detail.queryByRole("button", { name: "Story review" })).toBe(
      enabled,
    );
    await user.keyboard("{Escape}");
  };
  try {
    await check(false);
    await toggle(true);
    await check(true);
    await toggle(false);
    await check(false);
  } finally {
    localStorage.removeItem("trackit.localAi");
  }
}, 15000);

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

const networkFailure = {
  kind: "network",
  message: "Cannot reach Jira right now.",
};

it("retries a background check without opening sign-in or resetting the ticket search", async () => {
  vi.mocked(api.refreshJira).mockRejectedValueOnce(networkFailure);
  const user = renderDesktop(saved);
  const retry = await screen.findByRole("button", { name: "Retry now" });
  expect(
    screen.getByText(/retry automatically with your existing connection/),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
  await user.type(screen.getByRole("searchbox"), "248");
  await user.click(retry);
  await waitFor(() =>
    expect(screen.queryByText(/Cannot reach Jira/)).toBeNull(),
  );
  expect(api.refreshJira).toHaveBeenCalledTimes(2);
  expect(api.syncJira).not.toHaveBeenCalled();
  expect(api.connectJira).not.toHaveBeenCalled();
  expect(screen.getByRole("searchbox")).toHaveValue("248");
  expect(screen.getByText("WEB-248")).toBeVisible();
});

it("automatically recovers a failed check when connectivity returns", async () => {
  vi.mocked(api.refreshJira).mockRejectedValueOnce(networkFailure);
  renderDesktop(saved);
  await screen.findByRole("button", { name: "Retry now" });
  onlineManager.setOnline(false);
  onlineManager.setOnline(true);
  await waitFor(() => expect(api.refreshJira).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.queryByText(/Cannot reach Jira/)).toBeNull(),
  );
  expect(api.connectJira).not.toHaveBeenCalled();
});

it("retries a manual import with its original scope and keeps automatic checks off", async () => {
  localStorage.setItem("trackit.autoRefresh", "off");
  vi.mocked(api.syncJira)
    .mockRejectedValueOnce(networkFailure)
    .mockResolvedValueOnce(saved);
  const user = renderDesktop(saved);
  await user.click(
    await screen.findByRole("button", { name: "Refresh from Jira" }),
  );
  expect(screen.queryByText(/retry automatically/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
  await user.click(await screen.findByRole("button", { name: "Retry now" }));
  expect(api.syncJira).toHaveBeenCalledTimes(2);
  expect(api.syncJira).toHaveBeenLastCalledWith(scope, expect.any(Function));
  expect(api.connectJira).not.toHaveBeenCalled();
  expect(api.refreshJira).not.toHaveBeenCalled();
  expect(screen.queryByText(/Cannot reach Jira/)).toBeNull();
});

it("clears a failed automatic check after a successful full refresh", async () => {
  vi.mocked(api.refreshJira).mockRejectedValue(networkFailure);
  vi.mocked(api.syncJira).mockResolvedValue(saved);
  const user = renderDesktop(saved);
  await screen.findByRole("button", { name: "Retry now" });
  await user.click(screen.getByRole("button", { name: "Refresh from Jira" }));
  await screen.findByText(/Checked just now/);
  expect(screen.queryByText(/Cannot reach Jira/)).toBeNull();
  expect(api.refreshJira).toHaveBeenCalledOnce();
});

it("offers sign-in for a rejected credential without discarding the saved workspace", async () => {
  vi.mocked(api.refreshJira).mockRejectedValueOnce({
    kind: "authentication",
    message: "Jira rejected the credentials.",
  });
  const user = renderDesktop(saved);
  await user.click(await screen.findByRole("button", { name: "Reconnect" }));
  expect(await screen.findByRole("textbox", { name: "Jira site" })).toHaveValue(
    saved.site,
  );
  expect(api.disconnectJira).not.toHaveBeenCalled();
  expect(api.connectJira).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(screen.getByText("WEB-248")).toBeVisible();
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
  expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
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

it("reviews repeat visits independently and opens the full discussion without losing filters", async () => {
  const data = structuredClone(saved);
  const report = data.snapshots[0].report;
  const ticket = report.tickets.find((item) => item.key === "WEB-243")!;
  const first = ticket.visits.find((visit) => visit.reason)!;
  ticket.visits[ticket.visits.length - 1].ongoing = false;
  first.reviewedCount = 3;
  ticket.visits.push({
    ...first,
    at: "2026-12-23T14:00:00Z",
    elapsedMs: 3600000,
    ongoing: true,
    reason: "Missing access",
    explanation: "Testing requires permissions.",
    sources: [{ commentId: "123", signals: ["Access needed"] }],
    reviewedCount: 3,
  });
  ticket.comments.push(
    {
      id: "123",
      author: "QA",
      at: "2026-12-23T12:14:00Z",
      text: "Please grant access.",
    },
    {
      id: "124",
      author: "Developer",
      at: "2026-12-23T14:01:00Z",
      text: "Checking now.",
    },
  );
  report.pendingCount++;
  report.reasons.push({ reason: "Missing access", count: 1 });
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "Pending review" }));
  const search = await screen.findByRole("searchbox", {
    name: "Search Pending tickets",
  });
  await user.type(search, "mobile");
  const visits = () => screen.getAllByRole("button", { name: /^WEB-243 ·/ });
  expect(visits()).toHaveLength(2);
  expect(visits()[0]).toHaveTextContent("Missing access");
  expect(screen.queryByText("WEB-248")).toBeNull();
  const firstRow = visits()[0];
  await user.click(firstRow);
  expect(firstRow).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Please grant access.")).toBeVisible();
  expect(screen.queryByText("Checking now.")).toBeNull();
  expect(screen.queryByText(/Can you share the device size/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Visit context (2)" }));
  expect(screen.getByText("Checking now.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "All comments (3)" }));
  expect(screen.getByText(/Can you share the device size/)).toBeVisible();
  expect(screen.getAllByText("Pending reason source")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Open discussion" }));
  const dialog = within(
    await screen.findByRole("dialog", { name: ticket.title }),
  );
  expect(dialog.getByText(/Can you share the device size/)).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(firstRow).toHaveAttribute("aria-expanded", "true");
  expect(search).toHaveValue("mobile");
  await user.click(screen.getByRole("button", { name: "Ongoing only" }));
  expect(visits()).toHaveLength(1);
  expect(visits()[0]).toHaveTextContent("Missing access");
  await user.click(screen.getByRole("button", { name: "Ongoing only" }));
  await user.click(screen.getByRole("button", { name: "Sort Pending visits" }));
  await user.click(
    await screen.findByRole("menuitemradio", { name: "Longest first" }),
  );
  expect(visits()[0]).toHaveTextContent("Clarification");
  await user.click(visits()[0]);
  expect(screen.getByText(/Can you share the device size/)).toBeVisible();
  // The access request was posted during the first visit but explains only the second.
  await user.click(screen.getByRole("button", { name: "Visit context (2)" }));
  expect(screen.getByText("Please grant access.")).toBeVisible();
  expect(screen.getAllByText("Pending reason source")).toHaveLength(1);
  await user.click(visits()[1]);
  expect(visits()[0]).toHaveAttribute("aria-expanded", "false");
  expect(visits()[1]).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByText(/Can you share the device size/)).toBeNull();
  expect(screen.getByText("Access needed")).toBeVisible();
  await user.click(visits()[1]);
  expect(visits()[1]).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Please grant access.")).toBeNull();
  await user.type(search, "zzz");
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(search).toHaveValue("");
  expect(screen.getByText("WEB-248")).toBeVisible();
});

it("keeps a cited reply with its parent and later replies across visits and comment pages", async () => {
  const data = structuredClone(saved);
  const ticket = data.snapshots[0].report.tickets.find(
    (item) => item.key === "WEB-243",
  )!;
  const cited = ticket.comments[0];
  cited.reply = { id: "parent", inferred: false };
  ticket.comments.unshift({
    id: "parent",
    author: "Developer",
    at: "2026-12-23T09:30:00Z",
    text: "Which screen?",
  });
  ticket.comments.push(
    ...Array.from({ length: 9 }, (_, index) => ({
      id: `extra-${index}`,
      author: "QA",
      at: "2026-12-23T11:00:00Z",
      text: `Other topic ${index}`,
    })),
    {
      id: "answer",
      author: "Developer",
      at: "2026-12-23T12:30:00Z",
      text: "Try the mobile menu.",
      reply: { id: cited.id, inferred: false },
    },
    {
      id: "thanks",
      author: "QA",
      at: "2026-12-23T12:40:00Z",
      text: "Verified on mobile.",
      reply: { id: "answer", inferred: true },
    },
  );
  ticket.visits.find((visit) => visit.reason)!.reviewedCount =
    ticket.comments.length;
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "Pending review" }));
  await user.click(await screen.findByRole("button", { name: /^WEB-243 ·/ }));
  expect(screen.queryByText("Which screen?")).toBeNull();
  const replies = screen.getByRole("button", { name: "With replies (4)" });
  replies.focus();
  await user.keyboard("{Enter}");
  expect(replies).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Which screen?")).toBeVisible();
  expect(
    screen.getByText("Try the mobile menu.").closest("article"),
  ).toHaveAttribute("data-reply");
  expect(screen.getByText("Verified on mobile.")).toBeVisible();
  expect(screen.getByText("Likely reply to #answer")).toBeVisible();
  expect(screen.queryByText("Other topic 0")).toBeNull();
  expect(screen.getAllByText("Pending reason source")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "All comments (13)" }));
  expect(screen.getByText("Other topic 0")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Next Page" }));
  expect(screen.getByText("Verified on mobile.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Cited (1)" }));
  expect(screen.getByText(/Can you share the device size/)).toBeVisible();
  expect(screen.queryByText("Verified on mobile.")).toBeNull();
});

it("pages Pending review and clamps on refresh", async () => {
  const data = structuredClone(saved);
  const snapshot = data.snapshots[0];
  const ticket = snapshot.report.tickets[0];
  snapshot.report.tickets = Array.from({ length: 11 }, (_, i) => ({
    ...ticket,
    key: `PAGE-${i + 1}`,
  }));
  const user = renderDesktop(data);
  await user.click(await screen.findByRole("link", { name: "Pending review" }));
  expect(await screen.findByText("1–10 of 11 tickets")).toBeVisible();
  const region = screen.getByRole("region", { name: "Pending review tickets" });
  expect(region).toHaveAttribute("tabindex", "0");
  expect(within(region).getByText("PAGE-1")).toBeVisible();
  expect(
    within(region).queryByRole("button", { name: "Next Page" }),
  ).toBeNull();
  expect(screen.queryByText("PAGE-11")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Next Page" }));
  expect(screen.getByText("PAGE-11")).toBeVisible();
  expect(screen.queryByText("PAGE-1")).toBeNull();
  const pageRow = screen.getByRole("button", { name: /^PAGE-11 ·/ });
  await user.click(pageRow);
  expect(pageRow).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(pageRow);
  expect(pageRow).toHaveAttribute("aria-expanded", "false");
  vi.mocked(api.syncJira).mockResolvedValue(saved);
  await user.click(screen.getByRole("button", { name: "Refresh from Jira" }));
  expect(await screen.findByText("WEB-248")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Next Page" })).toBeNull();
});

it("sorts the whole result and returns to the first page when filtering from another page", async () => {
  const workspace = structuredClone(saved);
  const report = workspace.snapshots[0].report;
  const example = report.tickets[0];
  report.tickets = Array.from({ length: 51 }, (_, index) => ({
    ...example,
    key: `TEST-${index + 1}`,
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

it("shares one check across pages and reuses a complete ticket after closing it", async () => {
  const data = structuredClone(saved);
  const user = renderDesktop(data);
  const button = await screen.findByRole("button", { name: "View WEB-248" });
  const finish = pendingCheck();
  await user.click(button);
  await screen.findByRole("status", { name: "Loading description" });
  const updated = structuredClone(data.snapshots[0]);
  updated.ticketDetails = {
    "WEB-248": {
      description: "Already saved",
      assignee: null,
      reporter: null,
      sprints: [],
      components: [],
      originalSeconds: null,
      spentSeconds: null,
      remainingSeconds: null,
      parent: null,
    },
  };
  finish(updated);
  await screen.findByText("Already saved");
  await user.keyboard("{Escape}");
  await user.click(await screen.findByRole("link", { name: "Pending review" }));
  await user.click(await screen.findByRole("link", { name: "Overview" }));
  await user.click(await screen.findByRole("button", { name: "View WEB-248" }));
  await screen.findByText("Already saved");
  expect(api.refreshJira).toHaveBeenCalledTimes(2);
  expect(api.syncJira).not.toHaveBeenCalled();
});
