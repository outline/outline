import type { Node } from "prosemirror-model";
import { Fragment, Slice } from "prosemirror-model";
import { NodeSelection, Plugin } from "prosemirror-state";
import { v4 as uuidv4 } from "uuid";
import {
  getDataTransferFiles,
  getDataTransferImage,
  dataUrlToFile,
  getFileNameFromUrl,
} from "../../utils/files";
import { isInternalUrl } from "../../utils/urls";
import type { Options } from "../commands/insertFiles";
import insertFiles from "../commands/insertFiles";
import FileHelper from "../lib/FileHelper";
import { extractImagesFromRtf } from "../lib/rtf";
import uploadPlaceholder, { findPlaceholder } from "../lib/uploadPlaceholder";

/** Handles file uploads for pasted and dropped content. */
export class UploadPlugin extends Plugin {
  constructor(options: Options) {
    // Match local image references in the pasted HTML to clipboard files in order.
    let pendingFiles: (File | undefined)[] = [];

    super({
      props: {
        handleDOMEvents: {
          paste(view, event: ClipboardEvent): boolean {
            if (!view.editable || !options.uploadFile) {
              return false;
            }

            if (!event.clipboardData) {
              return false;
            }

            pendingFiles = [];
            const html = event.clipboardData.getData("text/html");
            const fileUrlCount = countFileUrlImages(html);
            const files = getDataTransferFiles(event);

            if (fileUrlCount > 0) {
              // Word may provide a preview of the entire selection as a clipboard file.
              const rtfFiles = extractImagesFromRtf(
                event.clipboardData.getData("text/rtf")
              );
              pendingFiles =
                rtfFiles.length < fileUrlCount && files.length >= fileUrlCount
                  ? files
                  : rtfFiles;
              return false;
            }

            if (files.length === 0) {
              return false;
            }

            // Let the editor paste HTML when the image is a preview.
            if (html.length && !getDataTransferImage(event)) {
              return false;
            }

            const { selection } = view.state;

            // With an image selected, pasting a single image replaces it in
            // place rather than inserting a second image alongside.
            if (
              selection instanceof NodeSelection &&
              selection.node.type.name === "image" &&
              files.length === 1 &&
              FileHelper.isImage(files[0].type) &&
              !options.isAttachment
            ) {
              const { attrs } = selection.node;

              void insertFiles(view, event, selection.from, files, {
                ...options,
                replaceExisting: true,
                attrs: {
                  width: attrs.width,
                  height: attrs.height,
                  alt: attrs.alt,
                  layoutClass: attrs.layoutClass,
                },
              });
              return true;
            }

            if (!selection.empty) {
              view.dispatch(view.state.tr.deleteSelection());
            }

            void insertFiles(
              view,
              event,
              view.state.selection.from,
              files,
              options
            );
            return true;
          },
          drop(view, event: DragEvent): boolean {
            if (!view.editable || !options.uploadFile) {
              return false;
            }

            // grab the position in the document for the cursor
            const result = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            if (!result) {
              return false;
            }

            const files = getDataTransferFiles(event);
            if (files.length) {
              void insertFiles(view, event, result.pos, files, options);
              return true;
            }

            const imageSrc = getDataTransferImage(event);
            if (imageSrc && !isInternalUrl(imageSrc)) {
              event.stopPropagation();
              event.preventDefault();

              void fetch(imageSrc)
                .then((response) => response.blob())
                .then((blob) => {
                  const fileName =
                    getFileNameFromUrl(imageSrc) || "pasted-image";

                  void insertFiles(
                    view,
                    event,
                    result.pos,
                    [
                      new File([blob], fileName, {
                        type: blob.type,
                      }),
                    ],
                    options
                  );
                })
                .catch(() => {
                  // The remote image is unreachable or blocks cross-origin requests.
                });
            }

            return false;
          },
        },
        transformPasted: (slice, view) => {
          const uploads: {
            source: File | string;
            searchSrc: string;
            id: string;
          }[] = [];

          let fileIndex = 0;
          const mapFragment = (fragment: Fragment): Fragment => {
            const nodes: Node[] = [];
            fragment.forEach((node) => {
              const src: string | undefined = node.attrs.src;
              if (node.type.name !== "image" || !src || isInternalUrl(src)) {
                nodes.push(
                  node.content.size
                    ? node.copy(mapFragment(node.content))
                    : node
                );
                return;
              }

              // Preserve alt text when the clipboard has no usable local image.
              const isFileUrl = /^file:/i.test(src);
              const source = isFileUrl ? pendingFiles[fileIndex++] : src;
              if (!source) {
                if (node.attrs.alt) {
                  nodes.push(node.type.schema.text(node.attrs.alt));
                }
                return;
              }

              const id = uuidv4();
              const searchSrc = isFileUrl
                ? src
                : `/api/attachments.redirect?id=${id}`;
              uploads.push({ source, searchSrc, id });
              nodes.push(
                isFileUrl
                  ? node
                  : node.type.create({ ...node.attrs, src: searchSrc })
              );
            });
            return Fragment.from(nodes);
          };

          const newContent = mapFragment(slice.content);
          pendingFiles = [];

          const pasted = new Slice(newContent, slice.openStart, slice.openEnd);
          if (!uploads.length) {
            return pasted;
          }

          // Wait for the editor to insert the images before replacing them with placeholders.
          setTimeout(() => {
            void Promise.all(
              uploads.map(async (upload) => {
                if (view.isDestroyed) {
                  return;
                }

                const { state } = view;
                let pos = -1;
                let nodeSize = 0;
                let attrs = {};
                let dimensions: { width?: number; height?: number } | undefined;
                const { source } = upload;
                let file = typeof source === "string" ? undefined : source;

                state.doc.nodesBetween(
                  0,
                  state.doc.nodeSize - 2,
                  (node, nodePos) => {
                    if (
                      node.type.name === "image" &&
                      node.attrs.src === upload.searchSrc
                    ) {
                      pos = nodePos;
                      nodeSize = node.nodeSize;
                      attrs = node.attrs;
                      if (node.attrs.width || node.attrs.height) {
                        dimensions = {
                          width: node.attrs.width,
                          height: node.attrs.height,
                        };
                      }
                      return false;
                    }
                    return true;
                  }
                );

                if (pos !== -1) {
                  if (
                    typeof source === "string" &&
                    source.startsWith("data:")
                  ) {
                    file = dataUrlToFile(source, "pasted-image");
                  }

                  // Word can scale the image down in the HTML.
                  if (file) {
                    dimensions =
                      (await FileHelper.getImageDimensions(file)) ?? dimensions;
                  }

                  if (view.isDestroyed) {
                    return;
                  }

                  // The position may have changed while we were awaiting dimensions
                  let currentPos = -1;
                  view.state.doc.nodesBetween(
                    0,
                    view.state.doc.nodeSize - 2,
                    (node, nodePos) => {
                      if (
                        node.type.name === "image" &&
                        node.attrs.src === upload.searchSrc
                      ) {
                        currentPos = nodePos;
                        return false;
                      }
                      return true;
                    }
                  );

                  if (currentPos !== -1) {
                    view.dispatch(
                      view.state.tr
                        .setMeta(uploadPlaceholder, {
                          add: {
                            id: upload.id,
                            file,
                            src: file ? undefined : source,
                            pos: currentPos,
                            type: "image",
                            attrs: { ...attrs, ...dimensions },
                          },
                        })
                        .delete(currentPos, currentPos + nodeSize)
                    );
                  }
                }

                const url = await options.uploadFile?.(source, {
                  id: upload.id,
                });

                if (view.isDestroyed) {
                  return;
                }

                if (url) {
                  // The uploaded image is only measured if the placeholder had
                  // no dimensions, so that the size does not change.
                  dimensions ??= await FileHelper.getImageDimensions(
                    await FileHelper.getFileForUrl(url)
                  );

                  // Without a local file the image displays from storage, so
                  // it is loaded before it replaces the placeholder.
                  if (!file) {
                    await FileHelper.loadImage(url);
                  }

                  const result = findPlaceholder(view.state, upload.id);
                  if (result && !view.isDestroyed) {
                    const [from, to] = result;
                    const node = view.state.schema.nodes.image.create({
                      ...attrs,
                      ...dimensions,
                      src: url,
                    });
                    view.dispatch(
                      view.state.tr
                        .replaceWith(from, to || from, node)
                        .setMeta(uploadPlaceholder, {
                          remove: { id: upload.id, node },
                        })
                    );
                  }
                }
              })
            );
          }, 0);

          return pasted;
        },
      },
    });
  }
}

function countFileUrlImages(html: string): number {
  return html.match(/<img\b[^>]*\ssrc\s*=\s*["']?file:/gi)?.length ?? 0;
}
