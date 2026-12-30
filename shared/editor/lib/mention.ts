import type { Node } from "prosemirror-model";
import { MentionType } from "../../types";

/**
 * Whether a mention can be displayed as a preview card.
 *
 * @param node the node to check.
 * @returns true if the node is a mention that supports the card display.
 */
export function canDisplayAsCard(node: Node): boolean {
  return (
    node.type.name === "mention" && cardMentionTypes.includes(node.attrs.type)
  );
}

const cardMentionTypes: string[] = [
  MentionType.URL,
  MentionType.Document,
  MentionType.Collection,
];
