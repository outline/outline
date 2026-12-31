import type { NavigationNode } from "../types";
import { insertNavigationNode } from "./collections";

const buildNode = (id: string): NavigationNode => ({
  id,
  title: id,
  url: `/doc/${id}`,
  children: [],
});

describe("insertNavigationNode", () => {
  const nodes = [buildNode("a"), buildNode("b")];
  const insert = (previousId: string | null) =>
    insertNavigationNode(nodes, buildNode("draft"), previousId).map(
      (node) => node.id
    );

  it("should insert the node after the previous sibling", () => {
    expect(insert("a")).toEqual(["a", "draft", "b"]);
    expect(insert("b")).toEqual(["a", "b", "draft"]);
  });

  it("should insert the node first without a previous sibling", () => {
    expect(insert(null)).toEqual(["draft", "a", "b"]);
    expect(insert("missing")).toEqual(["draft", "a", "b"]);
  });
});
