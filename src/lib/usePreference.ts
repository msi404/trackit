import { useState } from "react";

// Only display preferences live in the webview. Jira data stays in Rust.
export function usePreference<T extends string>(
  key: string,
  choices: readonly T[],
  fallback: T,
) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return choices.find((item) => item === saved) ?? fallback;
    } catch {
      return fallback;
    }
  });

  function choose(next: T) {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      // The current session can still use the selected preference.
    }
  }
  return [value, choose] as const;
}
