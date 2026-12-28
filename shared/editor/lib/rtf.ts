import { hexToBytes } from "@noble/hashes/utils.js";

/**
 * Extracts PNG and JPEG images from RTF in document order.
 *
 * @param rtf the clipboard RTF.
 * @returns one entry per image, with undefined for unsupported or invalid pictures.
 */
export function extractImagesFromRtf(rtf: string): (File | undefined)[] {
  const files: (File | undefined)[] = [];
  const groups =
    /\\[\\{}]|\{\s*(?:\\\*)?\\(shppict|nonshppict|pict)(?![a-zA-Z])/g;
  let shapeEnd = -1;
  let match;

  while ((match = groups.exec(rtf))) {
    const kind = match[1];
    if (!kind) {
      continue;
    }

    const start = groups.lastIndex;
    const end = findGroupEnd(rtf, start);
    if (end === -1) {
      break;
    }

    groups.lastIndex = end;

    // Word can supply a second representation immediately after a shape.
    if (
      kind === "nonshppict" &&
      shapeEnd !== -1 &&
      !/\S/.test(rtf.slice(shapeEnd, match.index))
    ) {
      if (files[files.length - 1]) {
        continue;
      }
      files.pop();
    }

    shapeEnd = kind === "shppict" ? end : -1;
    files.push(decodePicture(rtf.slice(start, end)));
  }

  return files;
}

function findGroupEnd(rtf: string, start: number): number {
  const braces = /[\\{}]/g;
  braces.lastIndex = start;
  let depth = 1;
  let match;

  while ((match = braces.exec(rtf))) {
    if (match[0] === "\\") {
      braces.lastIndex++;
    } else if (match[0] === "{") {
      depth++;
    } else if (--depth === 0) {
      return braces.lastIndex;
    }
  }
  return -1;
}

function decodePicture(group: string): File | undefined {
  const format = /\\(pngblip|jpegblip)(?![a-zA-Z])/.exec(group);
  if (!format) {
    return undefined;
  }

  // Ignore control words and nested metadata such as the picture ID.
  const tokens = /\\(?:[a-zA-Z]+-?\d*|.)|[{}]/g;
  const parts: string[] = [];
  let start = format.index + format[0].length;
  tokens.lastIndex = start;
  let match;

  while ((match = tokens.exec(group))) {
    parts.push(group.slice(start, match.index));
    if (match[0] === "}") {
      break;
    }
    if (match[0] === "{") {
      const end = findGroupEnd(group, tokens.lastIndex);
      if (end === -1) {
        return undefined;
      }
      tokens.lastIndex = end;
    }
    start = tokens.lastIndex;
  }

  const hex = parts.join("").replace(/\s+/g, "");
  if (!hex.length || hex.length % 2 !== 0) {
    return undefined;
  }

  try {
    const bytes = hexToBytes(hex);
    return format[1] === "pngblip"
      ? new File([bytes], "pasted-image.png", { type: "image/png" })
      : new File([bytes], "pasted-image.jpg", { type: "image/jpeg" });
  } catch {
    return undefined;
  }
}
