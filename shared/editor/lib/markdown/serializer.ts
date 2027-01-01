// @ts-nocheck
// https://raw.githubusercontent.com/ProseMirror/prosemirror-markdown/master/src/to_markdown.js
// forked for table support

import { isUUID } from "validator";
import { nameToEmoji } from "../emoji";

/** Options that control how a ProseMirror document is serialized to Markdown. */
type Options = {
  /** Whether list items are rendered without blank lines between them. */
  tightLists?: boolean;
  /**
   * Whether to emit portable, standard CommonMark intended to leave Outline,
   * such as when copying to the clipboard or exporting. When false the
   * serializer uses Outline's internal escaped representation, which round-trips
   * losslessly through its own parser but is not standard Markdown.
   */
  commonMark?: boolean;
};

// ::- A specification for serializing a ProseMirror document as
// Markdown/CommonMark text.
export class MarkdownSerializer {
  // :: (Object<(state: MarkdownSerializerState, node: Node, parent: Node, index: number)>, Object)
  // Construct a serializer with the given configuration. The `nodes`
  // object should map node names in a given schema to function that
  // take a serializer state and such a node, and serialize the node.
  //
  // The `marks` object should hold objects with `open` and `close`
  // properties, which hold the strings that should appear before and
  // after a piece of text marked that way, either directly or as a
  // function that takes a serializer state and a mark, and returns a
  // string. `open` and `close` can also be functions, which will be
  // called as
  //
  //     (state: MarkdownSerializerState, mark: Mark,
  //      parent: Fragment, index: number) → string
  //
  // Where `parent` and `index` allow you to inspect the mark's
  // context to see which nodes it applies to.
  //
  // Mark information objects can also have a `mixable` property
  // which, when `true`, indicates that the order in which the mark's
  // opening and closing syntax appears relative to other mixable
  // marks can be varied. (For example, you can say `**a *b***` and
  // `*a **b***`, but not `` `a *b*` ``.)
  //
  // To disable character escaping in a mark, you can give it an
  // `escape` property of `false`. Such a mark has to have the highest
  // precedence (must always be the innermost mark).
  //
  // The `expelEnclosingWhitespace` mark property causes the
  // serializer to move enclosing whitespace from inside the marks to
  // outside the marks. This is necessary for emphasis marks as
  // CommonMark does not permit enclosing whitespace inside emphasis
  // marks, see: http://spec.commonmark.org/0.26/#example-330
  constructor(nodes, marks) {
    // :: Object<(MarkdownSerializerState, Node)> The node serializer
    // functions for this serializer.
    this.nodes = nodes;
    // :: Object The mark serializer info.
    this.marks = marks;
  }

  // :: (Node, ?Object) → string
  // Serialize the content of the given node to
  // [CommonMark](http://commonmark.org/).
  serialize(content, options?: Options): string {
    const state = new MarkdownSerializerState(this.nodes, this.marks, options);
    state.renderContent(content);
    return state.out;
  }

  // Serialize the content and return both the markdown string and a
  // block-level position map that records the ProseMirror position range
  // and markdown character range for each top-level child node.
  serializeWithPositions(
    content,
    options?: Options
  ): { markdown: string; blockMap: BlockMapEntry[] } {
    const state = new MarkdownSerializerState(this.nodes, this.marks, options);
    state.blockMap = [];
    state.renderContent(content);
    return { markdown: state.out, blockMap: state.blockMap };
  }
}

// Matches strings that contain a character escaped anywhere in a line.
const escapeCharsTest = /[`*\\~]/;

// Matches strings that begin with syntax only special at the start of a line,
// after up to three spaces of indentation.
const startOfLineTest = /^ {0,3}(?:[:#>\-*+]|\d+\.(?=\s|$)|[a-z]\.(?=\s))/i;

// Tracks whether we have already warned about direct assignment to `out`,
// so a hot loop cannot flood the console.
let warnedDirectOutAssignment = false;

export interface BlockMapEntry {
  /** Start position in the ProseMirror document (offset within parent content). */
  pmFrom: number;
  /** End position in the ProseMirror document. */
  pmTo: number;
  /** Start character offset in the serialized markdown string. */
  mdFrom: number;
  /** End character offset in the serialized markdown string. */
  mdTo: number;
}

// ::- This is an object used to track state and expose
// methods related to markdown serialization. Instances are passed to
// node and mark serialization methods (see `toMarkdown`). Block nodes must
// write a leading blank line separately from their opener, so that list
// indentation and blockquote prefixes apply to the opener.
export class MarkdownSerializerState {
  inTable = false;
  inList = false;
  inTightList = false;
  inAutolink = false;
  closed = false;
  delim = "";
  _out = "";
  lastChar = "";
  options: Options;
  blockMap = null;
  markSpecs = new Map();

  // The serialized output so far. Use `append` to add to it — direct
  // assignment still works but reads the last character back out of the
  // string, which forces V8 to flatten the internal rope and is slow when
  // done repeatedly on large documents.
  get out() {
    return this._out;
  }

  set out(value) {
    if (!warnedDirectOutAssignment) {
      warnedDirectOutAssignment = true;
      // oxlint-disable-next-line no-console
      console.warn(
        "MarkdownSerializerState: assigning `out` directly is slow on large documents, use append() instead."
      );
    }
    this._out = value;
    this.lastChar = value === "" ? "" : value.charAt(value.length - 1);
  }

  constructor(nodes, marks, options) {
    this.nodes = nodes;
    this.marks = marks;
    this.delim = this._out = "";
    this.lastChar = "";
    this.closed = false;
    this.inTightList = false;
    this.inTable = false;
    // :: Object
    // The options passed to the serializer.
    //   tightLists:: ?bool
    //   Whether to render lists in a tight style. This can be overridden
    //   on a node level by specifying a tight attribute on the node.
    //   Defaults to false.
    this.options = options || {};
    if (typeof this.options.tightLists === "undefined") {
      this.options.tightLists = true;
    }
  }

  // :: (string)
  // Append a string to the output, tracking `lastChar` without reading
  // characters back out of `out` — that would force V8 to flatten the
  // internal rope, which is quadratic on large documents.
  append(content) {
    if (content) {
      this._out += content;
      this.lastChar = content.charAt(content.length - 1);
    }
  }

  flushClose(size) {
    if (this.closed) {
      if (!this.atBlank()) {
        this.append("\n");
      }
      if (size === null || size === undefined) {
        size = 2;
      }
      if (size > 1) {
        let delimMin = this.delim;
        const trim = /\s+$/.exec(delimMin);
        if (trim) {
          delimMin = delimMin.slice(0, delimMin.length - trim[0].length);
        }
        for (let i = 1; i < size; i++) {
          this.append(delimMin + "\n");
        }
      }
      this.closed = false;
    }
  }

  // :: (string, ?string, Node, ())
  // Render a block, prefixing each line with `delim`, and the first
  // line in `firstDelim`. `node` should be the node that is closed at
  // the end of the block, and `f` is a function that renders the
  // content of the block.
  wrapBlock(delim, firstDelim, node, f) {
    const old = this.delim;
    this.write(firstDelim || delim);
    this.delim += delim;
    f();
    this.delim = old;
    this.closeBlock(node);
  }

  atBlank() {
    return this.lastChar === "" || this.lastChar === "\n";
  }

  // :: ()
  // Ensure the current content ends with a newline.
  ensureNewLine() {
    if (!this.atBlank()) {
      this.append("\n");
    }
  }

  // :: (?string)
  // Prepare the state for writing output (closing closed paragraphs,
  // adding delimiters, and so on), and then optionally add content
  // (unescaped) to the output.
  write(content) {
    this.flushClose();
    if (this.delim && this.atBlank()) {
      this.append(this.delim);
    }
    if (content) {
      this.append(content);
    }
  }

  // :: (Node)
  // Close the block for the given node.
  closeBlock(node) {
    this.closed = node;
  }

  // :: (string, ?bool)
  // Add the given text to the document. When escape is not `false`,
  // it will be escaped.
  text(text, escape) {
    if (text.indexOf("\n") === -1) {
      this.textLine(text, escape);
      return;
    }
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      // A <br> in a table cell becomes a new line when the cell is parsed.
      const startOfLine =
        this.atBlank() ||
        this.closed ||
        (this.inTable && this.out.endsWith("<br>"));
      this.write();
      this.append(
        escape !== false ? this.esc(lines[i], startOfLine) : lines[i]
      );
      if (i !== lines.length - 1) {
        this.append("\n");
      }
    }
  }

  // Add a single line of text, see `text`.
  textLine(line, escape) {
    const startOfLine =
      this.atBlank() ||
      this.closed ||
      (this.inTable && this.out.endsWith("<br>"));
    this.write();
    this.append(escape !== false ? this.esc(line, startOfLine) : line);
  }

  // :: (Node)
  // Render the given node as a block.
  render(node, parent, index) {
    if (typeof parent === "number") {
      throw new Error("!");
    }
    this.nodes[node.type.name](this, node, parent, index);
  }

  // :: (Node)
  // Render the contents of `parent` as block nodes.
  renderContent(parent) {
    parent.forEach((node, offset, i) => {
      const trackingMap = this.blockMap;
      const mdFrom = trackingMap ? this.out.length : 0;
      // Suppress tracking during render so that nested renderContent calls
      // (e.g. inside list items, blockquotes) don't push entries with
      // parent-relative positions into the top-level map.
      if (trackingMap) {
        this.blockMap = null;
      }
      this.render(node, parent, i);
      if (trackingMap) {
        this.blockMap = trackingMap;
        trackingMap.push({
          pmFrom: offset,
          pmTo: offset + node.nodeSize,
          mdFrom,
          mdTo: this.out.length,
        });
      }
    });
  }

  // :: (Node)
  // Render the contents of `parent` as inline content.
  renderInline(parent) {
    const active = [];
    let trailing = "";
    const progress = (node, _, index) => {
      // Fast path for unmarked content between unmarked content.
      if (node && !node.marks.length && !active.length && !trailing) {
        this.render(node, parent, index);
        return;
      }

      // Marks without Markdown syntax, such as text color, are dropped so they
      // do not change how the marks around them are written.
      let marks = node
        ? node.marks.filter((m) => {
            const spec = this.markSpec(m.type.name);
            return spec.open !== "" || spec.close !== "";
          })
        : [];

      // Remove marks from `hard_break` that are the last node inside
      // that mark to prevent parser edge cases with new lines just
      // before closing marks.
      // (FIXME it'd be nice if we had a schema-agnostic way to
      // identify nodes that serialize as hard breaks)
      if (node && node.type.name === "hard_break") {
        marks = marks.filter((m) => {
          if (index + 1 === parent.childCount) {
            return false;
          }
          const next = parent.child(index + 1);
          return (
            m.isInSet(next.marks) && (!next.isText || /\S/.test(next.text))
          );
        });
      }

      let leading = trailing;
      trailing = "";
      // If whitespace has to be expelled from the node, adjust
      // leading and trailing accordingly.
      if (
        node &&
        node.isText &&
        marks.some((mark) => {
          const info = this.markSpec(mark.type.name);
          return info && info.expelEnclosingWhitespace;
        })
      ) {
        const afterLead = node.text.trimStart();
        const lead = node.text.slice(0, node.text.length - afterLead.length);
        const inner = afterLead.trimEnd();
        const trail = afterLead.slice(inner.length);
        leading += lead;
        trailing = trail;
        if (lead || trail) {
          node = inner ? node.withText(inner) : null;
          if (!node) {
            marks = active;
          }
        }
      }

      const inner = marks.length && marks[marks.length - 1],
        noEsc = inner && this.markSpec(inner.type.name).escape === false;
      const len = marks.length - (noEsc ? 1 : 0);

      // Try to reorder 'mixable' marks, such as em and strong, which
      // in Markdown may be opened and closed in different order, so
      // that order of the marks for the token matches the order in
      // active.
      outer: for (let i = 0; i < len; i++) {
        const mark = marks[i];
        if (!this.markSpec(mark.type.name).mixable) {
          break;
        }
        for (let j = 0; j < active.length; j++) {
          const other = active[j];
          if (!this.markSpec(other.type.name).mixable) {
            break;
          }
          if (mark.eq(other)) {
            if (i > j) {
              marks = marks
                .slice(0, j)
                .concat(mark)
                .concat(marks.slice(j, i))
                .concat(marks.slice(i + 1, len));
            } else if (j > i) {
              marks = marks
                .slice(0, i)
                .concat(marks.slice(i + 1, j))
                .concat(mark)
                .concat(marks.slice(j, len));
            }
            continue outer;
          }
        }
      }

      // Find the prefix of the mark set that didn't change
      let keep = 0;
      while (
        keep < Math.min(active.length, len) &&
        marks[keep].eq(active[keep])
      ) {
        ++keep;
      }

      // Close the marks that need to be closed
      while (keep < active.length) {
        this.text(this.markString(active.pop(), false, parent, index), false);
      }

      // Output any previously expelled trailing whitespace outside the marks
      if (leading) {
        this.text(leading);
      }

      // Open the marks that need to be opened
      if (node) {
        while (active.length < len) {
          const add = marks[active.length];
          active.push(add);
          this.text(this.markString(add, true, parent, index), false);
        }

        // Render the node. Special case code marks, since their content is not
        // escaped, apart from pipes in tables.
        if (noEsc && node.isText) {
          const text = this.inTable
            ? node.text.replace(/\|/gi, "\\$&")
            : node.text;

          this.text(
            this.markString(inner, true, parent, index) +
              text +
              this.markString(inner, false, parent, index + 1),
            false
          );
        } else {
          this.render(node, parent, index);
        }
      }
    };
    parent.forEach(progress);
    progress(null, null, parent.childCount);
  }

  // :: (Node, string, (number) → string)
  // Render a node's content as a list. `delim` should be the extra
  // indentation added to all lines except the first in an item,
  // `firstDelim` is a function going from an item index to a
  // delimiter for the first line of the item.
  renderList(node, delim, firstDelim) {
    // In tables, render list items inline separated by <br> to avoid
    // breaking the table structure with newlines
    if (this.inTable) {
      node.forEach((child, _, i) => {
        if (i > 0) {
          this.append(" <br> ");
        }
        this.append(firstDelim(i).trim() + " ");
        this.render(child, node, i);
      });
      return;
    }

    if (this.closed && this.closed.type === node.type) {
      this.flushClose(3);
    } else if (this.inTightList) {
      this.flushClose(1);
    }

    const isTight =
      typeof node.attrs.tight !== "undefined"
        ? node.attrs.tight
        : this.options.tightLists;
    const prevTight = this.inTightList;
    const prevList = this.inList;
    this.inList = true;
    this.inTightList = isTight;
    node.forEach((child, _, i) => {
      if (i && isTight) {
        this.flushClose(1);
      }
      this.wrapBlock(delim, firstDelim(i), node, () =>
        this.render(child, node, i)
      );
    });
    this.inList = prevList;
    this.inTightList = prevTight;
  }

  renderTable(node) {
    // A table with no rows is not valid Markdown and has nothing to serialize.
    if (node.childCount === 0) {
      return;
    }

    this.flushClose(1);

    const prevTable = this.inTable;
    this.inTable = true;

    // Calculate column widths from header row
    const columnWidths: number[] = [];
    const headerRow = node.child(0);
    headerRow.forEach((cell, _, j) => {
      // Use textContent length as minimum width (minimum 3 for separator)
      columnWidths[j] = Math.max(cell.textContent.length, 3);
    });

    // Ensure there is an empty newline above all tables
    this.write();
    this.append("\n");

    node.forEach((row, _, i) => {
      this.write();
      row.forEach((cell, _, j) => {
        this.append(j === 0 ? "| " : " | ");

        // A table row is a single line of Markdown, so render the cell into an
        // isolated buffer and flatten any newlines its block content (notices,
        // code fences, blockquotes, …) produced into <br>.
        const cellState = new MarkdownSerializerState(
          this.nodes,
          this.marks,
          this.options
        );
        cellState.inTable = true;
        cellState.markSpecs = this.markSpecs;
        cellState.inList = this.inList;
        cellState.inTightList = this.inTightList;

        cell.forEach((cellNode, _, index) => {
          if (index > 0) {
            cellState.append("\n");
          }

          if (!(
            cellNode.content.size === 0 && cellNode.type.name === "paragraph"
          )) {
            cellState.closed = false;
            cellState.render(cellNode, row, j);
          }
        });

        const content =
          cellState.out.indexOf("\n") === -1
            ? cellState.out
            : cellState.out.replace(/^\n+|\n+$/g, "").replace(/\n/g, "<br>");
        this.append(content);

        // Pad to column width
        const padding = Math.max(0, columnWidths[j] - content.length);
        this.append(" ".repeat(padding));
      });

      this.append(" |\n");

      // Header separator after first row
      if (i === 0) {
        this.write();
        headerRow.forEach((cell, _, j) => {
          const width = columnWidths[j];
          if (cell.attrs.alignment === "center") {
            this.append("|:" + "-".repeat(width) + ":");
          } else if (cell.attrs.alignment === "left") {
            this.append("|:" + "-".repeat(width + 1));
          } else if (cell.attrs.alignment === "right") {
            this.append("|" + "-".repeat(width + 1) + ":");
          } else {
            this.append("|" + "-".repeat(width + 2));
          }
        });
        this.append("|\n");
      }
    });

    this.inTable = prevTable;
  }

  // :: (string, ?bool, ?string) → string
  // Escape the given string so that it can safely appear in Markdown
  // content. If `startOfLine` is true, also escape characters that
  // has special meaning only at the start of the line.
  esc(
    str = "",
    startOfLine,
    context: "text" | "imageAlt" | "linkText" = "text"
  ) {
    if (context === "imageAlt") {
      str = str.replace(/\n/g, "");
    }
    if (escapeCharsTest.test(str)) {
      str = str.replace(/[`*\\~]/g, "\\$&");
    }

    // Link text that is read back as an attribute must not contain any marks. An
    // underscore before a letter or digit cannot close one, so it is left alone.
    if (context === "linkText") {
      str = str.replace(/[[\]$]|[=!](?=[=!])|_(?![a-z\d])/gi, "\\$&");
    }

    // Only escape an opening square bracket when the same line later contains a
    // `](`, meaning it could otherwise be parsed as an inline link or image
    if (context !== "linkText" && str.indexOf("](") !== -1) {
      str = str
        .split("\n")
        .map((line) => {
          const last = line.lastIndexOf("](");
          if (last === -1) {
            return line;
          }
          return line.slice(0, last).replace(/\[/g, "\\$&") + line.slice(last);
        })
        .join("\n");
    }

    // Image parsers read raw alt text, so escapes for entities and emoji would
    // become literal backslashes.
    if (context !== "imageAlt" && str.indexOf("&") !== -1) {
      str = str.replace(/&(?=#\d+;|#x[\da-f]+;|[a-z][a-z\d]*;)/gi, "\\&");
    }
    if (context !== "imageAlt" && str.indexOf(":") !== -1) {
      str = str.replace(/:([\w+-]+)(?=:)/g, (match, name) =>
        Object.hasOwn(nameToEmoji, name) || isUUID(name) ? "\\" + match : match
      );
    }
    if (context === "linkText") {
      str = str
        .replace(/</g, "&lt;")
        .replace(/\n/g, "&#10;")
        .replace(/\r/g, "&#13;");
    }
    if (startOfLine && startOfLineTest.test(str)) {
      str = str
        .replace(/^( {0,3})([:#>\-*+])/, "$1\\$2")
        .replace(/^( {0,3}\d+)\.(?=\s|$)/, "$1\\.")
        .replace(/^( {0,3}[a-z])\.(?=\s)/i, "$1\\.");
    }

    if (this.inTable && str.indexOf("|") !== -1) {
      str = str.replace(/\|/gi, "\\$&");
    }

    return str;
  }

  quote(str) {
    const wrap =
      str.indexOf('"') === -1 ? '""' : str.indexOf("'") === -1 ? "''" : "()";
    return wrap[0] + str + wrap[1];
  }

  // :: (string, number) → string
  // Repeat the given string `n` times.
  repeat(str, n) {
    let out = "";
    for (let i = 0; i < n; i++) {
      out += str;
    }
    return out;
  }

  // Get the serializer spec for a mark type. Specs are static, so each is
  // built once per serialization rather than on every lookup.
  markSpec(name) {
    let spec = this.markSpecs.get(name);
    if (!spec) {
      spec = this.marks[name]();
      this.markSpecs.set(name, spec);
    }
    return spec;
  }

  // : (Mark, bool, string?) → string
  // Get the markdown string for a given opening or closing mark.
  markString(mark, open, parent, index) {
    const info = this.markSpec(mark.type.name);
    const value = open ? info.open : info.close;
    return typeof value === "string" ? value : value(this, mark, parent, index);
  }
}
