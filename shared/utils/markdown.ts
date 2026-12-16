const escapes: [RegExp, string][] = [
  [/\\/g, "\\\\"],
  [/\*/g, "\\*"],
  [/^-/g, "\\-"],
  [/^\+ /g, "\\+ "],
  [/^(=+)/g, "\\$1"],
  [/^(#{1,6}) /g, "\\$1 "],
  [/`/g, "\\`"],
  [/^~~~/g, "\\~~~"],
  [/\[/g, "\\["],
  [/\]/g, "\\]"],
  [/\(/g, "\\("], // OLN-91
  [/\)/g, "\\)"], // OLN-91
  [/^>/g, "\\>"],
  [/_/g, "\\_"],
  [/^(\d+)\. /g, "$1\\. "],
  [/\$/g, "\\$"],
];

/**
 * Escape markdown characters in a string
 *
 * @param text - The text to escape
 * @returns The escaped text
 */
export const escape = function (text: string) {
  return escapes.reduce(function (accumulator, esc) {
    return accumulator.replace(esc[0], esc[1]);
  }, text);
};

/**
 * Unescape markdown characters in a string
 *
 * @param text - The text to unescape
 * @returns The unescaped text
 */
export const unescape = function (text: string) {
  return text.replace(/\\([\\*+-\d.])/g, "$1");
};

/**
 * Pattern source for the label of a markdown link, without its brackets. The
 * label can hold escaped characters and one level of balanced brackets, such
 * as a linked image.
 */
export const markdownLinkLabel = String.raw`(?:\\.|[^[\]\\]|\[(?:\\.|[^[\]\\])*\])*`;

/**
 * Matches a markdown link or image, capturing its label and the text between
 * its parentheses. The destination can hold one level of balanced
 * parentheses.
 */
const linkRegex = new RegExp(
  String.raw`(!?\[)(${markdownLinkLabel})\]\(((?:[^()]|\([^()]*\))*)\)`,
  "g"
);

/**
 * Replaces the destination of every markdown link and image in a string.
 *
 * Understands the angle-bracket form used when a destination contains spaces,
 * and preserves any link title.
 *
 * @param text The markdown text to rewrite.
 * @param replace Called with each destination and the link label; return the
 *   replacement, or undefined to leave the link as it was written.
 * @returns The markdown with replaced destinations.
 */
export function replaceMarkdownLinks(
  text: string,
  replace: (href: string, label: string) => string | undefined
): string {
  return text.replace(
    linkRegex,
    (_match, opening: string, label: string, target: string) => {
      const leading = target.length - target.trimStart().length;
      const trimmed = target.trim();

      // Links nested in the label, such as a linked image, are replaced too.
      const prefix = `${opening}${replaceMarkdownLinks(label, replace)}](`;

      let href: string;
      let title: string;

      if (trimmed.startsWith("<")) {
        const end = trimmed.indexOf(">");
        if (end === -1) {
          return `${prefix}${target})`;
        }
        href = trimmed.slice(1, end);
        title = target.slice(leading + end + 1);
      } else {
        [href] = trimmed.split(/\s/, 1);
        if (!href) {
          return `${prefix}${target})`;
        }
        title = target.slice(leading + href.length);
      }

      const replacement = replace(href, label);
      return replacement === undefined
        ? `${prefix}${target})`
        : `${prefix}${replacement}${title})`;
    }
  );
}
