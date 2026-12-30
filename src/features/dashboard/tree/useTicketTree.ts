import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  getNodesBounds,
  getViewportForBounds,
  type NodeMouseHandler,
  useReactFlow,
  useViewportStore,
  type Viewport,
} from "@xyflow/react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useJiraRead } from "@/features/onboarding/useAutoRefresh";
import type { Ticket } from "@/types/workspace";
import { useDashboard } from "../context";
import {
  type Leaf,
  linkSize,
  panelId,
  type TreeNode,
  ticketTree,
  timelineSize,
} from "./layout";
import { useLinkedTickets } from "./useLinkedTickets";
import { useTreeMoves } from "./useTreeMoves";
import { focusRow, visitId } from "./useVisitTimeline";
import { fit, keepNodeVisible } from "./viewport";

export const useTreeExplorer = (ticket: Ticket) => {
  const { open } = useDashboard();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const { contexts, expanded, toggle, retry } = useLinkedTickets();
  const [details, setDetails] = useState<Leaf | null>(null);
  const height = useViewportStore((state) => state.height);
  const visibleLinks = height < 510 ? 2 : height < 710 ? 3 : linkSize.visible;
  const visibleRows =
    height < 450
      ? ticket.links.length > 1
        ? 3
        : 4
      : height < 650 && ticket.links.length > 1
        ? 5
        : timelineSize.visible;
  const { nodes, edges } = useMemo(
    () =>
      ticketTree(
        ticket,
        collapsed,
        expanded,
        contexts,
        visibleRows,
        visibleLinks,
      ),
    [ticket, collapsed, expanded, contexts, visibleRows, visibleLinks],
  );
  const moves = useTreeMoves(nodes, edges);
  const { fitView, setViewport, viewportInitialized } = useReactFlow();
  const width = useViewportStore((state) => state.width);
  const bounds = useMemo(() => getNodesBounds(moves.nodes), [moves.nodes]);
  const minZoom = Math.min(
    0.5,
    getViewportForBounds(bounds, width, height, 0.02, fit.maxZoom, fit.padding)
      .zoom,
  );
  const [viewport, setView] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const pan = useCallback(
    (proposed: Viewport) => {
      setView(keepNodeVisible(proposed, moves.nodes, width, height));
    },
    [moves.nodes, width, height],
  );
  const readableZoom = Math.min(
    0.9,
    (width - 40) / Math.min(880, bounds.width),
  );
  const wide = bounds.width * readableZoom > width;
  const tall = (height - 40) / bounds.height < readableZoom * 0.85;
  const showMinimap = (tall || wide) && height >= 540;
  const pendingFocus = useRef<string | null>(null);
  const initialFrame = useRef(true);
  const targets = useMemo(
    () => [
      { value: "ticket", label: `${ticket.key} · Root ticket` },
      ...ticket.visits.map((visit, index) => ({
        value: visitId("timeline", index),
        label: [
          `${index + 1}. ${visit.status}`,
          visit.reason,
          index === ticket.visits.length - 1 && "Current",
        ]
          .filter(Boolean)
          .join(" · "),
      })),
      ...ticket.links.map((item, index) => ({
        value: `link-${index}`,
        label: [item.key, item.relation, item.status, item.title]
          .filter(Boolean)
          .join(" · "),
      })),
      ...nodes.flatMap(({ id, data }) => {
        if (!id.includes("/")) return [];
        if (data.kind === "timeline")
          return data.ticket.visits.map((visit, index) => ({
            value: visitId(id, index),
            label: `${data.ticket.key} · ${index + 1}. ${visit.status}`,
          }));
        if (data.kind === "related")
          return data.rows.map(({ id, parentKey, item }) => ({
            value: id,
            label: `${parentKey} · ${item.relation} ${item.key}`,
          }));
        return [];
      }),
    ],
    [ticket, nodes],
  );

  function focusTarget(id: string) {
    const target = document.getElementById(`tree-${id}`);
    const panel = target?.closest<HTMLElement>("[data-panel]");
    void fitView({ ...fit, nodes: [{ id: panel?.dataset.panel ?? id }] });
    if (target) focusRow(target);
  }

  const frameTree = useEffectEvent(() => {
    const id = pendingFocus.current;
    if (id) {
      focusTarget(id);
      pendingFocus.current = null;
      return;
    }
    if (!initialFrame.current) return;
    initialFrame.current = false;
    void setViewport(
      getViewportForBounds(
        bounds,
        width,
        height,
        0.02,
        fit.maxZoom,
        fit.padding,
      ),
    );
  });
  // Only frame a new ticket or an explicit jump, never a layout or data update.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Jump targets must be mounted after the node list changes.
  useEffect(() => {
    if (!viewportInitialized || !width || !height) return;
    const frame = requestAnimationFrame(() => frameTree());
    return () => cancelAnimationFrame(frame);
  }, [nodes, width, height, viewportInitialized]);

  function resetLayout() {
    moves.reset();
    void setViewport(
      getViewportForBounds(
        getNodesBounds(nodes),
        width,
        height,
        0.02,
        fit.maxZoom,
        fit.padding,
      ),
    );
  }

  function activate({ data, id }: TreeNode, target: Element) {
    switch (data.kind) {
      case "ticket":
        open(ticket);
        break;
      case "branch":
        if (data.count) {
          if (data.expanded) moves.holdLayout();
          else moves.expandAt(id);
          setCollapsed((state) => ({
            ...state,
            [id]: !state[id],
          }));
        }
        break;
      case "related": {
        const item = target.closest<HTMLElement>("[data-index]");
        if (!item) return;
        const row = data.rows[Number(item.dataset.index)];
        if (target.closest("[data-details]")) setDetails(row);
        else if (row.backTo) focusTarget(row.backTo);
        else {
          if (row.expanded) moves.holdLayout();
          else moves.expandAt(id);
          toggle(row.id, row.item.key);
        }
        break;
      }
      case "notice":
        if (data.retryKey) {
          moves.expandAt(panelId(id.slice(0, id.lastIndexOf("/"))));
          void retry(data.retryKey);
        }
        break;
      case "timeline":
        break;
    }
  }

  // React Flow passes this callback to every node wrapper. Keep its identity
  // stable while each click still reads the latest layout and ticket data.
  const click = useRef<NodeMouseHandler<TreeNode> | null>(null);
  useLayoutEffect(() => {
    click.current = (event, node) => {
      if (event.ctrlKey) return;
      moves.clearSelection();
      activate(node, event.target as Element);
    };
  });
  const onNodeClick = useCallback<NodeMouseHandler<TreeNode>>(
    (event, node) => click.current?.(event, node),
    [],
  );

  const jumpTo = (value: string) => {
    pendingFocus.current = value;
    moves.releaseLayout();
    setCollapsed((state) => ({
      ...state,
      history: state.history && !value.startsWith("visit-"),
      links: state.links && !value.startsWith("link-"),
    }));
  };
  return {
    targets,
    jumpTo,
    resetLayout,
    moves,
    setDetails,
    edges,
    onNodeClick,
    showMinimap,
    viewport,
    pan,
    minZoom,
    details,
  };
};
export const useTicketTree = () => {
  const { report, snapshot, automatic } = useDashboard();
  const { ticket: key } = useSearch({ from: "/tree" });
  const navigate = useNavigate();
  const ticket =
    report.tickets.find((item) => item.key === key) ?? report.tickets[0];
  const detail = useJiraRead(
    automatic &&
      (key === ticket.key ||
        snapshot?.deferredComments?.[ticket.key] !== undefined)
      ? snapshot
      : undefined,
    { ticket: ticket.key },
  );
  const options = useMemo(
    () =>
      report.tickets.map(({ key, title }) => ({
        value: key,
        label: `${key} · ${title}`,
      })),
    [report.tickets],
  );
  const choose = (key: string) =>
    void navigate({ to: "/tree", search: { ticket: key } });

  return { ticket, choose, options, detail };
};
