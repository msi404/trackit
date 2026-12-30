import { act, renderHook } from "@testing-library/react";
import { NodeChangeset } from "@xyflow/react";
import { expect, it } from "vitest";
import sample from "@/fixtures/workspace.json";
import { workspaceSchema } from "@/types/workspace";
import { type TreeNode, ticketTree } from "./layout";
import { useTreeMoves } from "./useTreeMoves";

const [ticket, child] = workspaceSchema.parse(sample)[0].tickets;

it("retains React Flow measurements during selection, branch movement and reset", () => {
  const { nodes, edges } = ticketTree(ticket, {});
  const { result } = renderHook(() => useTreeMoves(nodes, edges));
  const change = (edits: NodeChangeset<TreeNode>) =>
    act(() => result.current.onNodesChange(edits));
  const checkMeasurements = () => {
    for (const node of result.current.nodes) {
      expect(node.measured).toEqual({ width: node.width, height: node.height });
    }
  };
  change(
    new NodeChangeset<TreeNode>(
      nodes.map(({ id, width, height }) => ({
        type: "dimensions",
        id,
        dimensions: { width: width!, height: height! },
      })),
    ),
  );
  expect(result.current.hasMoves).toBe(false);
  change(
    new NodeChangeset<TreeNode>([
      { type: "select", id: "history", selected: true },
    ]),
  );
  checkMeasurements();
  const root = result.current.nodes.find((node) => node.id === "history")!;
  result.current.onNodeDragStart(
    new MouseEvent("mousemove", { altKey: true }),
    root,
    [root],
  );
  for (const dragging of [true, false]) {
    change(
      new NodeChangeset<TreeNode>([
        {
          type: "position",
          id: root.id,
          position: { x: 50, y: 110 },
          dragging,
        },
      ]),
    );
    checkMeasurements();
  }
  result.current.onNodeDragStop();
  act(() => result.current.reset());
  checkMeasurements();
});

it("moves only the requested nodes and keeps positions across a collapsed branch", () => {
  const layout = ticketTree(ticket, {});
  const { result, rerender } = renderHook(
    ({ nodes, edges }) => useTreeMoves(nodes, edges),
    { initialProps: layout },
  );
  const position = { x: 32, y: 125 };
  act(() =>
    result.current.onNodesChange(
      new NodeChangeset<TreeNode>([
        { type: "position", id: "timeline", position, dragging: false },
      ]),
    ),
  );
  const node = (id: string) => result.current.nodes.find((n) => n.id === id);
  expect(node("timeline")?.position).toEqual(position);
  expect(node("history")).toBe(layout.nodes.find((n) => n.id === "history"));
  rerender(ticketTree(ticket, { history: true }));
  expect(node("timeline")).toBeUndefined();
  rerender(ticketTree({ ...ticket, title: "Updated" }, {}));
  expect(node("timeline")?.position).toEqual(position);
  expect(node("timeline")?.data).toMatchObject({
    ticket: { title: "Updated" },
  });
  act(() => result.current.reset());
  expect(result.current.hasMoves).toBe(false);
  expect(node("timeline")?.position).toEqual(
    layout.nodes.find((n) => n.id === "timeline")?.position,
  );
});

it("reuses unaffected nodes when dragging one card after a group move", () => {
  const { nodes, edges } = ticketTree(ticket, {});
  const { result } = renderHook(() => useTreeMoves(nodes, edges));
  act(() => result.current.holdLayout());
  const root = result.current.nodes[0];
  const move = (x: number) =>
    act(() =>
      result.current.onNodesChange(
        new NodeChangeset<TreeNode>([
          {
            type: "position",
            id: root.id,
            position: { x, y: 30 },
            dragging: true,
          },
        ]),
      ),
    );
  result.current.onNodeDragStart(
    new MouseEvent("mousemove", { altKey: true }),
    root,
    [root],
  );
  move(20);
  result.current.onNodeDragStop();
  const group = result.current.nodes;
  move(50);
  const after = result.current.nodes;
  expect(after[0].position.x).toBe(50);
  expect(after[0].data).toBe(group[0].data);
  for (let i = 1; i < after.length; i++) expect(after[i]).toBe(group[i]);
});

it("holds the layout through consecutive collapses and late ticket updates", () => {
  const open = ticketTree(
    ticket,
    {},
    new Set(["link-0"]),
    new Map([[ticket.links[0].key, { ticket: child }]]),
  );
  const { result, rerender } = renderHook(
    ({ nodes, edges }) => useTreeMoves(nodes, edges),
    { initialProps: open },
  );
  const positions = new Map(open.nodes.map((n) => [n.id, n.position]));
  for (const collapsed of [
    { history: false, links: false },
    { history: true, links: false },
    { history: true, links: true },
  ]) {
    act(() => result.current.holdLayout());
    rerender(ticketTree(ticket, collapsed));
    rerender(ticketTree({ ...ticket, title: "Updated" }, collapsed));
    expect(result.current.hasMoves).toBe(false);
    for (const node of result.current.nodes) {
      expect(node.position).toEqual(positions.get(node.id));
    }
  }
  act(() => result.current.releaseLayout());
  const reopened = ticketTree(ticket, {});
  rerender(reopened);
  expect(result.current.nodes).toEqual(reopened.nodes);
});

it("keeps the expanded card in place through loading and layout changes", () => {
  const { result, rerender } = renderHook(
    ({ nodes, edges }) => useTreeMoves(nodes, edges),
    { initialProps: ticketTree(ticket, { links: true }) },
  );
  const position = (id: string) =>
    result.current.nodes.find((node) => node.id === id)!.position;
  const links = position("links");
  act(() => result.current.expandAt("links"));
  rerender(ticketTree(ticket, {}));
  expect(position("links")).toEqual(links);
  const related = position("related");
  act(() => result.current.expandAt("related"));
  const open = new Set(["link-0"]);
  rerender(ticketTree(ticket, {}, open));
  expect(position("related")).toEqual(related);
  rerender(
    ticketTree(
      ticket,
      {},
      open,
      new Map([[ticket.links[0].key, { ticket: child }]]),
    ),
  );
  expect(position("related")).toEqual(related);
  expect(position("link-0/history").x).toBeGreaterThan(related.x);
});

it("clears click selection without undoing manual positions", () => {
  const { nodes, edges } = ticketTree(ticket, {});
  const { result } = renderHook(() => useTreeMoves(nodes, edges));
  const position = { x: 250, y: 30 };
  act(() => {
    result.current.onNodesChange(
      new NodeChangeset<TreeNode>([
        { type: "select", id: "ticket", selected: true },
        { type: "position", id: "ticket", position, dragging: false },
      ]),
    );
    result.current.clearSelection();
  });
  expect(result.current.nodes[0]).toMatchObject({ position, selected: false });
});

it("moves all expanded descendants by the same amount only during an Alt drag", () => {
  const { nodes, edges } = ticketTree(
    ticket,
    {},
    new Set(["link-0"]),
    new Map([[ticket.links[0].key, { ticket: child }]]),
  );
  const { result } = renderHook(() => useTreeMoves(nodes, edges));
  const root = nodes.find((n) => n.id === "links")!;
  const shifted = ({ position }: TreeNode) => ({
    x: position.x + 75,
    y: position.y - 50,
  });
  act(() => {
    result.current.onNodeDragStart(
      new MouseEvent("mousemove", { altKey: true }),
      root,
      [root],
    );
    result.current.onNodesChange(
      new NodeChangeset<TreeNode>([
        {
          type: "position",
          id: root.id,
          position: shifted(root),
          dragging: false,
        },
      ]),
    );
    result.current.onNodeDragStop();
  });
  for (const node of nodes) {
    const moved =
      node.id === "links" ||
      node.id === "related" ||
      node.id.startsWith("link-0/");
    expect(
      result.current.nodes.find((n) => n.id === node.id)?.position,
    ).toEqual(moved ? shifted(node) : node.position);
  }
  act(() =>
    result.current.onNodesChange(
      new NodeChangeset<TreeNode>([
        {
          type: "position",
          id: root.id,
          position: root.position,
          dragging: false,
        },
      ]),
    ),
  );
  expect(
    result.current.nodes.find((n) => n.id === "related")?.position,
  ).toEqual(shifted(nodes.find((n) => n.id === "related")!));
});
