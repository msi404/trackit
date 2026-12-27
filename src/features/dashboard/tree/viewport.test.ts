import { expect, it } from "vitest";
import sample from "@/fixtures/workspace.json";
import { workspaceSchema } from "@/types/workspace";
import { ticketTree } from "./layout";
import { keepNodeVisible } from "./viewport";

const ticket = workspaceSchema.parse(sample)[0].tickets[0];
const { nodes } = ticketTree(ticket, {});
const root = { ...nodes[0], position: { x: 0, y: 0 } };

it("allows panning to any edge while a piece of a single node remains visible", () => {
  for (const zoom of [0.5, 1, 2]) {
    const view = { x: 720, y: 340, zoom };
    expect(keepNodeVisible(view, [root], 740, 360)).toEqual(view);
    expect(
      keepNodeVisible({ x: 5000, y: 4000, zoom }, [root], 740, 360),
    ).toEqual({ x: 724, y: 344, zoom });
    expect(
      keepNodeVisible({ x: -5000, y: -4000, zoom }, [root], 740, 360),
    ).toEqual({
      x: 16 - root.width! * zoom,
      y: 16 - root.height! * zoom,
      zoom,
    });
  }
});

it("stops at an actual node in a sparse layout and allows sliding along the edge", () => {
  const far = { ...root, position: { x: 3000, y: -100 } };
  const pan = (x: number, y: number) =>
    keepNodeVisible({ x, y, zoom: 1 }, [root, far], 740, 360);
  expect(pan(-450, 120)).toEqual({ x: 16 - root.width!, y: 120, zoom: 1 });
  expect(pan(-450, 40)).toEqual({ x: 16 - root.width!, y: 40, zoom: 1 });
  expect(pan(-2900, 130)).toEqual({ x: -2900, y: 130, zoom: 1 });
});

it("lets a zoomed-out layout move freely even if it fits in the window", () => {
  const view = { x: 1000, y: 500, zoom: 0.5 };
  expect(keepNodeVisible(view, nodes, 1200, 650)).toEqual(view);
});
