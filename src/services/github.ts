import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";

const catalog = z.object({
  accountId: z.string(),
  login: z.string(),
  repositories: z.array(z.object({ id: z.string(), name: z.string() })),
});
const choices = z.object({ revision: z.number().int(), catalog });
export type Catalog = z.infer<typeof catalog>;
export type Choices = z.infer<typeof choices>;

export async function githubStatus() {
  return catalog.nullable().parse(await invoke("github_status"));
}

export async function githubRepositories(reconnect: boolean) {
  return choices.parse(await invoke("github_repositories", { reconnect }));
}

export async function saveGithub(revision: number, ids: string[]) {
  return catalog.parse(await invoke("save_github", { revision, ids }));
}

export const cancelGithub = (revision: number) =>
  invoke<void>("cancel_github", { revision });
export const disconnectGithub = () => invoke<void>("disconnect_github");
export const openGithubTokenPage = () => invoke<void>("open_github_token_page");
