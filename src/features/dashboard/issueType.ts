import type { Ticket } from "@/types/workspace";

export type Item = Pick<Ticket, "issueType" | "subtask">;

export const issueType = (item: Item) => {
  const name = item.issueType?.trim();
  const type = name?.toLowerCase() ?? "";
  const standardName = /^sub[- ]?task$/.test(type);
  const subtask = item.subtask ?? standardName;
  let label = name || "Issue type unavailable";
  if (subtask) label = name && !standardName ? `Subtask · ${name}` : "Subtask";
  return { label, type: subtask ? "subtask" : type, subtask };
};
