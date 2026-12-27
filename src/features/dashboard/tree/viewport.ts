import type { Viewport } from "@xyflow/react";
import type { TreeNode } from "./layout";

export const fit = { padding: "20px", maxZoom: 1.1 } as const;

// React Flow's translateExtent bounds the whole canvas. Here only a small
// piece of one actual node needs to stay reachable, even across empty gaps.
export function keepNodeVisible(
  view: Viewport,
  nodes: TreeNode[],
  width: number,
  height: number,
): Viewport {
  if (!width || !height) return view;
  const { x, y, zoom } = view;
  let closest = view;
  let best = Infinity;
  for (const node of nodes) {
    const w = (node.width ?? 0) * zoom;
    const h = (node.height ?? 0) * zoom;
    const left = node.position.x * zoom;
    const top = node.position.y * zoom;
    // Clamp each axis separately so dragging along the edge still works.
    const grip = Math.min(16, w, h, width, height);
    const nextX = Math.max(grip - left - w, Math.min(x, width - grip - left));
    const nextY = Math.max(grip - top - h, Math.min(y, height - grip - top));
    if (nextX === x && nextY === y) return view;
    const distance = (nextX - x) ** 2 + (nextY - y) ** 2;
    if (distance < best) {
      closest = { x: nextX, y: nextY, zoom };
      best = distance;
    }
  }
  return closest;
}
