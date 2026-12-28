import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import GithubSettings from "./GithubSettings";
import type { Catalog } from "@/services/github";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  isTauri: () => true,
}));
const call = vi.mocked(invoke);
const saved: Catalog = {
  accountId: "22",
  login: "casey",
  repositories: [{ id: "1", name: "team/web" }],
};
const available: Catalog = {
  ...saved,
  repositories: [...saved.repositories, { id: "2", name: "team/components" }],
};

beforeEach(() => {
  call.mockReset().mockResolvedValue(undefined);
});

function setup() {
  const close = vi.fn();
  const { unmount } = render(
    <QueryClientProvider client={new QueryClient()}>
      <GithubSettings back={vi.fn()} close={close} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), close, unmount };
}
const button = (name: string) => screen.findByRole("button", { name });

it("selects repositories by keyboard, keeps filtered selections and sends only IDs", async () => {
  call
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ revision: 3, catalog: available })
    .mockResolvedValueOnce(available);
  const { user } = setup();
  await user.click(await button("Continue with Windows"));
  expect(call).toHaveBeenCalledWith("github_repositories", { reconnect: true });
  expect(await button("Save repositories")).toBeDisabled();
  const filter = screen.getByRole("textbox");
  await user.click(filter);
  await user.tab();
  expect(screen.getByRole("checkbox", { name: "team/web" })).toHaveFocus();
  await user.keyboard(" ");
  await user.type(filter, "COMP");
  await user.click(screen.getByRole("checkbox", { name: "team/components" }));
  expect(screen.getByText("2 of 2 selected")).toBeVisible();
  await user.click(await button("Save repositories"));
  expect(call).toHaveBeenCalledWith("save_github", {
    revision: 3,
    ids: ["1", "2"],
  });
  expect(
    await screen.findByText("GitHub connection saved on this device."),
  ).toBeVisible();
  expect(await button("Refresh and edit repositories")).toBeEnabled();
});

it("keeps existing selections after failed refresh or cancellation and confirms GitHub-only removal", async () => {
  call
    .mockResolvedValueOnce(saved)
    .mockRejectedValueOnce("Access denied.")
    .mockResolvedValueOnce({ revision: 5, catalog: available });
  const { user } = setup();
  await user.click(await button("Refresh and edit repositories"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Access denied.");
  expect(screen.getByText("team/web")).toBeVisible();
  await user.click(await button("Refresh and edit repositories"));
  expect(call).toHaveBeenCalledWith("github_repositories", {
    reconnect: false,
  });
  expect(
    await screen.findByRole("checkbox", { name: "team/web" }),
  ).toBeChecked();
  await user.click(await button("Cancel"));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith("cancel_github", { revision: 5 }),
  );
  await user.click(await button("Disconnect GitHub"));
  expect(call).not.toHaveBeenCalledWith("disconnect_github");
  await user.click(await button("Remove GitHub connection"));
  expect(call).toHaveBeenCalledWith("disconnect_github");
  expect(await button("Continue with Windows")).toBeEnabled();
  expect(call).not.toHaveBeenCalledWith("disconnect_jira");
});

it("keeps an empty access list distinct from a failed sign-in", async () => {
  call.mockResolvedValueOnce(null).mockResolvedValueOnce({
    revision: 6,
    catalog: { ...saved, repositories: [] },
  });
  const { user } = setup();
  await user.click(await button("Continue with Windows"));
  expect(
    await screen.findByText("No private organization repositories found"),
  ).toBeVisible();
  expect(await button("Save repositories")).toBeDisabled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("does not preselect across accounts and releases the draft on close", async () => {
  call.mockResolvedValueOnce(saved).mockResolvedValueOnce({
    revision: 7,
    catalog: { ...saved, accountId: "99", login: "new-user" },
  });
  const { user, close, unmount } = setup();
  await user.click(await button("Change GitHub sign-in"));
  await user.click(await button("Continue with Windows"));
  expect(
    await screen.findByRole("checkbox", { name: "team/web" }),
  ).not.toBeChecked();
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalled();
  unmount();
  expect(call).toHaveBeenCalledWith("cancel_github", { revision: 7 });
});
