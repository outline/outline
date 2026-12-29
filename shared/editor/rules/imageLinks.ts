import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";

/**
 * A markdown-it plugin that moves the link around an image onto the image
 * token as `href` and `linkTitle` attributes. The image node then holds the
 * link in `attrs.marks`, the same form the editor writes, and not as a node mark.
 *
 * @param md the markdown-it instance.
 */
export default function imageLinks(md: MarkdownIt) {
  md.core.ruler.push("image_links", (state) => {
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) {
        continue;
      }

      let link: Token | undefined;
      const children: Token[] = [];

      for (const token of block.children) {
        if (token.type === "link_open") {
          link = token;
        } else if (token.type === "link_close") {
          link = undefined;
        } else if (token.type === "image" && link) {
          token.attrSet("href", link.attrGet("href") ?? "");
          token.attrSet("linkTitle", link.attrGet("title") ?? "");

          // Close the link before the image and open it again after, so text
          // in the same link keeps it.
          children.push(new state.Token("link_close", "a", -1), token, link);
          continue;
        }
        children.push(token);
      }

      // Remove the empty links that the split leaves.
      block.children = children.filter(
        (token, i) =>
          !(
            token.type === "link_open" && children[i + 1]?.type === "link_close"
          ) &&
          !(
            token.type === "link_close" && children[i - 1]?.type === "link_open"
          )
      );
    }
  });
}
