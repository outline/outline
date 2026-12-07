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

export class UploadPlugin extends Plugin {
  constructor(options: Options) {
    // Clipboard files stashed for the current paste, used to resolve
    // file:// image references (e.g. pasted from Microsoft Word) that the
    // server cannot fetch. Set by the paste handler, consumed by
    // transformPasted. Positions align with the images in the pasted HTML;
    // an entry is undefined when its picture could not be extracted.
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

            // Reset any files stashed from a previous paste.
            pendingFiles = [];

            // When copying from Microsoft Office product the clipboard contains
            // an image version of the content, check if there is also text and
            // use that instead in this scenario.
            const html = event.clipboardData.getData("text/html");

            // Microsoft Word references pasted images as local
            // temp files (file:// URLs) in the HTML. The server cannot fetch
            // those, so resolve the images from the clipboard files, or from
            // the RTF data when the clipboard carries no files, stash them
            // for transformPasted to upload instead, and let the default
            // HTML paste proceed so the text is pasted too.
            if (html.length && hasFileUrlImage(html)) {
              const fileUrlCount = countFileUrlImages(html);
              // Prefer the RTF pictures: they are the original images.
              // A clipboard file can be a rendered preview of the whole
              // selection, which count alone cannot distinguish from an
              // original, so files only stand in when the RTF does not
              // cover every image reference.
              const rtfFiles = extractImagesFromRtf(
                event.clipboardData.getData("text/rtf")
              );
              const files = getDataTransferFiles(event);
              pendingFiles =
                rtfFiles.length >= fileUrlCount
                  ? rtfFiles
                  : files.length > 0 && files.length >= fileUrlCount
                    ? files
                    : rtfFiles;
              return false;
            }

            // check if we actually pasted any files
            const files = getDataTransferFiles(event);
            if (files.length === 0) {
              return false;
            }

            // Fallback to default paste behavior if the clipboard contains HTML
            // Even if there is an image, it's likely to be a screenshot from eg
            // Microsoft Suite / Apple Numbers – and not the original content.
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
            originalSrc: string;
            searchSrc: string;
            id: string;
          }[] = [];

          const mapNode = (node: Node): Node => {
            if (
              node.type.name === "image" &&
              node.attrs.src &&
              !isInternalUrl(node.attrs.src)
            ) {
              const id = uuidv4();
              // file:// URLs (e.g. pasted from Microsoft Word) reference
              // local temp files. Rewriting the src to the redirect URL
              // would make the browser request an attachment that does
              // not exist yet, returning 404. Keep the file:// src so
              // the node stays findable without a network request.
              const isFileUrl = /^file:/i.test(node.attrs.src);
              const redirectUrl = `/api/attachments.redirect?id=${id}`;
              uploads.push({
                originalSrc: node.attrs.src,
                searchSrc: isFileUrl ? node.attrs.src : redirectUrl,
                id,
              });
              return isFileUrl
                ? node
                : node.type.create({
                    ...node.attrs,
                    src: redirectUrl,
                  });
            }

            if (node.content.size > 0) {
              const nodes: Node[] = [];
              node.content.forEach((child) => {
                nodes.push(mapNode(child));
              });
              return node.copy(Fragment.from(nodes));
            }

            return node;
          };

          const nodes: Node[] = [];
          slice.content.forEach((node) => {
            nodes.push(mapNode(node));
          });
          const newContent = Fragment.from(nodes);

          // Capture this paste's clipboard files now. The uploads run
          // deferred, and another paste would reset the shared queue
          // before they read it.
          const files = pendingFiles;
          pendingFiles = [];

          // We need to wait for the pasted content to be inserted before we can
          // find the nodes and replace them with placeholders.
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
                let file: File | undefined;

                // file:// URLs (e.g. pasted from Microsoft Word) reference
                // local temp files that the server cannot fetch.
                const isFileUrl = /^file:/i.test(upload.originalSrc);
                const isBase64 = upload.originalSrc.startsWith("data:");

                // Consume the matching clipboard file for every file://
                // image, even when its node is not found, so later images
                // keep their positions.
                file = isBase64
                  ? dataUrlToFile(upload.originalSrc, "pasted-image")
                  : isFileUrl
                    ? files.shift()
                    : undefined;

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
                  // The file's natural size is the display size. Word's
                  // HTML dimensions are its layout size at 96dpi, which
                  // is smaller than the image for high-resolution
                  // pictures, so they are only a fallback when the file
                  // cannot be measured.
                  dimensions =
                    (file
                      ? await FileHelper.getImageDimensions(file)
                      : undefined) ?? dimensions;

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
                            src: file ? undefined : upload.originalSrc,
                            pos: currentPos,
                            type: "image",
                            attrs: { ...attrs, ...dimensions },
                          },
                        })
                        .delete(currentPos, currentPos + nodeSize)
                    );
                  }
                }

                // file:// URLs can't be fetched by the server, upload the
                // matching clipboard file directly instead.
                const source = isFileUrl && file ? file : upload.originalSrc;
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

          return new Slice(newContent, slice.openStart, slice.openEnd);
        },
      },
    });
  }
}

/**
 * Checks if the HTML string contains an image with a file:// URL.
 * Microsoft Word references pasted images as local temp files, which the
 * server cannot fetch.
 *
 * @param html The HTML string to check.
 * @returns True if the HTML string contains a file:// image.
 */
function hasFileUrlImage(html: string): boolean {
  return /<img[^>]+src\s*=\s*["']?file:/i.test(html);
}
/**
 * Counts the images in pasted HTML that reference local temp files with a
 * file:// URL.
 *
 * @param html The HTML string to count images in.
 * @returns The number of images with a file:// URL.
 */
function countFileUrlImages(html: string): number {
  return html.match(/<img[^>]+src\s*=\s*["']?file:/gi)?.length ?? 0;
}
