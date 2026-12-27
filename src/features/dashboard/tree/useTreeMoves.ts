import { useMemo, useRef, useState } from "react";
import type {
  Edge,
  OnNodesChange,
  OnNodeDrag,
  XYPosition,
} from "@xyflow/react";
import type { TreeNode } from "./layout";

type Move = Partial<Pick<TreeNode, "position" | "selected" | "dragging">>;
type BranchDrag = { id: string; offsets: Map<string, XYPosition> };
type Placement =
  | { fixed: Map<string, XYPosition> }
  | { id: string; position: XYPosition };

// Each branch follows the displayed edges, including expanded relationship paths.
function branchDrag(
  root: TreeNode,
  nodes: TreeNode[],
  edges: Edge[],
): BranchDrag {
  const ids = new Set([root.id]);
  // ticketTree emits parent edges before the edges below them.
  for (const edge of edges) {
    if (ids.has(edge.source)) ids.add(edge.target);
  }
  const offsets = new Map<string, XYPosition>();
  for (const node of nodes) {
    if (node.id !== root.id && ids.has(node.id)) {
      offsets.set(node.id, {
        x: node.position.x - root.position.x,
        y: node.position.y - root.position.y,
      });
    }
  }
  return { id: root.id, offsets };
}

export function useTreeMoves(layout: TreeNode[], edges: Edge[]) {
  // Collapse in place. On expansion let Dagre make room around the clicked
  // card, keeping it steady even as a loading notice becomes a full branch.
  const [placement, setPlacement] = useState<Placement | null>(null);
  // React Flow invalidates the measured handle positions if a controlled
  // node loses its measurements. Keep them independent of drag and reset.
  const [measurements, setMeasurements] = useState(
    new Map<string, TreeNode["measured"]>(),
  );
  const measuredNodes = useMemo(
    () =>
      layout.map((node) => {
        const measured = measurements.get(node.id);
        return measured ? { ...node, measured } : node;
      }),
    [layout, measurements],
  );

  // Store only view overrides. Jira refreshes can replace the node content,
  // and collapsing a branch keeps its positions for when it reopens.
  const [moves, setMoves] = useState(new Map<string, Move>());
  const branch = useRef<BranchDrag | null>(null);
  const placed = useMemo(() => {
    const fixed = placement && "fixed" in placement ? placement.fixed : null;
    let dx = 0;
    let dy = 0;
    if (placement && "id" in placement) {
      const origin = measuredNodes.find((n) => n.id === placement.id);
      if (origin) {
        dx = placement.position.x - origin.position.x;
        dy = placement.position.y - origin.position.y;
      }
    }
    const base = measuredNodes.map((node) => {
      const position = fixed?.get(node.id);
      if (!position && !dx && !dy) return node;
      return {
        ...node,
        position: position ?? {
          x: node.position.x + dx,
          y: node.position.y + dy,
        },
      };
    });
    // React Flow uses object identity to skip unchanged nodes. Each edit
    // replaces just its own Move, and a fresh layout invalidates the cache.
    const cache = new WeakMap<Move, TreeNode>();
    return (overrides: Map<string, Move>) =>
      base.map((node) => {
        const move = overrides.get(node.id);
        if (!move) return node;
        let result = cache.get(move);
        if (!result) {
          result = { ...node, ...move };
          cache.set(move, result);
        }
        return result;
      });
  }, [measuredNodes, placement]);
  const nodes = useMemo(() => placed(moves), [placed, moves]);

  const onNodeDragStart: OnNodeDrag<TreeNode> = (event, node) => {
    branch.current = event.altKey ? branchDrag(node, nodes, edges) : null;
  };

  const onNodesChange: OnNodesChange<TreeNode> = (changes) => {
    const dimensions = changes.getByType("dimensions");
    if (dimensions.length) {
      setMeasurements((previous) => {
        const next = new Map(previous);
        for (const change of dimensions) {
          if (change.dimensions) next.set(change.id, change.dimensions);
        }
        return next;
      });
    }
    const edits = changes
      .toArray()
      .filter((c) => c.type === "select" || c.type === "position");
    if (!edits.length) return;
    const group = branch.current;
    setMoves((previous) => {
      const next = new Map(previous);
      for (const change of edits) {
        const { id } = change;
        if (change.type === "select") {
          next.set(id, { ...next.get(id), selected: change.selected });
        } else if (change.position) {
          const { position, dragging } = change;
          next.set(id, { ...next.get(id), position, dragging });
          if (group?.id === id) {
            for (const [child, offset] of group.offsets) {
              next.set(child, {
                ...next.get(child),
                position: {
                  x: position.x + offset.x,
                  y: position.y + offset.y,
                },
                dragging,
              });
            }
          }
        }
      }
      return next;
    });
  };

  return {
    nodes,
    onNodesChange,
    onNodeDragStart,
    onNodeDragStop: () => {
      branch.current = null;
    },
    hasMoves: Array.from(moves.values()).some((move) => move.position),
    clearSelection: () =>
      setMoves((previous) => {
        const next = new Map(previous);
        for (const [id, move] of previous) {
          if (move.selected) next.set(id, { ...move, selected: false });
        }
        return next;
      }),
    holdLayout: () =>
      setPlacement({ fixed: new Map(nodes.map((n) => [n.id, n.position])) }),
    expandAt: (id: string) => {
      const origin = nodes.find((n) => n.id === id);
      setPlacement(origin ? { id, position: origin.position } : null);
    },
    releaseLayout: () => setPlacement(null),
    reset: () => {
      setPlacement(null);
      setMoves(new Map());
    },
  };
}
