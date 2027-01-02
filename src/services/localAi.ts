import { invoke, isTauri } from "@tauri-apps/api/core";
import { z } from "zod";

const previewKey = "trackit.localAi";

export async function localAiEnabled() {
  if (!isTauri()) return localStorage.getItem(previewKey) === "on";
  return z.boolean().parse(await invoke("local_ai_enabled"));
}

export async function setLocalAi(enabled: boolean) {
  if (!isTauri()) {
    localStorage.setItem(previewKey, enabled ? "on" : "off");
    return enabled;
  }
  return z.boolean().parse(await invoke("set_local_ai", { enabled }));
}
