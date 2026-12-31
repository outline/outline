import type { NavigationNode } from "../types";
import shallowEqual from "./shallowEqual";
import naturalSort from "./naturalSort";

type Sort = {
  field: string;
  direction: "asc" | "desc";
};

/**
 * Inserts a node after one of its siblings.
 *
 * @param nodes The sibling nodes to insert into.
 * @param node The node to insert.
 * @param previousId The id of the sibling to insert after. The node is inserted
 *   first when there is no sibling with this id.
 * @returns a new list that includes the node.
 */
export const insertNavigationNode = (
  nodes: NavigationNode[],
  node: NavigationNode,
  previousId: string | null
): NavigationNode[] => {
  const index = nodes.findIndex((sibling) => sibling.id === previousId) + 1;
  return [...nodes.slice(0, index), node, ...nodes.slice(index)];
};

export const sortNavigationNodes = (
  nodes: NavigationNode[],
  sort: Sort,
  sortChildren = true
): NavigationNode[] => {
  // "index" field is manually sorted and is represented by the documentStructure
  // already saved in the database, no further sort is needed
  if (sort.field === "index") {
    return nodes;
  }

  const orderedDocs = naturalSort(nodes, sort.field, {
    direction: sort.direction,
  });

  if (!sortChildren) {
    return orderedDocs;
  }

  return orderedDocs.map((node) => {
    const sortedChildren = sortNavigationNodes(
      node.children,
      sort,
      sortChildren
    );
    // Preserve the original node reference if children order didn't change.
    // This allows React.memo to skip re-renders of unchanged tree nodes.
    if (shallowEqual(sortedChildren, node.children)) {
      return node;
    }
    return { ...node, children: sortedChildren };
  });
};
