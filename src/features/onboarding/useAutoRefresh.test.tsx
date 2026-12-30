import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import synthetic from "@/fixtures/workspace.json";
import { refreshJira, workspaceKey } from "@/services/workspace";
import { type Snapshot, workspaceSchema } from "@/types/workspace";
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
  client.setQueryDefaults(workspaceKey, { gcTime: Infinity });
  client.setQueryData(workspaceKey, {
    site: "team.atlassian.net",
    connected: true,
    sample: false,
    snapshots: [snapshot],
  });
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

it("backs off for five minutes when Jira limits requests", async () => {
  const limited = { kind: "rateLimit", message: "Jira is limiting requests." };
  vi.mocked(refreshJira).mockRejectedValueOnce(limited).mockResolvedValue(null);
  const { result } = setup();
  await advance(10);
  expect(result.current.error).toEqual(limited);
  await advance(240_000);
  expect(refreshJira).toHaveBeenCalledOnce();
  await advance(60_000);
  expect(refreshJira).toHaveBeenCalledTimes(2);
  expect(result.current.error).toBeUndefined();
});

it("recovers network failures after 30 seconds and resumes the normal interval", async () => {
  const outage = { kind: "network", message: "Cannot reach Jira right now." };
  vi.mocked(refreshJira).mockRejectedValueOnce(outage).mockResolvedValue(null);
  const { result } = setup();
  await advance(29_999);
  expect(refreshJira).toHaveBeenCalledOnce();
  expect(result.current.error).toEqual(outage);
  await advance(10);
  expect(refreshJira).toHaveBeenCalledTimes(2);
  expect(result.current.error).toBeUndefined();
  await advance(59_980);
  expect(refreshJira).toHaveBeenCalledTimes(2);
  await advance(20);
  expect(refreshJira).toHaveBeenCalledTimes(3);
});

it("does not keep polling with rejected credentials", async () => {
  const rejected = {
    kind: "authentication",
    message: "Jira rejected the credentials.",
  };
  vi.mocked(refreshJira).mockRejectedValue(rejected);
  const { result } = setup();
  await advance(600_000);
  expect(refreshJira).toHaveBeenCalledOnce();
  expect(result.current.error).toEqual(rejected);
});

it("coalesces burst focus events with an in-flight check", async () => {
  vi.mocked(refreshJira).mockResolvedValue(null);
  setup();
  await advance(2000);
  act(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
  });
  await advance(10);
  expect(refreshJira).toHaveBeenCalledTimes(2);
});
