import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { makeRouter } from "@/router";
import * as api from "@/services/workspace";
import synthetic from "@/fixtures/workspace.json";
import {
  workspaceSchema,
  type Project,
  type WorkspaceData,
} from "@/types/workspace";

vi.mock("@/services/workspace", async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  loadWorkspace: vi.fn(),
  connectJira: vi.fn(),
  disconnectJira: vi.fn(),
  syncJira: vi.fn(),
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
beforeEach(() => vi.resetAllMocks());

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
  expect(table.getAllByRole("row")).toHaveLength(51);
  await user.click(table.getByRole("button", { name: "Total time" }));
  expect(table.getAllByRole("row")[1]).toHaveTextContent("TEST-51");
  await user.click(screen.getByRole("button", { name: "Next Page" }));
  expect(table.getAllByRole("row")).toHaveLength(2);
  expect(table.getAllByRole("row")[1]).toHaveTextContent("TEST-1");
  await user.type(screen.getByRole("searchbox"), "TEST-51");
  expect(await table.findByText("TEST-51")).toBeVisible();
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
