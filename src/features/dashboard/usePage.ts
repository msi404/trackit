import type { PaginationState } from "@tanstack/react-table";
import { useRef, useState } from "react";

export function usePage<T>(items: T[], initialSize = 10) {
  const start = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState({ pageIndex: 0, pageSize: initialSize });
  const { pageSize } = page;
  // A Jira refresh can remove the last page without changing scope.
  const pageIndex = Math.min(
    page.pageIndex,
    Math.max(0, Math.ceil(items.length / pageSize) - 1),
  );
  if (pageIndex !== page.pageIndex) setPage({ pageIndex, pageSize });
  const offset = pageIndex * pageSize;
  return {
    start,
    items: items.slice(offset, offset + pageSize),
    offset,
    controls: {
      count: items.length,
      page,
      onChange: (next: PaginationState) => {
        setPage(next);
        const el = start.current;
        if (el && el.getBoundingClientRect().top < 0) {
          el.scrollIntoView({ block: "start" });
        }
      },
    },
  };
}
