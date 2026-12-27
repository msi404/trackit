import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  Background,
  MiniMap,
  ReactFlow,
  getNodesBounds,
  getViewportForBounds,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useViewport,
  useViewportStore,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/base.css";
import "./tree.css";
import IconButton from "@atlaskit/button/icon/button";
import Select from "@atlaskit/select";
import Tooltip from "@atlaskit/tooltip";
import { FitIcon, UndoIcon, ZoomInIcon, ZoomOutIcon } from "@/lib/icons";
import type { Ticket } from "@/types/workspace";
import { useDashboard } from "../context";
import { useJiraRead } from "@/features/onboarding/useAutoRefresh";
import { TreeCard } from "./TreeCard";
import { VisitSelection, focusRow, visitId } from "./VisitTimeline";
import { TreeDetails } from "./TreeDetails";
import { useTreeMoves } from "./useTreeMoves";
import { fit, keepNodeVisible } from "./viewport";
import { useLinkedTickets } from "./useLinkedTickets";
import {
  ticketTree,
  timelineSize,
  linkSize,
  panelId,
  type Leaf,
  type TreeNode,
} from "./layout";

const nodeTypes = { card: TreeCard };

function ZoomControls({
  reset,
  hasMoves,
}: {
  reset: () => void;
  hasMoves: boolean;
}) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const { zoom } = useViewport();
  return (
    <div className="flex items-center gap-1">
      <Tooltip content="Reset layout">
        <IconButton
          label="Reset layout"
          appearance="subtle"
          icon={UndoIcon}
          isDisabled={!hasMoves}
          onClick={reset}
        />
      </Tooltip>
      <Tooltip content="Zoom out">
        <IconButton
          label="Zoom out"
          appearance="subtle"
          icon={ZoomOutIcon}
          onClick={() => void zoomOut()}
        />
      </Tooltip>
      <span className="w-11 text-center text-[13px] text-muted-foreground">
        {Math.round(zoom * 100)}%
      </span>
      <Tooltip content="Zoom in">
        <IconButton
          label="Zoom in"
          appearance="subtle"
          icon={ZoomInIcon}
          onClick={() => void zoomIn()}
        />
      </Tooltip>
      <Tooltip content="Fit all nodes">
        <IconButton
          label="Fit all nodes"
          appearance="subtle"
          icon={FitIcon}
          onClick={() => void fitView(fit)}
        />
      </Tooltip>
    </div>
  );
}

function TreeExplorer({
  ticket,
  choose,
  children,
}: {
  ticket: Ticket;
  choose: (key: string) => void;
  children: ReactNode;
}) {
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
  const anchor = useRef<string | null>(null);
  const targets = useMemo(
    () => [
      { value: "ticket", label: ticket.key + " · Root ticket" },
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
        value: "link-" + index,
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
    const target = document.getElementById("tree-" + id);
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
    // A late linked-ticket response can arrive after its branch was closed.
    if (moves.layoutHeld) return;
    const path = anchor.current;
    const parent =
      path && nodes.some((node) => node.id === panelId(path)) ? path : "ticket";
    const prefix = parent === "ticket" ? "" : parent + "/";
    const ids = [
      panelId(parent),
      prefix + "history",
      prefix + "links",
      prefix + "related",
      prefix + "notice",
      prefix + "timeline",
    ];
    // Use the complete layout even while React Flow measures individual row handles.
    const area =
      parent === "ticket" && !tall
        ? bounds
        : getNodesBounds(moves.nodes.filter((node) => ids.includes(node.id)));
    void setViewport(
      getViewportForBounds(
        area,
        width,
        height,
        0.02,
        parent === "ticket" ? fit.maxZoom : 1,
        fit.padding,
      ),
    );
  });
  // Dragging nodes and collapsing branches must leave the camera alone.
  useEffect(() => {
    if (!viewportInitialized || !width || !height) return;
    const frame = requestAnimationFrame(() => frameTree());
    return () => cancelAnimationFrame(frame);
  }, [nodes, width, height, viewportInitialized]);

  function resetLayout() {
    anchor.current = null;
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
          else {
            moves.releaseLayout();
            anchor.current = id.includes("/")
              ? id.slice(0, id.lastIndexOf("/"))
              : null;
          }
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
          else {
            moves.releaseLayout();
            anchor.current = row.id;
          }
          toggle(row.id, row.item.key);
        }
        break;
      }
      case "notice":
        if (data.retryKey) {
          moves.releaseLayout();
          anchor.current = id.slice(0, id.lastIndexOf("/"));
          document
            .getElementById("tree-" + anchor.current)
            ?.focus({ preventScroll: true });
          void retry(data.retryKey);
        }
        break;
      case "timeline":
        break;
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        {children}
        <div className="min-w-40 flex-1 max-w-xs">
          <Select
            aria-label="Jump to a node"
            placeholder="Jump to a node"
            value={null}
            options={targets}
            maxMenuHeight={250}
            onChange={(option) => {
              if (!option) return;
              pendingFocus.current = option.value;
              moves.releaseLayout();
              setCollapsed((state) => ({
                ...state,
                history: state.history && !option.value.startsWith("visit-"),
                links: state.links && !option.value.startsWith("link-"),
              }));
            }}
          />
        </div>
        <div className="ml-auto">
          <ZoomControls reset={resetLayout} hasMoves={moves.hasMoves} />
        </div>
      </div>
      <div
        className="tree-canvas"
        onFocusCapture={({ target, currentTarget }) => {
          // Keyboard focus belongs to the Atlaskit button inside each node.
          if (
            pendingFocus.current ||
            !target.matches(
              "button[data-kind]:focus-visible, [data-details] button:focus-visible",
            )
          )
            return;
          const card = target.getBoundingClientRect();
          const pane = currentTarget.getBoundingClientRect();
          if (
            card.top < pane.top ||
            card.left < pane.left ||
            card.bottom > pane.bottom ||
            card.right > pane.right
          ) {
            void fitView({
              ...fit,
              nodes: [
                {
                  id:
                    target.closest<HTMLElement>("[data-panel]")?.dataset
                      .panel ?? target.id.slice("tree-".length),
                },
              ],
            });
          }
        }}
      >
        <VisitSelection value={setDetails}>
          <ReactFlow<TreeNode>
            aria-label={"Node view for " + ticket.key}
            nodes={moves.nodes}
            onNodesChange={moves.onNodesChange}
            onNodeDragStart={moves.onNodeDragStart}
            onNodeDragStop={moves.onNodeDragStop}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodeClick={(event, node) => {
              if (!event.ctrlKey) activate(node, event.target as Element);
            }}
            nodeDragThreshold={4}
            selectionMode={SelectionMode.Partial}
            selectionKeyCode="Shift"
            multiSelectionKeyCode="Control"
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            deleteKeyCode={null}
            zoomOnDoubleClick={false}
            attributionPosition={showMinimap ? "bottom-right" : "bottom-left"}
            viewport={viewport}
            onViewportChange={pan}
            minZoom={Math.min(minZoom, viewport.zoom)}
            maxZoom={2}
          >
            <Background gap={20} size={1.2} color="var(--ds-border)" />
            {showMinimap && (
              <MiniMap<TreeNode>
                position="bottom-left"
                width={118}
                height={90}
                pannable
                zoomable
                nodeColor={(node) =>
                  node.data.kind === "related"
                    ? "var(--ds-border-discovery)"
                    : "var(--ds-border-brand)"
                }
                bgColor="var(--ds-surface)"
                maskColor="var(--ds-background-neutral-hovered)"
                maskStrokeColor="var(--ds-border-focused)"
              />
            )}
          </ReactFlow>
        </VisitSelection>
      </div>
      {details && (
        <TreeDetails
          leaf={details}
          close={() => setDetails(null)}
          choose={choose}
        />
      )}
    </>
  );
}

export default function TicketTree() {
  const { report, snapshot, automatic } = useDashboard();
  const { ticket: key } = useSearch({ from: "/tree" });
  const navigate = useNavigate();
  const ticket =
    report.tickets.find((item) => item.key === key) ?? report.tickets[0];
  const detail = useJiraRead(
    automatic && key === ticket.key ? snapshot : undefined,
    { ticket: ticket.key },
  );
  const options = useMemo(
    () =>
      report.tickets.map(({ key, title }) => ({
        value: key,
        label: key + " · " + title,
      })),
    [report.tickets],
  );
  const choose = (key: string) =>
    void navigate({ to: "/tree", search: { ticket: key } });
  return (
    <ReactFlowProvider>
      <section className="panel tree-panel" aria-label="Node view">
        <TreeExplorer
          key={JSON.stringify([
            ticket.key,
            ticket.links.map((link) => link.key),
          ])}
          ticket={ticket}
          choose={choose}
        >
          <div className="min-w-48 flex-[2] max-w-lg">
            <Select
              aria-label="Choose ticket"
              options={options}
              value={options.find((option) => option.value === ticket.key)}
              onChange={(option) => {
                if (option) choose(option.value);
              }}
              placeholder="Find a ticket by key or title"
              maxMenuHeight={250}
            />
          </div>
        </TreeExplorer>
        <div className="flex flex-wrap justify-between gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
          <span>
            Drag a node to move · Alt-drag a branch · Shift-drag to select ·
            Drag canvas to pan
          </span>
          <span role="status">
            {detail.isFetching
              ? "Checking Jira…"
              : detail.isError
                ? "Showing saved ticket details."
                : "Linked work is shown for context."}
          </span>
        </div>
      </section>
    </ReactFlowProvider>
  );
}
