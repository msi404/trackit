import { afterEach, expect, it, vi } from "vitest";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { loadSampleWorkspace } from "./workspace";
import sample from "@/fixtures/workspace.json";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: vi.fn(), invoke: vi.fn() }));
afterEach(() => vi.resetAllMocks());

it("loads the desktop command when Tauri is present", async () => {
  vi.mocked(isTauri).mockReturnValue(true);
  vi.mocked(invoke).mockResolvedValue(sample);
  await expect(loadSampleWorkspace()).resolves.toEqual(sample);
  expect(invoke).toHaveBeenCalledWith("sample_workspace");
});

it("rejects invalid desktop results instead of silently switching to the browser fixture", async () => {
  vi.mocked(isTauri).mockReturnValue(true);
  vi.mocked(invoke).mockResolvedValue([{ tickets: [] }]);
  await expect(loadSampleWorkspace()).rejects.toThrow();
});
