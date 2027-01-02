import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import {
  type Review,
  reviewStory,
  type StoryContext,
  storyContext,
  storyModels,
} from "@/services/story";
import type { Ticket } from "@/types/workspace";
import { StoryReview } from "./StoryReview";

vi.mock("@/services/story", () => ({
  reviewStory: vi.fn(),
  storyModels: vi.fn(),
  storyContext: vi.fn(),
}));

const ticket: Ticket = {
  key: "WEB-9",
  title: "Profile form",
  totalMs: 0,
  totals: [],
  leadTime: { startIndex: 0, endIndex: 0, totals: [], totalMs: 0 },
  cycleTime: null,
  visits: [],
  links: [],
  comments: [],
};
const context: StoryContext = {
  story: "Email is read-only.",
  task: "Allow editing email.",
  sources: [{ label: "WEB-2 · comment 41", text: "Keep email locked." }],
  warnings: [],
};
const result: Review = {
  findings: [
    {
      kind: "Conflict",
      detail: "Editing email conflicts with the story.",
      sources: [1, 2, 3],
    },
  ],
  title: "Display email",
  description: "Show email without an editor.",
  criteria: ["Email is read-only."],
  questions: ["Can admins edit email?"],
  tests: ["Try entering text."],
};

const setup = () => {
  const user = userEvent.setup();
  const client = new QueryClient();
  const ui = (key: string) => (
    <QueryClientProvider client={client}>
      <StoryReview
        key={key}
        scope={{
          project: { id: "1", key: "WEB", name: "Portal" },
          sprint: null,
        }}
        ticket={{ ...ticket, key }}
        close={vi.fn()}
        sample={false}
      />
    </QueryClientProvider>
  );
  const view = render(ui(ticket.key));
  return { user, change: () => view.rerender(ui("WEB-10")) };
};

afterEach(() => {
  cleanup();
  localStorage.removeItem("trackit.storyModel");
  vi.resetAllMocks();
});

it("chooses a local model, shows the exact cited text and copies a proposed draft", async () => {
  vi.mocked(storyModels).mockResolvedValue([
    { name: "small:1", bytes: 3e9, vision: false },
    { name: "qwen3.5:9b", bytes: 7.6e9, vision: true },
  ]);
  vi.mocked(storyContext).mockResolvedValue(context);
  vi.mocked(reviewStory).mockResolvedValue(result);
  const { user } = setup();
  const picker = await screen.findByRole("button", {
    name: "Choose local model",
  });
  expect(picker).toHaveTextContent("qwen3.5:9b");
  await user.click(picker);
  await user.click(
    await screen.findByRole("menuitemradio", { name: /small:1/ }),
  );
  expect(localStorage.getItem("trackit.storyModel")).toBe("small:1");
  const task = screen.getByLabelText("Subtask draft");
  await user.type(task, " Test.");
  await user.click(screen.getByRole("button", { name: "Review subtask" }));
  await screen.findByText("Conflict");
  expect(vi.mocked(reviewStory).mock.calls[0][0]).toEqual({
    model: "small:1",
    input: {
      story: context.story,
      task: `${context.task} Test.`,
      sources: context.sources,
    },
  });
  await user.click(screen.getByText("WEB-2 · comment 41"));
  expect(screen.getByText("Keep email locked.")).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "QA checklist" }));
  await user.click(
    screen.getByRole("checkbox", { name: "Can admins edit email?" }),
  );
  await user.click(screen.getByRole("tab", { name: "Suggested draft" }));
  await user.type(screen.getByLabelText("Suggested draft text"), " Reviewed.");
  await user.click(screen.getByRole("button", { name: "Copy draft" }));
  expect(await navigator.clipboard.readText()).toContain("Reviewed.");
  expect(await navigator.clipboard.readText()).toContain(
    "Proposed acceptance criteria",
  );
  await user.click(screen.getByRole("button", { name: "Edit inputs" }));
  expect(screen.getByLabelText("Subtask draft")).toHaveValue(
    `${context.task} Test.`,
  );
});

it("recovers from unavailable Jira context and no model while preserving the user's input", async () => {
  vi.mocked(storyContext)
    .mockRejectedValueOnce("No connection")
    .mockResolvedValue({ ...context, story: "", warnings: ["Saved only"] });
  vi.mocked(storyModels)
    .mockResolvedValueOnce([])
    .mockResolvedValue([{ name: "local:1", bytes: 1e9, vision: false }]);
  vi.mocked(reviewStory).mockRejectedValue("Incomplete review");
  const { user } = setup();
  await user.click(
    await screen.findByRole("button", { name: "Use saved context" }),
  );
  expect(await screen.findByText("Saved only")).toBeVisible();
  await user.type(
    screen.getByLabelText("Story and acceptance criteria"),
    "Requirements",
  );
  expect(screen.getByRole("button", { name: "Review subtask" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Refresh model list" }));
  await screen.findByText("local:1");
  await user.click(
    screen.getByRole("checkbox", { name: /Include related context/ }),
  );
  await user.click(screen.getByRole("button", { name: "Review subtask" }));
  expect(await screen.findByText("Incomplete review")).toBeVisible();
  expect(vi.mocked(reviewStory).mock.calls[0][0].input.sources).toEqual([]);
  expect(screen.getByLabelText("Story and acceptance criteria")).toHaveValue(
    "Requirements",
  );
});

it("keeps a previous ticket's late review out of a new draft", async () => {
  let finish: (review: Review) => void = () => {};
  const late = new Promise<Review>((resolve) => {
    finish = resolve;
  });
  vi.mocked(storyContext)
    .mockResolvedValueOnce(context)
    .mockResolvedValue({ ...context, task: "A separate subtask" });
  vi.mocked(storyModels).mockResolvedValue([
    { name: "local:1", bytes: 1e9, vision: false },
  ]);
  vi.mocked(reviewStory).mockReturnValue(late);
  const { user, change } = setup();
  await user.click(
    await screen.findByRole("button", { name: "Review subtask" }),
  );
  await waitFor(() => expect(reviewStory).toHaveBeenCalledOnce());
  change();
  finish(result);
  await screen.findByDisplayValue("A separate subtask");
  expect(screen.queryByText("Conflict")).toBeNull();
});
