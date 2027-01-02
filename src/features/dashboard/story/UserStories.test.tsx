import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { stories } from "@/fixtures/planning";
import {
  generateSubtasks,
  listStories,
  type Plan,
  planningDetail,
} from "@/services/planning";
import { previewAttachment } from "@/services/workspace";
import UserStories from "./UserStories";

vi.mock("../context", () => ({
  useDashboard: () => ({
    sample: true,
    snapshot: {
      scope: {
        project: { id: "12", key: "WEB", name: "Portal" },
        sprint: null,
      },
    },
  }),
}));
vi.mock("@/services/story", () => ({
  storyModels: async () => [{ name: "qwen3.5:9b", bytes: 6e9, vision: true }],
}));
vi.mock("@/services/planning", async (original) => ({
  ...(await original<typeof import("@/services/planning")>()),
  generateSubtasks: vi.fn(),
  listStories: vi.fn(
    (await original<typeof import("@/services/planning")>()).listStories,
  ),
  planningDetail: vi.fn(
    (await original<typeof import("@/services/planning")>()).planningDetail,
  ),
}));
vi.mock("@/services/workspace", async (original) => ({
  ...(await original<typeof import("@/services/workspace")>()),
  previewAttachment: vi.fn(),
}));

const story = stories({
  project: { id: "12", key: "WEB", name: "Portal" },
  sprint: null,
})[0];
const plan: Plan = {
  drafts: [
    {
      title: "Add address form",
      source: story.criteria[0],
      objective: "Save a new address.",
      scope: ["Add street and city inputs."],
      criteria: ["City is required."],
      tests: ["Submit without a city and verify the error."],
      dependencies: ["WEB-313"],
      questions: ["Which countries are supported?"],
    },
  ],
  questions: ["Is this available to guests?"],
};
const mount = (client: QueryClient) =>
  render(
    <QueryClientProvider client={client}>
      <UserStories />
    </QueryClientProvider>,
  );
const setup = async () => {
  const user = userEvent.setup();
  mount(new QueryClient());
  await screen.findByText(story.description);
  return user;
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("collapses only long descriptions and resets the preview when switching stories", async () => {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
    function (this: Element) {
      return this.classList.contains("ticket-prose") &&
        this.textContent === story.description
        ? 720
        : 100;
    },
  );
  const user = await setup();
  const expand = button("Show full description");
  const documentBody = document.getElementById(
    expand.getAttribute("aria-controls") ?? "",
  );
  expect(documentBody).toHaveAttribute("data-collapsed", "true");
  await user.click(expand);
  expect(button("Show less")).toHaveAttribute("aria-expanded", "true");
  expect(documentBody).toHaveAttribute("data-collapsed", "false");
  await user.click(button("Show less"));
  expect(documentBody).toHaveAttribute("data-collapsed", "true");
  await user.click(expand);
  await user.click(button(/WEB-239/));
  await screen.findByRole("heading", { name: "Description" });
  expect(
    screen.queryByRole("button", { name: /Show full description|Show less/ }),
  ).toBeNull();
  await user.click(button(/WEB-312/));
  expect(
    await screen.findByRole("button", { name: "Show full description" }),
  ).toHaveAttribute("aria-expanded", "false");
});

it("renders the story, preview, fields and progress separately from linked work", async () => {
  vi.mocked(generateSubtasks).mockResolvedValue(plan);
  const sample = await planningDetail(
    { project: { id: "12", key: "WEB", name: "Portal" }, sprint: null },
    story.key,
    true,
  );
  const child = sample.existing?.[0];
  if (!child) throw new Error("Missing fixture subtask");
  vi.mocked(planningDetail).mockResolvedValueOnce({
    ...sample,
    extra: [["Complexity", "M"]],
    description: {
      text: story.description,
      document: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "User Story" }],
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: story.description }],
          },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableCell",
                    content: [
                      {
                        type: "paragraph",
                        content: [{ type: "text", text: "المدينة" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "mediaSingle",
            content: [
              {
                type: "media",
                attrs: { type: "file", id: "42", collection: "" },
              },
            ],
          },
        ],
      },
    },
    images: [{ id: "42", name: "Address.png", inline: true }],
    existing: Array.from({ length: 6 }, (_, i) => ({
      ...child,
      key: `WEB-${i + 1}`,
      assignee: "Sam",
      status: i < 5 ? "Done" : "Open",
      statusCategory: i < 5 ? "done" : "toDo",
    })),
    progress: { done: 5, todo: 1, active: 0, unknown: 0 },
    points: { "WEB-1": 3 },
    links: [{ ...child, key: "WEB-50", relation: "relates to" }],
  });
  vi.mocked(previewAttachment).mockResolvedValue({
    src: "data:image/png;base64,iVBORw0KGgo=",
    reduced: false,
  });
  const user = await setup();
  await screen.findByRole("heading", { name: "User Story" });
  expect(screen.getByRole("cell", { name: "المدينة" })).toBeVisible();
  expect(screen.getByText("Complexity")).toBeVisible();
  await user.click(button("Hide details"));
  expect(screen.queryByText("Complexity")).toBeNull();
  await user.click(button("Show details"));
  expect(screen.getByText("83% Done · 5 of 6")).toBeVisible();
  const children = within(
    screen.getByRole("table", { name: "Subtasks for WEB-312" }),
  );
  expect(children.getByText("3")).toBeVisible();
  expect(children.queryByText("WEB-6")).toBeNull();
  await user.click(button(/Show more subtasks/));
  expect(children.getByText("WEB-6")).toBeVisible();
  expect(screen.getByText("relates to")).toBeVisible();
  await user.click(
    await screen.findByRole("button", { name: "Preview Address.png" }),
  );
  await user.click(await screen.findByRole("button", { name: "Zoom in" }));
  expect(previewAttachment).toHaveBeenCalledWith(story.key, "42");
  expect(previewAttachment).toHaveBeenCalledTimes(1);
  await user.keyboard("{Escape}");
  await user.click(button("Generate subtasks"));
  expect(
    vi.mocked(generateSubtasks).mock.calls[0][0].input.existing[0],
  ).toEqual({ key: "WEB-1", title: child.title });
});

it("uses the selected story, requirements, existing work and focus and copies a formatted read-only draft", async () => {
  vi.mocked(generateSubtasks).mockResolvedValue(plan);
  const user = await setup();
  await user.click(button("Frontend"));
  expect(
    screen.getByText(
      /Title · Parent story · Objective .* Questions to confirm/,
    ),
  ).toBeVisible();
  expect(screen.queryByText("View template")).toBeNull();
  await user.click(button("Generate subtasks"));
  const article = await screen.findByRole("article", {
    name: "Add address form",
  });
  const draft = within(article);
  expect(
    draft.getByRole("heading", { name: "Add address form" }),
  ).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(article.querySelector("[contenteditable=true]")).toBeNull();
  for (const label of [
    "Objective",
    "Scope",
    "Acceptance criteria",
    "QA scenarios",
    "Dependencies",
    "Questions to confirm",
  ]) {
    expect(draft.getByRole("heading", { name: label })).toBeVisible();
  }
  expect(
    draft.getByText(plan.drafts[0].criteria[0]).closest("ul"),
  ).toBeVisible();
  expect(draft.getByText(plan.drafts[0].tests[0]).closest("ol")).toBeVisible();
  expect(vi.mocked(generateSubtasks).mock.calls[0][0]).toEqual({
    model: "qwen3.5:9b",
    input: {
      title: story.title,
      focus: "Frontend",
      requirements: [story.description, ...story.criteria].join("\n"),
      existing: story.existing,
    },
  });
  expect(screen.getByText(story.criteria[0])).toBeVisible();
  await user.click(button("Copy title"));
  expect(await navigator.clipboard.readText()).toBe("Add address form");
  await user.click(button("Copy description"));
  const description = await navigator.clipboard.readText();
  expect(description).toContain(plan.drafts[0].objective);
  expect(description).toContain(plan.drafts[0].tests[0]);
  expect(description).not.toContain(plan.questions[0]);
  await user.click(button("Copy all"));
  const copied = await navigator.clipboard.readText();
  for (const text of [
    "Add address form",
    "WEB-312",
    "Objective",
    "Scope",
    "Acceptance criteria",
    "QA scenarios",
    "WEB-313",
    "Which countries are supported?",
    "Is this available to guests?",
  ])
    expect(copied).toContain(text);
  await user.click(button("Story details"));
  expect(
    screen.getByText(
      /Title · Parent story · Objective .* Questions to confirm/,
    ),
  ).toBeVisible();
  vi.mocked(generateSubtasks).mockResolvedValueOnce({
    drafts: [
      {
        ...plan.drafts[0],
        title: "Revised form",
        dependencies: [],
        questions: [],
        tests: [
          "Action: Submit the form. Expected result: The address is saved.",
        ],
      },
    ],
    questions: [],
  });
  await user.click(button("Regenerate subtasks"));
  const revised = within(
    await screen.findByRole("article", { name: "Revised form" }),
  );
  expect(revised.queryByText("Dependencies")).toBeNull();
  expect(revised.queryByText("Questions to confirm")).toBeNull();
  expect(revised.getByText("Expected result:").tagName).toBe("STRONG");
  await user.click(
    await screen.findByRole("button", { name: "Restore previous version" }),
  );
  expect(
    screen.getByRole("article", { name: "Add address form" }),
  ).toBeVisible();
});
it("keeps focus choices and late replies with their own story while filtering", async () => {
  let finish: (plan: Plan) => void = () => {};
  vi.mocked(generateSubtasks).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const user = await setup();
  expect(screen.queryByLabelText("Focus instructions")).toBeNull();
  expect(screen.queryByRole("button", { name: "Custom" })).toBeNull();
  await user.click(button("Backend"));
  await user.click(button("Generate subtasks"));
  await user.click(screen.getByLabelText("No subtasks"));
  await screen.findByText("No subtasks yet.");
  finish(plan);
  await screen.findByText("Read-only drafts · Jira stays read-only");
  expect(button("Full story")).toHaveAttribute("aria-pressed", "true");
  expect(
    screen.queryByRole("article", { name: "Add address form" }),
  ).toBeNull();
  await user.click(screen.getByLabelText("No subtasks"));
  expect(
    await screen.findByRole("article", { name: "Add address form" }),
  ).toBeVisible();
  await user.click(button("Story details"));
  expect(
    await screen.findByRole("button", { name: "Backend" }),
  ).toHaveAttribute("aria-pressed", "true");
});
it("preserves the Jira story after a failed attempt and shows clarification when no work remains", async () => {
  vi.mocked(generateSubtasks)
    .mockRejectedValueOnce("Try later")
    .mockResolvedValueOnce({
      drafts: [],
      questions: ["Already covered. Is more work needed?"],
    });
  const user = await setup();
  expect(screen.queryByRole("button", { name: "Edit locally" })).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  await user.click(button("Generate subtasks"));
  await screen.findByText("Try later");
  expect(screen.getByText(story.description)).toBeVisible();
  await user.click(button("Generate subtasks"));
  await screen.findByText("Already covered. Is more work needed?");
  await user.click(button("Change focus"));
  expect(screen.getByText(story.description)).toBeVisible();
});

it("reopens the selected story and its image from memory until a refresh or connection reset", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  const scope = {
    project: { id: "12", key: "WEB", name: "Portal" },
    sprint: null,
  };
  const second = await planningDetail(scope, "WEB-239", true);
  vi.mocked(planningDetail).mockClear();
  const original = vi.mocked(planningDetail).getMockImplementation();
  if (!original) throw new Error("Missing sample service");
  vi.mocked(planningDetail).mockImplementation(async (scope, key, sample) =>
    key === "WEB-239"
      ? { ...second, images: [{ id: "94", name: "Saved.png", inline: false }] }
      : original(scope, key, sample),
  );
  vi.mocked(previewAttachment).mockResolvedValue({
    src: "data:image/png;base64,iVBORw0KGgo=",
    reduced: false,
  });
  const row = (name: RegExp) =>
    within(screen.getByRole("region", { name: "Story list" })).getByRole(
      "button",
      { name },
    );
  const first = mount(client);
  await screen.findByText(story.description);
  await user.click(row(/WEB-239/));
  await screen.findByRole("button", { name: "Preview Saved.png" });
  await user.click(button("Frontend"));
  await user.type(screen.getByLabelText("Search stories"), "WEB");
  first.unmount();

  const reopened = mount(client);
  expect(row(/WEB-239/)).toHaveAttribute("aria-pressed", "true");
  expect(button("Frontend")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("Search stories")).toHaveValue("WEB");
  expect(button("Preview Saved.png")).toBeVisible();
  await user.click(row(/WEB-312/));
  await user.click(row(/WEB-239/));
  expect(button("Preview Saved.png")).toBeVisible();
  expect(listStories).toHaveBeenCalledTimes(1);
  expect(planningDetail).toHaveBeenCalledTimes(2);
  expect(previewAttachment).toHaveBeenCalledTimes(1);
  await user.click(button("Refresh stories"));
  await screen.findByRole("button", { name: "Preview Saved.png" });
  expect(listStories).toHaveBeenCalledTimes(2);
  expect(planningDetail).toHaveBeenCalledTimes(3);
  expect(previewAttachment).toHaveBeenCalledTimes(1);
  await user.click(row(/WEB-312/));
  await screen.findByText(story.description);
  expect(planningDetail).toHaveBeenCalledTimes(4);
  reopened.unmount();
  client.removeQueries({ queryKey: ["jira"] });
  mount(client);
  await screen.findByText(story.description);
  expect(screen.getByLabelText("Search stories")).toHaveValue("");
  await user.click(row(/WEB-239/));
  await screen.findByRole("button", { name: "Preview Saved.png" });
  expect(button("Full story")).toHaveAttribute("aria-pressed", "true");
  expect(listStories).toHaveBeenCalledTimes(3);
  expect(previewAttachment).toHaveBeenCalledTimes(2);
});

it("finishes generation away from the page and keeps the generated draft across visits", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  let finish: (plan: Plan) => void = () => {};
  vi.mocked(generateSubtasks).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const first = mount(client);
  await screen.findByText(story.description);
  const bar = within(
    screen.getByRole("region", { name: "AI subtask planner" }),
  );
  await user.click(bar.getByRole("button", { name: "Generate subtasks" }));
  first.unmount();
  const pending = mount(client);
  expect(button("Generate subtasks")).toBeDisabled();
  pending.unmount();
  finish(plan);
  const ready = mount(client);
  await screen.findByRole("article", { name: "Add address form" });
  ready.unmount();
  mount(client);
  expect(
    screen.getByRole("article", { name: "Add address form" }),
  ).toBeVisible();
  expect(generateSubtasks).toHaveBeenCalledTimes(1);
});
