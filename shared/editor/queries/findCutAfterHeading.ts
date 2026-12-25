import { filter } from "es-toolkit/compat";
import type { ResolvedPos } from "prosemirror-model";
import { findBlockNodes } from "./findChildren";

/**
 * Find where the section started by a heading ends, which is before the next
 * heading of the same or a higher level, or at the end of the parent node.
 *
 * @param $pos The resolved position inside the heading.
 * @returns the resolved position at the end of the section.
 */
export function findCutAfterHeading($pos: ResolvedPos): ResolvedPos {
  const blocksAfterPos = filter(
    findBlockNodes($pos.doc, true),
    (block) => block.pos > $pos.pos
  );

  const d = $pos.depth - 1;
  const l = $pos.parent.attrs.level;
  let cut = $pos.end(-1);
  for (let i = blocksAfterPos.length - 1; i >= 0; i--) {
    const block = blocksAfterPos[i];
    const di = $pos.doc.resolve(block.pos).depth;
    const pi = block.pos;

    if (di < d) {
      cut = pi - 1;
      continue;
    }

    // The heading of a collapsible section is the title of its toggle block.
    const node =
      block.node.type.name === "container_toggle"
        ? block.node.firstChild
        : block.node;

    if (node?.type.name === "heading") {
      const li = node.attrs.level;
      if (di === d && li <= l) {
        cut = pi - 1;
      }
    }
  }

  return $pos.doc.resolve(cut);
}
