import { useState } from "react";
import { errorMessage, openIssue } from "@/services/workspace";
import { useDashboard } from "./context";

export const useJiraLink = (issue: string, commentId?: string) => {
  const [error, setError] = useState("");
  const { sample } = useDashboard();
  const open = () =>
    openIssue(issue, commentId).catch((err) => setError(errorMessage(err)));
  return { sample, error, open };
};
