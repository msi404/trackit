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
  // Collapsing removes nodes. Keep the remaining ones in place until the
  // next expansion needs Dagre to make space for new nodes.
  const [held, setHeld] = useState<Map<string, XYPosition> | null>(null);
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
  const nodes = useMemo(
    () =>
      measuredNodes.map((node) => {
        const move = moves.get(node.id);
        const position = held?.get(node.id);
        if (position) return { ...node, position, ...move };
        return move ? { ...node, ...move } : node;
      }),
    [measuredNodes, moves, held],
  );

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
    layoutHeld: held !== null,
    holdLayout: () => setHeld(new Map(nodes.map((n) => [n.id, n.position]))),
    releaseLayout: () => setHeld(null),
    reset: () => {
      setHeld(null);
      setMoves(new Map());
    },
  };
}
