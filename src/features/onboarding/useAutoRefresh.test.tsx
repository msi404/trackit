import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { refreshJira } from "@/services/workspace";
import synthetic from "@/fixtures/workspace.json";
import { workspaceSchema, type Snapshot } from "@/types/workspace";
import { useAutoRefresh } from "./useAutoRefresh";

vi.mock("@/services/workspace", async (original) => ({
  ...(await original<typeof import("@/services/workspace")>()),
  refreshJira: vi.fn(),
}));

const snapshot: Snapshot = {
  scope: { project: { id: "1", name: "Web", key: "WEB" }, sprint: null },
  report: workspaceSchema.parse(synthetic)[0],
  minutePrecision: false,
  excluded: [],
  missingComments: [],
};

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.resetAllMocks();
});

function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(snapshot.report.asOf));
  const client = new QueryClient();
  const hook = renderHook(
    (paused: boolean) => useAutoRefresh(snapshot, paused, "/"),
    {
      initialProps: false,
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return hook;
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

it("checks once per minute and pauses while hidden or editing", async () => {
  vi.mocked(refreshJira).mockResolvedValue(null);
  const { rerender } = setup();
  expect(refreshJira).toHaveBeenCalledWith(
    snapshot.scope,
    snapshot.report.asOf,
    "check",
  );
  vi.mocked(refreshJira).mockClear();
  await advance(59_999);
  expect(refreshJira).not.toHaveBeenCalled();
  await advance(5);
  expect(refreshJira).toHaveBeenCalledOnce();
  rerender(true);
  await advance(120_000);
  expect(refreshJira).toHaveBeenCalledOnce();
  act(() => focusManager.setFocused(false));
  rerender(false);
  await advance(120_000);
  expect(refreshJira).toHaveBeenCalledOnce();
  vi.mocked(refreshJira).mockResolvedValue(snapshot);
  act(() => focusManager.setFocused(true));
  await advance(10);
  expect(refreshJira).toHaveBeenCalledTimes(2);
});

it("keeps the saved view and backs off after a failed check", async () => {
  vi.mocked(refreshJira)
    .mockRejectedValueOnce("Jira unavailable")
    .mockResolvedValue(null);
  const { result } = setup();
  await advance(10);
  expect(result.current.error).toBe("Jira unavailable");
  await advance(240_000);
  expect(refreshJira).toHaveBeenCalledOnce();
  await advance(60_000);
  expect(refreshJira).toHaveBeenCalledTimes(2);
  expect(result.current.error).toBe("");
});
