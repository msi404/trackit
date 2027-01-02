import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import linked from "@/fixtures/linked.json";
import fixtures from "@/fixtures/workspace.json";
import {
  linkedTicketSchema,
  type Ticket,
  workspaceSchema,
} from "@/types/workspace";
import { DashboardContext } from "./context";
import { TimeProvider } from "./Duration";
import TicketDetail from "./TicketDetail";

function showTicket(
  unavailable = false,
  additionalSources = false,
  longHistory = false,
) {
  const report = workspaceSchema.parse(fixtures)[0];
  const ticket = report.tickets[0];
  const at = (seconds: number) => new Date(seconds * 1000).toISOString();
  const note = (seconds: number, author: string, text: string) => ({
    id: String(seconds),
    at: at(seconds),
    author,
    text,
  });
  const correction = note(
    40,
    "Developer",
    "I moved this to Pending by mistake.",
  );
  const qa = note(
    500,
    "QA",
    `Verification failed. ${"Test details. ".repeat(35)}`,
  );
  ticket.comments = unavailable
    ? []
    : [
        correction,
        qa,
        {
          ...note(
            900,
            "Developer",
            "@QA Team Waiting for the backend.\nqa@example.test",
          ),
          mentions: [[0, 8]],
          reply: { id: qa.id, inferred: true },
        },
        {
          ...note(4100, "Reviewer", "The fix has shipped."),
          statusUpdate: true,
          reply: { id: qa.id, inferred: false },
        },
        {
          ...note(5200, "Reviewer", "Confirmed after completion."),
          reply: { id: "4100", inferred: false },
        },
      ];
  ticket.visits = [
    "Pending",
    "In development",
    "Progress review",
    "Pending",
    "Done",
  ].map((status, index) => ({
    at: at([0, 5, 15, 100, 5200][index]),
    status,
    elapsedMs: [5, 10, 85, 5100, 0][index] * 1000,
    completed: status === "Done",
    ongoing: false,
    reason: index === 0 ? "Accidental move" : index === 3 ? "Bug" : null,
    area: !unavailable && index === 3 ? "Backend" : undefined,
    relatedKeys: !unavailable && index === 3 ? ["API-126"] : [],
    reviewedCount: status === "Pending" ? ticket.comments.length : 0,
    sources: unavailable
      ? []
      : index === 0
        ? [{ commentId: correction.id, signals: ["Accidental move"] }]
        : index === 3
          ? [
              { commentId: qa.id, signals: ["Failure reported"] },
              { commentId: "900", signals: ["Backend", "Blocking dependency"] },
              { commentId: "4100", signals: ["Follow-up"] },
            ]
          : [],
    explanation:
      index === 0
        ? "Accidental change"
        : index === 3
          ? "A failed test and a backend dependency were reported."
          : undefined,
  }));
  if (additionalSources) {
    ticket.comments.splice(4, 0, note(4800, "QA", "Retest passed."));
    ticket.visits[3].sources.push({
      commentId: "4800",
      signals: ["Follow-up"],
    });
    for (const v of ticket.visits) {
      if (v.reason) v.reviewedCount = ticket.comments.length;
    }
  }
  if (longHistory) {
    ticket.visits.splice(
      2,
      0,
      ...Array.from({ length: 10 }, (_, i) => ({
        ...ticket.visits[1],
        at: at(6 + i),
        status: i % 2 ? "In development" : "Code review",
        elapsedMs: i === 9 ? 0 : 1000,
      })),
    );
    ticket.visits[1].elapsedMs = 1000;
    ticket.comments.unshift(
      ...Array.from({ length: 10 }, (_, i) => note(20 + i, "QA", `Check ${i}`)),
    );
    ticket.comments[10].reply = { id: "29", inferred: false };
    ticket.visits[0].sources.unshift(
      ...ticket.comments.slice(0, 5).map((comment) => ({
        commentId: comment.id,
        signals: ["Follow-up"],
      })),
    );
    for (const v of ticket.visits) {
      if (v.reason) v.reviewedCount = ticket.comments.length;
    }
  }
  ticket.totals = [
    { status: "Pending", elapsedMs: 5105000 },
    { status: "Progress review", elapsedMs: 85000 },
    { status: "In development", elapsedMs: 10000 },
  ];
  ticket.totalMs = 5200000;
  ticket.leadTime = {
    startIndex: 0,
    endIndex: ticket.visits.length - 1,
    totalMs: ticket.totalMs,
    totals: ticket.totals,
  };
  ticket.cycleTime = ticket.leadTime;
  return renderTicket(ticket, unavailable);
}

function renderTicket(ticket: Ticket, unavailable = false) {
  const report = workspaceSchema.parse(fixtures)[0];
  report.tickets = [ticket];
  const user = userEvent.setup();
  render(
    <TimeProvider>
      <DashboardContext
        value={{
          report,
          editing: false,
          setEditing: () => {},
          refreshing: false,
          open: () => {},
          sample: false,
          status: "",
          filter: () => {},
          activityDate: (iso) => iso,
          missingComments: unavailable ? [ticket.key] : [],
        }}
      >
        <TicketDetail ticket={ticket} close={() => {}} />
      </DashboardContext>
    </TimeProvider>,
  );
  return user;
}

it("switches the status breakdown and remembers the time selection", async () => {
  const result = linkedTicketSchema.parse(linked[0]);
  if (!("ticket" in result)) throw new Error("Expected linked ticket history");
  const user = renderTicket(result.ticket);
  try {
    const lead = within(screen.getByRole("tabpanel", { name: "Lead time" }));
    expect(lead.getByText("5h")).toBeVisible();
    await user.click(lead.getByRole("button", { name: /^To Do ·/ }));
    expect(
      screen.getByRole("button", { name: "Show all visits" }),
    ).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Cycle time" }));
    const cycle = within(screen.getByRole("tabpanel", { name: "Cycle time" }));
    expect(cycle.queryByText("To Do")).toBeNull();
    expect(
      cycle.getByText(/From first active status · In Progress/),
    ).toBeVisible();
    expect(
      cycle.getByRole("button", { name: /In Progress · 3h 30m/ }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Show all visits" }),
    ).toBeNull();
    expect(localStorage.getItem("trackit.ticketTime")).toBe("cycleTime");
  } finally {
    localStorage.removeItem("trackit.ticketTime");
  }
});

it("explains when the cycle has no recorded start", async () => {
  const ticket = workspaceSchema.parse(fixtures)[0].tickets[0];
  ticket.cycleTime = null;
  const user = renderTicket(ticket);
  try {
    await user.click(screen.getByRole("tab", { name: "Cycle time" }));
    expect(screen.getByText(/No active status was recorded/)).toBeVisible();
  } finally {
    localStorage.removeItem("trackit.ticketTime");
  }
});

it("keeps all visits and evidence in one continuous history while paging the Comments tab", async () => {
  const user = showTicket(false, false, true);
  const history = within(screen.getByRole("list", { name: "Status history" }));
  expect(history.getAllByRole("listitem")).toHaveLength(15);
  expect(history.getAllByRole("article")).toHaveLength(15);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByRole("button", { name: /per page/ })).toBeNull();
  await user.click(history.getByRole("button", { name: "Show 3 more" }));
  await user.click(history.getByRole("button", { name: /Show source #40 / }));
  expect(screen.getByText(/by mistake/).closest("article")).toHaveFocus();
  await user.click(screen.getByRole("tab", { name: "Comments (15)" }));
  const comments = within(screen.getByRole("region", { name: "All comments" }));
  expect(comments.getAllByRole("article")).toHaveLength(10);
  await user.click(comments.getByRole("button", { name: "Next Page" }));
  expect(comments.getAllByRole("article")).toHaveLength(5);
  expect(comments.getByText(/by mistake/)).toBeVisible();
  expect(comments.getByText("Reply to #29")).toBeVisible();
  expect(comments.getAllByRole("article")[0]).not.toHaveAttribute("data-reply");
  await user.click(screen.getByRole("tab", { name: "History" }));
  await user.click(screen.getByRole("button", { name: /^Pending ·/ }));
  expect(
    within(screen.getByRole("list", { name: "Status history" })).getAllByRole(
      "listitem",
    ),
  ).toHaveLength(2);
});

it("connects adjacent replies within a visit and highlights only Jira mentions", async () => {
  const user = showTicket();
  const check = (region: HTMLElement) => {
    const view = within(region);
    const [, parent, first, sibling, nextVisit] = view.getAllByRole("article");
    expect(parent).not.toHaveAttribute("data-reply");
    expect(first).toHaveAttribute("data-reply");
    expect(sibling).toHaveAttribute("data-reply");
    expect(nextVisit).not.toHaveAttribute("data-reply");
    expect(view.getByText("Likely reply to #500")).toBeVisible();
    expect(view.getByText("Reply to #4100")).toBeVisible();
    expect(first.querySelectorAll("mark")).toHaveLength(1);
    expect(first.querySelector("mark")).toHaveTextContent("@QA Team");
    expect(first.querySelector("p")?.textContent).toBe(
      "@QA Team Waiting for the backend.\nqa@example.test",
    );
  };
  check(screen.getByRole("list", { name: "Status history" }));
  await user.click(screen.getByRole("tab", { name: "Comments (5)" }));
  check(screen.getByRole("region", { name: "All comments" }));
});

it("shows the full conversation once, including later replies and comments at completion", async () => {
  const user = showTicket();
  const history = within(screen.getByRole("list", { name: "Status history" }));
  const visits = history.getAllByRole("listitem");
  expect(history.getAllByRole("article")).toHaveLength(5);
  expect(within(visits[2]).getByText(/by mistake/)).toBeVisible();
  await user.click(
    within(visits[0]).getByRole("button", { name: /Show source/ }),
  );
  expect(within(visits[2]).getByRole("article")).toHaveFocus();
  const second = within(visits[3]);
  expect(second.getByText(/Verification failed/)).toBeVisible();
  expect(second.getByText("3 cited · 5 comments reviewed")).toBeVisible();
  const analysis = within(
    second.getByRole("region", { name: "Pending analysis" }),
  );
  expect(analysis.getByText("Backend")).toBeVisible();
  expect(second.getByText("API-126")).toBeVisible();
  const evidence = within(second.getAllByRole("article")[1]).getByRole(
    "group",
    {
      name: "Pending evidence",
    },
  );
  expect(within(evidence).getByText("Backend")).toBeVisible();
  expect(within(evidence).getByText("Blocking dependency")).toBeVisible();
  const reply = second.getByRole("button", { name: /Show source #900/ });
  reply.focus();
  await user.keyboard("{Enter}");
  expect(second.getAllByRole("article")[1]).toHaveFocus();
  expect(within(visits[3]).getByText(/Waiting for the backend/)).toBeVisible();
  expect(within(visits[3]).getByText(/fix has shipped/)).toBeVisible();
  expect(within(visits[4]).getByText(/after completion/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: /^Pending ·/ }));
  expect(history.getByText(/by mistake/)).toBeVisible();
  expect(history.getAllByRole("article")).toHaveLength(4);
  expect(history.queryByRole("button", { name: /Show source/ })).toBeNull();
  await user.click(screen.getByRole("tab", { name: "Comments (5)" }));
  const thread = within(screen.getByRole("region", { name: "All comments" }));
  expect(thread.getAllByRole("article")).toHaveLength(5);
  expect(thread.getAllByText("Pending reason source")).toHaveLength(4);
  const update = within(
    thread.getByText("The fix has shipped.").closest("article")!,
  );
  expect(update.getByText("Status")).toBeVisible();
  expect(update.getByText("Pending reason source")).toBeVisible();
  expect(thread.getByText(/after completion/)).toBeVisible();
});

it("switches ticket tabs with the arrow keys and preserves the history filter", async () => {
  const user = showTicket();
  expect(
    screen.getByRole("tab", { name: "History", selected: true }),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: /^Pending/ }));
  const history = screen.getByRole("tab", { name: "History", selected: true });
  const activity = within(history.closest<HTMLElement>('[role="tablist"]')!);
  const tabs = activity.getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "History",
    "Comments (5)",
    "Linked work items (1)",
  ]);
  expect(tabs[0]).toBe(history);
  expect(screen.getByRole("heading", { name: "Status history" })).toBeVisible();
  history.focus();
  await user.keyboard("{ArrowRight}");
  expect(
    await screen.findByRole("tabpanel", { name: "Comments (5)" }),
  ).toBeVisible();
  expect(activity.getByRole("tab", { selected: true })).toHaveFocus();
  await user.keyboard("{ArrowLeft}");
  expect(
    await screen.findByRole("tabpanel", { name: "History" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Show all visits" })).toBeVisible();
});

it("opens the current status history from the pinned details bar", async () => {
  const user = showTicket();
  await user.click(screen.getByRole("tab", { name: "Comments (5)" }));
  await user.click(
    screen.getByRole("button", { name: "View history for Done" }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "View visits to Done" }),
  );
  expect(
    screen.getByRole("tab", { name: "History", selected: true }),
  ).toBeVisible();
  const history = within(screen.getByRole("list", { name: "Status history" }));
  expect(history.getAllByRole("listitem")).toHaveLength(1);
  expect(history.getByText("Done")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Show all visits" }));
  expect(history.getAllByRole("listitem")).toHaveLength(5);
});

it("distinguishes unavailable comments from a complete empty conversation", async () => {
  const user = showTicket(true);
  await user.click(screen.getByRole("tab", { name: "Comments" }));
  expect(
    screen.getByText(/Comments unavailable in this snapshot/),
  ).toBeVisible();
  expect(screen.queryByText(/No visible comments/)).toBeNull();
});
it("expands every cited reply in long discussions and jumps to the last source", async () => {
  const user = showTicket(false, true);
  const history = within(screen.getByRole("list", { name: "Status history" }));
  const review = within(
    history.getAllByRole("region", { name: "Pending analysis" })[1],
  );
  expect(review.getByText("4 cited · 6 comments reviewed")).toBeVisible();
  const more = review.getByRole("button", { name: "Show 1 more" });
  expect(more).toHaveAttribute("aria-expanded", "false");
  await user.click(more);
  expect(review.getAllByRole("button", { name: /Show source/ })).toHaveLength(
    4,
  );
  await user.click(review.getByRole("button", { name: /Show source #4800/ }));
  expect(history.getByText("Retest passed.").closest("article")).toHaveFocus();
  expect(history.getAllByRole("article")).toHaveLength(6);
  await user.click(review.getByRole("button", { name: "Show less" }));
  expect(
    review.queryByRole("button", { name: /Show source #4800/ }),
  ).toBeNull();
});
