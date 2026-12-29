import { useRef, useState, type ReactNode } from "react";
import Pagination from "@atlaskit/pagination/pagination";
import type { PaginationState } from "@tanstack/react-table";
import { WorkItemsIcon } from "@/lib/icons";
import { DisplayMenu } from "./DisplayMenu";

const sizes = [5, 10, 25, 50].map((value) => ({
  value,
  label: `${value} per page`,
}));

function PageButtons({
  label,
  pageIndex,
  pageCount,
  onChange,
}: {
  label: string;
  pageIndex: number;
  pageCount: number;
  onChange: (index: number) => void;
}) {
  if (pageCount < 2) return null;
  return (
    <Pagination
      label={label}
      previousLabel="Previous Page"
      nextLabel="Next Page"
      pageLabel="Page"
      max={5}
      pages={Array.from({ length: pageCount }, (_, i) => i)}
      getPageLabel={(index) => index + 1}
      selectedIndex={pageIndex}
      onChange={(_, index) => onChange(index)}
    />
  );
}

type ListProps = {
  noun: string;
  label?: string;
  alwaysShow?: boolean;
};

export function PageControls({
  count,
  page: { pageIndex, pageSize },
  onChange,
  noun,
  label,
  alwaysShow,
}: ListProps & {
  count: number;
  page: PaginationState;
  onChange: (page: PaginationState) => void;
}) {
  if (!count || (!alwaysShow && count <= sizes[0].value)) return null;
  const start = pageIndex * pageSize;
  const plural = noun === "entry" ? "entries" : noun + "s";
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
      <span className="text-[13px] text-muted-foreground" role="status">
        {start + 1}–{Math.min(count, start + pageSize)} of {count}{" "}
        {count === 1 ? noun : plural}
      </span>
      <PageButtons
        label={label ? label + " pagination" : "Pagination"}
        pageIndex={pageIndex}
        pageCount={Math.ceil(count / pageSize)}
        onChange={(index) => onChange({ pageIndex: index, pageSize })}
      />
      <DisplayMenu
        label={plural[0].toUpperCase() + plural.slice(1) + " per page"}
        icon={WorkItemsIcon}
        value={pageSize}
        options={sizes}
        onChange={(size) => onChange({ pageSize: size, pageIndex: 0 })}
      />
    </div>
  );
}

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

export function PagedList<T>({
  items,
  children,
  ...props
}: ListProps & {
  items: T[];
  children: (items: T[], offset: number) => ReactNode;
}) {
  const page = usePage(items);
  return (
    <div className="w-full min-w-0 scroll-mt-28" ref={page.start}>
      {children(page.items, page.offset)}
      <PageControls {...props} {...page.controls} />
    </div>
  );
}
