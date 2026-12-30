import { action, observable } from "mobx";
import { v4 as uuidv4 } from "uuid";
import type { Node, Schema } from "prosemirror-model";
import { Fragment, Slice } from "prosemirror-model";
import type { Command, EditorState } from "prosemirror-state";
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { Primitive } from "utility-types";
import type { WidgetProps } from "@shared/editor/lib/Extension";
import Extension from "@shared/editor/lib/Extension";
import { addMark } from "@shared/editor/commands/addMark";
import { pasteIntoListItem } from "@shared/editor/commands/pasteIntoListItem";
import { codeLanguages } from "@shared/editor/lib/code";
import isMarkdown from "@shared/editor/lib/isMarkdown";
import normalizePastedMarkdown from "@shared/editor/lib/markdown/normalize";
import { isRemoteTransaction } from "@shared/editor/lib/multiplayer";
import { recreateTransform } from "@shared/editor/lib/prosemirror-recreate-transform";
import { isInCode } from "@shared/editor/queries/isInCode";
import { isList } from "@shared/editor/queries/isList";
import type { MenuItem } from "@shared/editor/types";
import { IconType, MentionType } from "@shared/types";
import { determineIconType } from "@shared/utils/icon";
import parseCollectionSlug from "@shared/utils/parseCollectionSlug";
import parseDocumentSlug from "@shared/utils/parseDocumentSlug";
import {
  isCollectionUrl,
  isDocumentUrl,
  isUrl,
  signedUrlToAttachmentUrl,
} from "@shared/utils/urls";
import stores from "~/stores";
import { PasteMenu } from "../components/PasteMenu";

export default class PasteHandler extends Extension {
  state: {
    open: boolean;
    query: string;
    pastedText: string | string[];
  } = observable({
    open: false,
    query: "",
    pastedText: "",
  });

  get name() {
    return "paste-handler";
  }

  private key = new PluginKey(this.name);

  get plugins() {
    return [
      new Plugin({
        key: this.key,
        props: {
          transformPastedHTML: (html: string) => {
            if (isDropboxPaper(html)) {
              // Fixes double paragraphs when pasting from Dropbox Paper
              html = html.replace(/<div><br><\/div>/gi, "<p></p>");
            }
            return this.nestStrayLists(html);
          },
          transformPasted: (slice) => this.replaceSignedUrls(slice),
          handleDOMEvents: {
            keydown: (_, event) => {
              this.shiftKey = event.shiftKey;
              return false;
            },
            keyup: (_, event) => {
              this.shiftKey = event.shiftKey;
              return false;
            },
          },
          handlePaste: (view, event: ClipboardEvent, slice: Slice) => {
            // Do nothing if the document isn't currently editable or there is no clipboard data
            if (!view.editable || !event.clipboardData) {
              return false;
            }

            const { state, dispatch } = view;
            const iframeSrc = parseSingleIframeSrc(
              event.clipboardData.getData("text/plain")
            );
            const text =
              iframeSrc && !isInCode(state)
                ? iframeSrc
                : event.clipboardData.getData("text/plain");
            const html = event.clipboardData.getData("text/html");
            const vscode = event.clipboardData.getData("vscode-editor-data");

            // If the users selection is currently in a code block then paste
            // as plain text, ignore all formatting and HTML content.
            if (isInCode(state, { inclusive: true })) {
              event.preventDefault();
              view.dispatch(state.tr.insertText(text));
              return true;
            }

            // Because VSCode is an especially popular editor that places metadata
            // on the clipboard, we can parse it to find out what kind of content
            // was pasted.
            const vscodeMeta = vscode ? JSON.parse(vscode) : undefined;
            const pasteCodeLanguage = vscodeMeta?.mode;
            const supportsCodeBlock = !!state.schema.nodes.code_block;
            const supportsCodeMark = !!state.schema.marks.code_inline;

            if (!this.shiftKey) {
              // If the HTML on the clipboard is from Prosemirror then the best
              // compatibility is to just use the HTML parser, regardless of
              // whether it "looks" like Markdown, see: outline/outline#2416
              // A bare url is handled below, the same as one from elsewhere.
              if (html?.includes("data-pm-slice") && !isBareUrl(slice)) {
                return pasteIntoListItem(slice)(state, dispatch);
              }

              // If the HTML on the clipboard is from Claude then the best
              // compatibility is to just use the HTML parser.
              if (html?.includes("font-claude-response-body")) {
                return false;
              }

              // Check if the clipboard contents can be parsed as a single url.
              // Trim first so surrounding whitespace from the clipboard (e.g. a
              // trailing newline appended by the source) doesn't prevent URL
              // detection and skip the paste menu.
              const trimmedText = text.trim();
              if (isUrl(trimmedText)) {
                const href =
                  signedUrlToAttachmentUrl(trimmedText) ?? trimmedText;

                // If there is selected text then we want to wrap it in a link to
                // the url, replacing any existing link.
                if (!state.selection.empty) {
                  addMark(this.editor.schema.marks.link, {
                    href,
                  })(state, dispatch);
                  return true;
                }

                // Is the link a link to a document? If so, we can grab the title and insert it.
                const containsHash = trimmedText.includes("#");

                if (isDocumentUrl(trimmedText)) {
                  const slug = parseDocumentSlug(trimmedText);

                  if (slug) {
                    void stores.documents
                      .fetch(slug)
                      .then((document) => {
                        if (view.isDestroyed) {
                          return;
                        }
                        if (document) {
                          if (state.schema.nodes.mention) {
                            const { hash } = new URL(trimmedText);
                            const trimmedHash = hash.substring(1);

                            view.dispatch(
                              view.state.tr.replaceWith(
                                state.selection.from,
                                state.selection.to,
                                state.schema.nodes.mention.create({
                                  type: MentionType.Document,
                                  modelId: document.id,
                                  label: document.displayTitle,
                                  id: uuidv4(),
                                  anchorId: trimmedHash.length
                                    ? trimmedHash
                                    : undefined,
                                })
                              )
                            );
                          } else {
                            const { hash } = new URL(trimmedText);
                            const hasEmoji =
                              determineIconType(document.icon) ===
                              IconType.Emoji;

                            const title = `${hasEmoji ? document.icon + " " : ""}${
                              document.displayTitle
                            }`;

                            this.insertLink(`${document.path}${hash}`, title);
                          }
                        }
                      })
                      .catch(() => {
                        if (view.isDestroyed) {
                          return;
                        }
                        this.insertLink(trimmedText);
                      });
                  }
                } else if (isCollectionUrl(trimmedText)) {
                  const slug = parseCollectionSlug(trimmedText);

                  if (slug) {
                    stores.collections
                      .fetch(slug)
                      .then((collection) => {
                        if (view.isDestroyed) {
                          return;
                        }
                        if (collection) {
                          if (state.schema.nodes.mention && !containsHash) {
                            view.dispatch(
                              view.state.tr.replaceWith(
                                state.selection.from,
                                state.selection.to,
                                state.schema.nodes.mention.create({
                                  type: MentionType.Collection,
                                  modelId: collection.id,
                                  label: collection.displayName,
                                  id: uuidv4(),
                                })
                              )
                            );
                          } else {
                            const { hash } = new URL(trimmedText);
                            const hasEmoji =
                              determineIconType(collection.icon) ===
                              IconType.Emoji;

                            const title = `${hasEmoji ? collection.icon + " " : ""}${
                              collection.displayName
                            }`;

                            this.insertLink(`${collection.path}${hash}`, title);
                          }
                        }
                      })
                      .catch(() => {
                        if (view.isDestroyed) {
                          return;
                        }
                        this.insertLink(trimmedText);
                      });
                  }
                } else {
                  this.insertLink(href);
                }

                return true;
              }

              if (pasteCodeLanguage && pasteCodeLanguage !== "markdown") {
                if (text.includes("\n") && supportsCodeBlock) {
                  event.preventDefault();
                  view.dispatch(
                    state.tr
                      .replaceSelectionWith(
                        state.schema.nodes.code_block.create({
                          language: Object.keys(codeLanguages).includes(
                            vscodeMeta.mode
                          )
                            ? vscodeMeta.mode
                            : "none",
                        })
                      )
                      .insertText(text)
                  );
                  return true;
                }

                if (supportsCodeMark) {
                  event.preventDefault();
                  const { from, to } = state.selection;
                  const tr = state.tr.insertText(text, from, to);
                  if (text.length > 0) {
                    // The inserted text now spans from the selection start
                    tr.addMark(
                      from,
                      from + text.length,
                      state.schema.marks.code_inline.create()
                    );
                  }
                  view.dispatch(tr);
                  return true;
                }
              }
            }

            // If the text on the clipboard looks like Markdown OR there is no
            // html on the clipboard then try to parse content as Markdown
            if (
              (isMarkdown(text) &&
                !isDropboxPaper(html) &&
                !isContainingImage(html) &&
                !isContainingTable(html)) ||
              pasteCodeLanguage === "markdown" ||
              this.shiftKey ||
              !html
            ) {
              event.preventDefault();

              // get pasted content as slice
              const paste = this.editor.pasteParser.parse(
                normalizePastedMarkdown(text)
              );
              if (!paste) {
                return false;
              }

              const slice = this.replaceSignedUrls(paste.slice(0));
              const tr = view.state.tr;

              // If the pasted content is a single paragraph then we slice
              // the outer paragraph so that the text is inserted directly.
              const singleNode = sliceSingleNode(slice);
              if (singleNode?.type === this.editor.schema.nodes.paragraph) {
                const slice = new Slice(singleNode.content, 0, 0);
                tr.replaceSelection(slice);
              } else if (singleNode) {
                if (isList(singleNode, this.editor.schema)) {
                  this.handleList(singleNode);
                  return true;
                } else {
                  tr.replaceSelectionWith(singleNode, this.shiftKey);
                }
              } else {
                tr.replaceSelection(slice);
              }

              view.dispatch(
                tr
                  .scrollIntoView()
                  .setMeta("paste", true)
                  .setMeta("uiEvent", "paste")
              );
              return true;
            }

            // otherwise use the default HTML parser which will handle all paste
            // "from the web" events
            return false;
          },
        },
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, set, _oldState, newState) => {
            let mapping = tr.mapping;

            // See if the transaction adds or removes any placeholders
            const meta = tr.getMeta(this.key);
            const hasDecorations = set.find().length;

            // We only want a single paste placeholder at a time, so if we're adding a new
            // placeholder we can just return a new DecorationSet and avoid mapping logic.
            if (meta?.add) {
              const { from, to, id } = meta.add;
              const decorations = [
                Decoration.inline(
                  from,
                  to,
                  {
                    class: "paste-placeholder",
                  },
                  {
                    id,
                  }
                ),
              ];
              return DecorationSet.create(tr.doc, decorations);
            }

            if (hasDecorations && (isRemoteTransaction(tr, newState) || meta)) {
              try {
                mapping = recreateTransform(tr.before, tr.doc, {
                  complexSteps: true,
                  wordDiffs: false,
                  simplifyDiff: true,
                }).mapping;
              } catch (err) {
                // oxlint-disable-next-line no-console
                console.warn("Failed to recreate transform: ", err);
              }
            }

            set = set.map(mapping, tr.doc);

            if (meta?.remove) {
              const { id } = meta.remove;
              const decorations = set.find(
                undefined,
                undefined,
                (spec) => spec.id === id
              );
              return set.remove(decorations);
            }

            return set;
          },
        },
      }),
    ];
  }

  private shiftKey = false;

  private showPasteMenu = action((text: string | string[]) => {
    this.state.pastedText = text;
    this.state.open = true;
  });

  private hidePasteMenu = action(() => {
    this.state.open = false;
  });

  /**
   * Moves a list that is a direct child of another list into the preceding
   * list item, so that it is parsed as a nested list and not as a new empty
   * item.
   *
   * @param html the HTML to transform.
   * @returns the HTML with stray nested lists moved into list items.
   */
  private nestStrayLists(html: string): string {
    if (!/<[ou]l[\s>]/i.test(html)) {
      return html;
    }

    // A template keeps fragments such as a bare <tr> that a full document drops.
    const template = document.createElement("template");
    template.innerHTML = html;
    const strayLists = template.content.querySelectorAll(
      ":is(ul, ol) > ul, :is(ul, ol) > ol"
    );
    if (!strayLists.length) {
      return html;
    }

    strayLists.forEach((list) => {
      const previous = list.previousElementSibling;
      if (previous?.tagName === "LI") {
        previous.appendChild(list);
      }
    });
    return template.innerHTML;
  }

  private insertLink(href: string, title?: string) {
    const { view } = this.editor;
    const { state } = view;
    const { from } = state.selection;
    const to = from + (title ?? href).length;

    const transaction = view.state.tr
      .insertText(title ?? href, state.selection.from, state.selection.to)
      .addMark(from, to, state.schema.marks.link.create({ href }))
      .setMeta(this.key, { add: { from, to, id: href } });
    view.dispatch(transaction);
    this.showPasteMenu(href);
  }

  private insertEmbed = () => {
    const { view } = this.editor;
    const { state } = view;
    const result = this.findPlaceholder(state, this.placeholderId());

    if (result) {
      const tr = state.tr.deleteRange(result[0], result[1]);
      view.dispatch(
        tr.setSelection(TextSelection.near(tr.doc.resolve(result[0])))
      );
    }

    this.editor.commands.embed({
      href: this.state.pastedText as string,
    });
  };

  private insertMention = () => {
    const { view } = this.editor;
    const { state } = view;
    const result = this.findPlaceholder(state, this.placeholderId());

    // Remove just the placeholder here.
    // Mention node will be created by SuggestionsMenu.
    if (result) {
      const tr = state.tr.deleteRange(result[0], result[1]);
      view.dispatch(
        tr.setSelection(TextSelection.near(tr.doc.resolve(result[0])))
      );
    }
  };

  // Not a list of embeds technically, but inserts many embeds at once.
  private insertEmbedList = () => {
    const { view } = this.editor;
    const { state } = view;
    const result = this.findPlaceholder(state, this.placeholderId());

    // Remove just the placeholder here.
    // Embed list will be created by SuggestionsMenu.
    if (result) {
      const tr = state.tr.setMeta(this.key, {
        remove: { id: this.placeholderId() },
      });

      view.dispatch(
        tr.setSelection(TextSelection.near(tr.doc.resolve(result[0])))
      );
    }
  };

  /**
   * Replaces signed attachment urls in the slice with stable attachment urls,
   * as signed urls expire and must not be stored in the document.
   *
   * @param slice The pasted slice.
   * @returns The slice with signed urls replaced.
   */
  private replaceSignedUrls(slice: Slice): Slice {
    const replaceUrl = (value: unknown) =>
      typeof value === "string" ? signedUrlToAttachmentUrl(value) : undefined;

    const mapFragment = (fragment: Fragment): Fragment => {
      const nodes: Node[] = [];

      fragment.forEach((node) => {
        const marks = node.marks.map((mark) => {
          const href = replaceUrl(mark.attrs.href);
          return href ? mark.type.create({ ...mark.attrs, href }) : mark;
        });

        if (node.isText) {
          nodes.push(node.mark(marks));
          return;
        }

        const attrs = { ...node.attrs };
        for (const name of ["src", "href"]) {
          const url = replaceUrl(attrs[name]);
          if (url) {
            attrs[name] = url;
          }
        }
        nodes.push(node.type.create(attrs, mapFragment(node.content), marks));
      });

      return Fragment.from(nodes);
    };

    return new Slice(
      mapFragment(slice.content),
      slice.openStart,
      slice.openEnd
    );
  }

  private handleList(listNode: Node) {
    const { view, schema } = this.editor;
    const { state } = view;
    const tr = state.tr;

    const links: string[] = [];
    let allLinks = true;
    listNode.descendants((node) => {
      if (!allLinks) {
        return false;
      }

      if (isList(node, schema) || node.type.name === "list_item") {
        return true;
      }

      if (node.type.name === "paragraph" && isUrl(node.textContent)) {
        links.push(node.textContent);
        return false;
      }

      allLinks = false;
      return false;
    });

    const showPasteMenu = allLinks && links.length;

    // it's possible that the links can be converted to mentions
    if (showPasteMenu) {
      tr.replaceSelectionWith(listNode);

      // The list is not always inserted at the cursor, it can be placed after
      // the current paragraph or replace it.
      const range = tr.changedRange();
      if (range) {
        tr.setMeta(this.key, { add: { ...range, id: links[0] } });
      }
    } else {
      // Paste as simple list
      tr.replaceSelectionWith(listNode, this.shiftKey);
    }

    view.dispatch(tr);

    if (showPasteMenu) {
      this.showPasteMenu(links);
    }
  }

  private placeholderId = () =>
    typeof this.state.pastedText === "string"
      ? this.state.pastedText
      : this.state.pastedText[0];

  private removePlaceholder = () => {
    const { view } = this.editor;
    const { state } = view;

    const placeholderId = this.placeholderId();
    const result = this.findPlaceholder(state, placeholderId);

    if (result) {
      view.dispatch(
        state.tr.setMeta(this.key, {
          remove: { id: placeholderId },
        })
      );
    }
  };

  private findPlaceholder = (
    state: EditorState,
    id: string
  ): [number, number] | null => {
    const decos = this.key.getState(state) as DecorationSet;
    const found = decos?.find(undefined, undefined, (spec) => spec.id === id);
    return found?.length ? [found[0].from, found[0].to] : null;
  };

  private handleSelect = (item: MenuItem) => {
    switch (item.name) {
      case "noop": {
        this.hidePasteMenu();
        this.removePlaceholder();
        break;
      }
      case "embed": {
        this.hidePasteMenu();
        this.insertEmbed();
        break;
      }
      case "mention": {
        this.hidePasteMenu();
        this.insertMention();
        break;
      }
      case "mention_list": {
        // The links are converted by the command of the same name.
        this.hidePasteMenu();
        break;
      }
      case "embed_list": {
        this.hidePasteMenu();
        this.insertEmbedList();
        break;
      }
      default:
        break;
    }
  };

  commands({ schema }: { schema: Schema }) {
    return {
      /**
       * Converts the links in the last pasted list to mentions, in place.
       *
       * @param attrs The mention type of each url, and the id of the actor.
       */
      mention_list:
        (attrs: Record<string, Primitive>): Command =>
        (state, dispatch) => {
          const id = this.placeholderId();
          const range = this.findPlaceholder(state, id);
          if (!range) {
            return false;
          }

          const tr = state.tr.setMeta(this.key, { remove: { id } });
          state.doc.nodesBetween(range[0], range[1], (node, pos) => {
            const link = node.textContent;
            const type = attrs[link];

            // The size only matches when there is nothing else in the paragraph.
            if (
              node.type !== schema.nodes.paragraph ||
              !type ||
              node.content.size !== link.length
            ) {
              return;
            }

            const from = tr.mapping.map(pos + 1);
            tr.replaceWith(
              from,
              from + link.length,
              schema.nodes.mention.create({
                id: uuidv4(),
                type,
                label: link,
                href: link,
                modelId: uuidv4(),
                actorId: attrs.actorId,
              })
            );
          });
          dispatch?.(tr);
          return true;
        },
    };
  }

  keys() {
    return {
      Backspace: () => {
        this.hidePasteMenu();
        return false;
      },
      "Mod-z": () => {
        this.hidePasteMenu();
        return false;
      },
    };
  }

  widget = ({ rtl }: WidgetProps) => (
    <PasteMenu
      rtl={rtl}
      embeds={this.editor.props.embeds}
      pastedText={this.state.pastedText}
      isActive={this.state.open}
      search={this.state.query}
      onClose={this.hidePasteMenu}
      onSelect={this.handleSelect}
    />
  );
}

/**
 * Checks if the HTML string is likely coming from Dropbox Paper.
 *
 * @param html The HTML string to check.
 * @returns True if the HTML string is likely coming from Dropbox Paper.
 */
function isDropboxPaper(html: string): boolean {
  return html?.includes("usually-unique-id");
}

/**
 * Checks if the HTML string contains an image.
 *
 * @param html The HTML string to check.
 * @returns True if the HTML string contains an image.
 */
function isContainingImage(html: string): boolean {
  return html?.includes("<img");
}

/**
 * Checks if the HTML string contains a table. The plain text alternative on the
 * clipboard cannot describe a table, so the HTML must be parsed instead.
 *
 * @param html The HTML string to check.
 * @returns True if the HTML string contains a table.
 */
function isContainingTable(html: string): boolean {
  return html?.includes("<table");
}

/**
 * Checks if the only content of a slice is a url, either as plain text or as a
 * link to that same url. Formatted text and code are not a bare url.
 *
 * @param slice The slice to check.
 * @returns True if the slice only contains a bare url.
 */
function isBareUrl(slice: Slice): boolean {
  let block =
    slice.content.childCount === 1 ? slice.content.firstChild : undefined;

  // Blocks around copied text are open in the slice. A closed block was copied
  // as a whole, so it must be kept unless it is a paragraph.
  for (let depth = 1; depth < slice.openStart; depth++) {
    block = block?.childCount === 1 ? block.firstChild : undefined;
  }
  if (
    !block?.isTextblock ||
    block.type.spec.code ||
    (slice.openStart === 0 && block.type.name !== "paragraph")
  ) {
    return false;
  }

  const url = block.textContent.trim();
  return (
    !/\s/.test(url) &&
    isUrl(url) &&
    block.children.every(
      (node) =>
        node.isText &&
        (!node.text?.trim() ||
          node.marks.every(
            (mark) => mark.type.name === "link" && mark.attrs.href === url
          ))
    )
  );
}

function sliceSingleNode(slice: Slice) {
  return slice.openStart === 0 &&
    slice.openEnd === 0 &&
    slice.content.childCount === 1
    ? slice.content.firstChild
    : null;
}

/**
 * Parses the text contents of an HTML string and returns the src of the first
 * iframe if it exists.
 *
 * @param text The HTML string to parse.
 * @returns The src of the first iframe if it exists, or undefined.
 */
function parseSingleIframeSrc(html: string) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    if (
      doc.body.children.length === 1 &&
      doc.body.firstElementChild?.tagName === "IFRAME"
    ) {
      const iframe = doc.body.firstElementChild;
      const src = iframe.getAttribute("src");
      if (src) {
        return src;
      }
    }
  } catch (_err) {
    // Ignore the million ways parsing could fail.
  }
  return undefined;
}
