import { Graph, layout } from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";
import type { LinkedTicket, Ticket } from "@/types/workspace";
import { currentVisit } from "../activity";

export type ContextItem = LinkedTicket | { ticket: Ticket } | { error: string };

export type Branch = "history" | "links";
export type Timeline = {
  ticket: Ticket;
  asOf?: string;
  missingComments?: boolean;
};

export type Leaf =
  | (Timeline & { kind: "visit"; index: number })
  | {
      kind: "link";
      parentKey: string;
      item: Ticket["links"][number];
      expanded: boolean;
      backTo?: string;
    };

export type LinkRow = Extract<Leaf, { kind: "link" }> & { id: string };
export type LinkPanel = {
  kind: "related";
  parentKey: string;
  rows: LinkRow[];
  visibleRows: number;
};

export function panelId(path: string) {
  return path.replace(/link-\d+$/, "related");
}

type Card =
  | { kind: "ticket"; ticket: Ticket }
  | { kind: "notice"; message: string; retryKey?: string }
  | { kind: "branch"; branch: Branch; count: number; expanded: boolean }
  | (Timeline & { kind: "timeline"; visibleRows: number })
  | LinkPanel;
export type TreeNode = Node<Card, "card">;

const gap = 14;
export const timelineSize = { header: 66, row: 56, visible: 7 };
export const linkSize = { header: 40, row: 86, visible: 4 };
const sizes = {
  ticket: { width: 232, height: 134 },
  branch: { width: 186, height: 56 },
  notice: { width: 260, height: 92 },
};

export function ticketTree(
  ticket: Ticket,
  collapsed: Record<string, boolean>,
  expanded: ReadonlySet<string> = new Set(),
  contexts: ReadonlyMap<string, ContextItem> = new Map(),
  visibleRows = timelineSize.visible,
  visibleLinks = linkSize.visible,
) {
  const graph = new Graph()
    .setGraph({
      rankdir: "LR",
      ranksep: 64,
      nodesep: gap,
      ranker: "tight-tree",
    })
    .setDefaultEdgeLabel(() => ({}));
  const nodes: TreeNode[] = [];
  const edges: Edge[] = [];

  function add(id: string, data: Card, parent?: string) {
    const size =
      data.kind === "timeline"
        ? {
            width: 380,
            height:
              2 +
              timelineSize.header +
              timelineSize.row *
                Math.min(data.visibleRows, data.ticket.visits.length),
          }
        : data.kind === "related"
          ? {
              width: 380,
              height: 2 + linkSize.header + linkSize.row * data.visibleRows,
            }
          : sizes[data.kind];
    nodes.push({
      id,
      data,
      type: "card",
      className: "nopan",
      ...size,
      position: { x: 0, y: 0 },
    });
    graph.setNode(id, { ...size });
    if (parent) {
      const source = panelId(parent);
      graph.setEdge(source, id);
      edges.push({
        id: parent + "-" + id,
        source,
        sourceHandle: source === parent ? undefined : parent,
        target: id,
        type: "smoothstep",
        selectable: false,
        className:
          data.kind === "related" ||
          (data.kind === "branch" && data.branch === "links")
            ? "tree-related"
            : "tree-history",
      });
    }
  }

  // Expansion belongs to a relationship path. Jira data is shared by key.
  const ancestors = new Map<string, string>();
  function branches(
    parent: string,
    key: string,
    context: LinkedTicket | { ticket: Ticket },
  ) {
    const prefix = parent === "ticket" ? "" : parent + "/";
    const history = prefix + "history";
    const links = prefix + "links";
    if ("ticket" in context) {
      const { ticket: owner } = context;
      add(
        history,
        {
          kind: "branch",
          branch: "history",
          count: owner.visits.length,
          expanded: !collapsed[history],
        },
        parent,
      );
      if (!collapsed[history]) {
        add(
          prefix + "timeline",
          { kind: "timeline", visibleRows, ...context },
          history,
        );
      }
    } else {
      add(
        history,
        { kind: "notice", message: "Status history unavailable" },
        parent,
      );
    }
    const items = "ticket" in context ? context.ticket.links : context.links;
    add(
      links,
      {
        kind: "branch",
        branch: "links",
        count: items.length,
        expanded: !!items.length && !collapsed[links],
      },
      parent,
    );
    if (collapsed[links] || !items.length) return;
    ancestors.set(key, parent);
    const rows = items.map((item, index): LinkRow => {
      const id = prefix + "link-" + index;
      const backTo = ancestors.get(item.key);
      const child = contexts.get(item.key);
      const known = child && "ticket" in child ? child.ticket : undefined;
      return {
        id,
        kind: "link",
        parentKey: key,
        item: known
          ? {
              ...item,
              title: known.title,
              status: currentVisit(known).status,
            }
          : item,
        expanded: !backTo && expanded.has(id),
        backTo,
      };
    });
    add(
      prefix + "related",
      {
        kind: "related",
        rows,
        parentKey: key,
        visibleRows: Math.min(rows.length, visibleLinks),
      },
      links,
    );
    rows.forEach(({ id, item, expanded }) => {
      if (!expanded) return;
      const child = contexts.get(item.key);
      if (!child)
        add(
          id + "/notice",
          { kind: "notice", message: "Loading " + item.key + "…" },
          id,
        );
      else if ("error" in child)
        add(
          id + "/notice",
          { kind: "notice", message: child.error, retryKey: item.key },
          id,
        );
      else branches(id, item.key, child);
    });
    ancestors.delete(key);
  }
  add("ticket", { kind: "ticket", ticket });
  branches("ticket", ticket.key, { ticket });

  layout(graph, { disableOptimalOrderHeuristic: true });
  graph.node("ticket").y =
    (graph.node("history").y + graph.node("links").y) / 2;
  for (const node of nodes) {
    const { x, y, width, height } = graph.node(node.id);
    node.position = { x: x - width / 2, y: y - height / 2 };
  }
  return { nodes, edges };
}
