import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { limitPreviewCache } from "./previewCache";

it("evicts the least recently viewed idle preview and leaves active images and stories alone", () => {
  const client = new QueryClient();
  const stop = limitPreviewCache(client.getQueryCache(), 6);
  const key = (id: string) => ["jira", "attachment", "WEB-1", id];
  const read = (id: string) =>
    new QueryObserver(client, {
      queryKey: key(id),
      staleTime: Infinity,
    }).subscribe(() => {});
  const add = (id: string) => client.setQueryData(key(id), { src: "abc" });
  client.setQueryData(["jira", "planning"], ["WEB-1"]);
  add("1");
  add("2");
  read("1")();
  add("3");
  expect(client.getQueryData(key("2"))).toBeUndefined();
  const close = read("1");
  add("4");
  expect(client.getQueryData(key("1"))).toBeDefined();
  expect(client.getQueryData(key("3"))).toBeDefined();
  close();
  expect(client.getQueryData(key("3"))).toBeUndefined();
  expect(client.getQueryData(["jira", "planning"])).toEqual(["WEB-1"]);
  client.clear();
  stop();
});
