import { describe, expect, it } from "vitest";
import sample from "@/fixtures/workspace.json";
import { workspaceSchema } from "@/types/workspace";
import { ticketTree } from "./layout";
import { loadLinkedTicket } from "@/services/workspace";

const tickets = workspaceSchema.parse(sample)[0].tickets;
const expanded = { history: false, links: false };

describe("ticket tree", () => {
  it("expands per relationship, attaches visits to their owner and stops cycles", async () => {
    const root = tickets[0];
    const ticket = { ...root, links: [root.links[0], root.links[0]] };
    const contexts = new Map([
      ["API-126", await loadLinkedTicket("API-126", true)],
      ["API-114", await loadLinkedTicket("API-114", true)],
    ]);
    const open = new Set(["link-0", "link-0/link-0", "link-0/link-0/link-0"]);
    const { nodes, edges } = ticketTree(
      ticket,
      { "link-0/history": true },
      open,
      contexts,
    );
    const node = (id: string) => nodes.find((n) => n.id === id)?.data;
    expect(node("link-0/timeline")).toBeUndefined();
    expect(node("timeline")).toMatchObject({ ticket: { key: root.key } });
    expect(node("link-1/history")).toBeUndefined();
    expect(node("link-0/link-0/timeline")).toMatchObject({
      ticket: { key: "API-114" },
    });
    expect(node("link-0/link-0/related")).toMatchObject({
      rows: expect.arrayContaining([
        expect.objectContaining({
          id: "link-0/link-0/link-0",
          backTo: "link-0",
          expanded: false,
        }),
      ]),
    });
    expect(edges.find((e) => e.target === "link-0/links")).toMatchObject({
      source: "related",
      sourceHandle: "link-0",
    });
    expect(edges).toHaveLength(nodes.length - 1);
    expect(node("link-0/link-0/link-0/history")).toBeUndefined();
    expect(
      ticketTree(ticket, {}, new Set(), contexts).nodes.some((n) =>
        n.id.includes("/"),
      ),
    ).toBe(false);
  });

  it("preserves links with incomplete history and distinguishes loading from failure", () => {
    const ticket = tickets[0];
    const open = new Set(["link-0"]);
    expect(ticketTree(ticket, {}, open).nodes.at(-1)?.data).toMatchObject({
      message: "Loading API-126…",
    });
    expect(
      ticketTree(
        ticket,
        {},
        open,
        new Map([["API-126", { error: "Offline" }]]),
      ).nodes.at(-1)?.data,
    ).toMatchObject({ message: "Offline", retryKey: "API-126" });
    const partial = ticketTree(
      ticket,
      {},
      open,
      new Map([["API-126", { links: ticket.links }]]),
    );
    expect(
      partial.nodes.find((n) => n.id === "link-0/history")?.data,
    ).toMatchObject({ kind: "notice" });
    expect(
      partial.nodes.find((n) => n.id === "link-0/related")?.data,
    ).toMatchObject({ kind: "related" });
  });

  it("keeps the exact visit order and separate returns to QA", () => {
    const ticket = tickets.find((item) => item.key === "WEB-243")!;
    const { nodes, edges } = ticketTree(ticket, expanded);
    const timeline = nodes.find((node) => node.id === "timeline")!;
    expect(timeline.data.kind).toBe("timeline");
    if (timeline.data.kind !== "timeline") throw new Error("Missing timeline");
    const visits = timeline.data.ticket.visits;
    expect(visits).toEqual(ticket.visits);
    expect(visits.filter((visit) => visit.status === "In QA")).toHaveLength(2);
    expect(
      edges.filter((edge) => edge.source === "history").map((e) => e.target),
    ).toEqual(["timeline"]);
    expect(nodes.find((node) => node.id === "links")?.data).toMatchObject({
      count: 0,
      expanded: false,
    });
    expect(edges).toHaveLength(nodes.length - 1);
  });

  it("preserves separate relationships to the same issue without adding status visits", () => {
    const first = tickets[0];
    const link = first.links[0];
    const ticket = {
      ...first,
      links: [link, { ...link, relation: "relates to" }],
    };
    const { nodes, edges } = ticketTree(ticket, expanded);
    expect(nodes.filter((node) => node.data.kind === "timeline")).toHaveLength(
      1,
    );
    expect(
      edges
        .filter((edge) => edge.source === "links")
        .map((edge) => edge.target),
    ).toEqual(["related"]);
    expect(nodes.find((node) => node.id === "related")?.data).toMatchObject({
      rows: [
        { id: "link-0", item: link },
        { id: "link-1", item: { relation: "relates to", key: link.key } },
      ],
    });
    const collapsed = ticketTree(ticket, { history: true, links: false });
    expect(collapsed.nodes.map((node) => node.id)).toEqual([
      "ticket",
      "history",
      "links",
      "related",
    ]);
    const history = ticketTree(ticket, { history: false, links: true });
    expect(history.edges.some((edge) => edge.source === "links")).toBe(false);
  });

  it("gives expanded rows their own connectors even when they share a ticket", () => {
    const [root, child] = tickets;
    const link = { ...root.links[0], key: child.key };
    const { nodes, edges } = ticketTree(
      { ...root, links: Array(10).fill(link) },
      {},
      new Set(["link-0", "link-9"]),
      new Map([[child.key, { ticket: child }]]),
      4,
      2,
    );
    expect(nodes.find((node) => node.id === "related")?.data).toMatchObject({
      visibleRows: 2,
    });
    for (const path of ["link-0", "link-9"]) {
      const children = edges.filter((edge) => edge.sourceHandle === path);
      expect(children.map((edge) => edge.target)).toEqual([
        path + "/history",
        path + "/links",
      ]);
      expect(children.every((edge) => edge.source === "related")).toBe(true);
    }
    expect(nodes.some((node) => node.id === "link-1/history")).toBe(false);
  });

  it("keeps nested branch controls close to the current visit on long tickets", () => {
    const root = tickets[0];
    const child = {
      ...root,
      key: root.links[0].key,
      visits: Array.from({ length: 27 }, (_, i) => root.visits[i % 5]),
      links: Array.from({ length: 8 }, (_, i) => ({
        ...root.links[0],
        key: "OPS-" + i,
      })),
    };
    const { nodes } = ticketTree(
      root,
      {},
      new Set(["link-0"]),
      new Map([[child.key, { ticket: child }]]),
    );
    const childNode = (suffix: string) =>
      nodes.find((n) => n.id === "link-0/" + suffix)!;
    const timeline = childNode("timeline");
    expect(timeline.data).toMatchObject({ ticket: { visits: child.visits } });
    expect(timeline.height).toBeLessThan(500);
    expect(childNode("links").position.y).toBeLessThan(
      childNode("related").position.y + childNode("related").height!,
    );
    expect(childNode("history").position.y).toBeGreaterThan(
      timeline.position.y,
    );
  });

  it("lays out long histories and linked items without overlapping nodes", () => {
    const ticket = {
      ...tickets[0],
      visits: Array.from({ length: 32 }, (_, i) => tickets[0].visits[i % 5]),
      links: Array.from({ length: 18 }, () => tickets[0].links[0]),
    };
    const { nodes } = ticketTree(ticket, expanded);
    const leaves = nodes.filter(
      ({ data }) => data.kind === "timeline" || data.kind === "related",
    );
    expect(leaves).toHaveLength(2);
    expect(leaves[1].height).toBeLessThan(400);
    expect(leaves[1].data).toMatchObject({
      visibleRows: 4,
      rows: ticket.links.map((item) => ({ item })),
    });
    const first = leaves[0];
    expect(first.id).toBe("timeline");
    expect(first.height).toBeLessThan(500);
    for (let i = 1; i < leaves.length; i++) {
      const previous = leaves[i - 1];
      expect(leaves[i].position.y).toBeGreaterThan(
        previous.position.y + previous.height!,
      );
    }
  });
});
