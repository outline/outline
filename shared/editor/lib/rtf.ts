/**
 * Finds the opening brace of the RTF group containing the given position, by
 * scanning backwards. Escaped braces (`\{` and `\}`) are literal characters,
 * not group boundaries.
 *
 * @param rtf The RTF string to search in.
 * @param innerIndex A position inside the group.
 * @returns The index of the opening brace, or -1 when there is none.
 */
export function findOpeningBrace(rtf: string, innerIndex: number): number {
  for (let i = innerIndex - 1; i >= 0; i--) {
    if (rtf[i] === "{" || rtf[i] === "}") {
      // A brace preceded by an odd number of backslashes is escaped.
      let backslashes = 0;
      let j = i - 1;
      while (j >= 0 && rtf[j] === "\\") {
        backslashes++;
        j--;
      }
      if (backslashes % 2 === 1) {
        continue;
      }
      if (rtf[i] === "{") {
        return i;
      }
      break;
    }
  }
  return -1;
}

/**
 * Finds the closing brace matching the opening brace at the given position.
 * Escaped characters are skipped.
 *
 * @param rtf The RTF string to search in.
 * @param openIndex The index of the opening brace.
 * @returns The index of the matching closing brace, or -1 when there is none.
 */
export function findClosingBrace(rtf: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < rtf.length; i++) {
    if (rtf[i] === "\\") {
      // Skip the escaped character.
      i++;
      continue;
    }
    if (rtf[i] === "{") {
      depth++;
    } else if (rtf[i] === "}") {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Decodes a single `\pict` group into a File. Returns undefined when the
 * picture uses an unsupported format, or its data is invalid.
 *
 * @param group The `\pict` group string, including its braces.
 * @returns The decoded image file, or undefined when it cannot be decoded.
 */
export function decodePictGroup(group: string): File | undefined {
  // Only `\dibitmap` takes a numeric parameter: `\dibitmap0` would
  // otherwise leave its `0` to be read as image data. `\pngblip` and
  // `\jpegblip` take none, so a digit after them is image data.
  const blipMatch = group.match(
    /\\(?:pngblip|jpegblip)(?![a-zA-Z])|\\dibitmap(?![a-zA-Z])-?\d* ?/
  );
  if (!blipMatch || blipMatch.index === undefined) {
    return undefined;
  }

  const isDib = blipMatch[0].startsWith("\\dibitmap");
  const isPng = blipMatch[0].startsWith("\\pngblip");

  // The hex data follows the header control words. Skip control words
  // (backslash + letters + optional -digits + optional space), escaped
  // literals, nested groups, and whitespace, then collect hex digits
  // until the group closes.
  const hexChars: string[] = [];
  let i = blipMatch.index + blipMatch[0].length;
  while (i < group.length) {
    const ch = group[i];
    if (ch === "\\") {
      const next = group[i + 1];
      if (next && !/[a-zA-Z]/.test(next)) {
        // Escaped literal character, skip both.
        i += 2;
        continue;
      }
      // Control word: backslash + letters + optional -digits + optional space.
      let j = i + 1;
      while (j < group.length && /[a-zA-Z]/.test(group[j])) {
        j++;
      }
      if (j < group.length && group[j] === "-") {
        j++;
      }
      while (j < group.length && /[0-9]/.test(group[j])) {
        j++;
      }
      if (j < group.length && group[j] === " ") {
        j++;
      }
      i = j;
    } else if (ch === "{") {
      // Nested group, skip to its matching closing brace.
      const close = findClosingBrace(group, i);
      i = close === -1 ? group.length : close + 1;
    } else if (/[0-9a-fA-F]/.test(ch)) {
      // Collect the whole run of hex digits at once.
      let j = i + 1;
      while (j < group.length && /[0-9a-fA-F]/.test(group[j])) {
        j++;
      }
      hexChars.push(group.slice(i, j));
      i = j;
    } else if (/\s/.test(ch)) {
      i++;
    } else if (ch === "}") {
      break;
    } else {
      i++;
    }
  }

  const hex = hexChars.join("");
  if (hex.length < 2 || hex.length % 2 !== 0) {
    return undefined;
  }

  const bytes = new Uint8Array(hex.length / 2);
  for (let k = 0; k < bytes.length; k++) {
    bytes[k] = parseInt(hex.slice(k * 2, k * 2 + 2), 16);
  }

  if (isDib) {
    const bmp = dibToBmp(bytes);
    return bmp
      ? new File([bmp], "pasted-image.bmp", { type: "image/bmp" })
      : undefined;
  }
  return new File([bytes], isPng ? "pasted-image.png" : "pasted-image.jpg", {
    type: isPng ? "image/png" : "image/jpeg",
  });
}

/**
 * Deduplicates shape picture representations. A shape picture is written
 * twice: once as `\shppict` and once as a `\nonshppict` fallback for
 * readers that do not support shapes. Both hold the same visible image, so
 * only one is kept: the `\shppict` one when it decodes, otherwise the
 * `\nonshppict` fallback.
 *
 * @param rtf The RTF string to deduplicate.
 * @returns The RTF string with one representation per shape picture.
 */
export function deduplicateShppict(rtf: string): string {
  // Collect the ranges to remove, then join the kept ranges once.
  const remove: { start: number; end: number }[] = [];
  let searchFrom = 0;

  while (true) {
    const index = rtf.indexOf("\\nonshppict", searchFrom);
    if (index === -1) {
      break;
    }

    const openIndex = findOpeningBrace(rtf, index);
    if (openIndex === -1) {
      searchFrom = index + 11;
      continue;
    }

    const closeIndex = findClosingBrace(rtf, openIndex);
    if (closeIndex === -1) {
      break;
    }

    // Find the preceding `\shppict` sibling group. It can also use the
    // starred ignorable-destination form `{\*\shppict ...}`.
    const shpIndex = Math.max(
      rtf.lastIndexOf("{\\shppict", openIndex),
      rtf.lastIndexOf("{\\*\\shppict", openIndex)
    );
    if (shpIndex === -1) {
      // No sibling: the fallback is the only representation, keep it.
      searchFrom = closeIndex + 1;
      continue;
    }

    const shpClose = findClosingBrace(rtf, shpIndex);
    if (shpClose === -1 || shpClose >= openIndex) {
      searchFrom = closeIndex + 1;
      continue;
    }

    // The sibling must be adjacent, with only whitespace between.
    if (!/^\s*$/.test(rtf.slice(shpClose + 1, openIndex))) {
      searchFrom = closeIndex + 1;
      continue;
    }

    // Decode the `\shppict` picture to decide which representation to keep.
    const shpGroup = rtf.slice(shpIndex, shpClose + 1);
    const pictIndex = shpGroup.indexOf("\\pict");
    let shppictDecodes = false;
    if (pictIndex !== -1) {
      const pictOpen = findOpeningBrace(shpGroup, pictIndex);
      if (pictOpen !== -1) {
        const pictClose = findClosingBrace(shpGroup, pictOpen);
        if (pictClose !== -1) {
          shppictDecodes =
            decodePictGroup(shpGroup.slice(pictOpen, pictClose + 1)) !==
            undefined;
        }
      }
    }

    if (shppictDecodes) {
      // Keep the `\shppict` one, remove the `\nonshppict` fallback.
      remove.push({ start: openIndex, end: closeIndex + 1 });
    } else {
      // The `\shppict` one does not decode, keep the fallback instead.
      remove.push({ start: shpIndex, end: shpClose + 1 });
    }
    searchFrom = closeIndex + 1;
  }

  if (remove.length === 0) {
    return rtf;
  }

  remove.sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  let pos = 0;
  for (const range of remove) {
    if (range.start < pos) {
      continue;
    }
    parts.push(rtf.slice(pos, range.start));
    pos = range.end;
  }
  parts.push(rtf.slice(pos));
  return parts.join("");
}

/**
 * Extracts embedded images from RTF data, in document order. Each `\pict`
 * group becomes one entry: a File when the picture decodes, or undefined
 * when its format is unsupported or its data is invalid, so later images
 * keep their positions.
 *
 * @param rtf The RTF string to extract images from.
 * @returns One entry per `\pict` group, in document order.
 */
export function extractImagesFromRtf(rtf: string): (File | undefined)[] {
  rtf = deduplicateShppict(rtf);

  const files: (File | undefined)[] = [];
  let searchFrom = 0;

  while (true) {
    const pictIndex = rtf.indexOf("\\pict", searchFrom);
    if (pictIndex === -1) {
      break;
    }

    // Find the opening brace of the pict group by scanning backwards.
    const openIndex = findOpeningBrace(rtf, pictIndex);
    if (openIndex === -1) {
      searchFrom = pictIndex + 5;
      continue;
    }

    // Find the matching closing brace.
    const closeIndex = findClosingBrace(rtf, openIndex);
    if (closeIndex === -1) {
      searchFrom = pictIndex + 5;
      continue;
    }

    files.push(decodePictGroup(rtf.slice(openIndex, closeIndex + 1)));
    searchFrom = closeIndex + 1;
  }

  return files;
}

/**
 * Converts a Device Independent Bitmap (DIB) to a BMP file by prepending a
 * 14-byte BITMAPFILEHEADER. Returns undefined when the DIB is invalid.
 *
 * @param dib The DIB bytes (starting with a BITMAPINFOHEADER).
 * @returns The BMP bytes, or undefined when the DIB is invalid.
 */
export function dibToBmp(dib: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  if (dib.length < 40) {
    return undefined;
  }

  // Little-endian uint32 at offset 0: the info header size.
  const headerSize =
    (dib[0] | (dib[1] << 8) | (dib[2] << 16) | (dib[3] << 24)) >>> 0;
  if (headerSize < 40 || headerSize > dib.length) {
    return undefined;
  }

  // Little-endian uint16 at offset 14: bits per pixel.
  const bitCount = dib[14] | (dib[15] << 8);

  // Little-endian uint32 at offset 32: the number of colors used. A color
  // table exists when this is nonzero, at any bit depth; when it is zero,
  // low bit depths default to a full palette.
  const clrUsed =
    (dib[32] | (dib[33] << 8) | (dib[34] << 16) | (dib[35] << 24)) >>> 0;
  const paletteEntries =
    clrUsed !== 0 ? clrUsed : bitCount <= 8 ? 1 << bitCount : 0;

  // Little-endian uint32 at offset 16: compression. A 40-byte header with
  // BI_BITFIELDS (3) or BI_ALPHABITFIELDS (6) carries the color masks after
  // the header (3 or 4 DWORDs) before the pixels; larger headers
  // (BITMAPV4HEADER/V5HEADER) contain the masks already.
  const compression =
    (dib[16] | (dib[17] << 8) | (dib[18] << 16) | (dib[19] << 24)) >>> 0;
  const maskBytes =
    headerSize === 40
      ? compression === 3
        ? 12
        : compression === 6
          ? 16
          : 0
      : 0;
  const dataOffset = 14 + headerSize + paletteEntries * 4 + maskBytes;
  if (dataOffset > 14 + dib.length) {
    return undefined;
  }

  const bmp = new Uint8Array(14 + dib.length);
  bmp[0] = 0x42; // "B"
  bmp[1] = 0x4d; // "M"

  // bfSize: total file size.
  const fileSize = bmp.length;
  bmp[2] = fileSize & 0xff;
  bmp[3] = (fileSize >> 8) & 0xff;
  bmp[4] = (fileSize >> 16) & 0xff;
  bmp[5] = (fileSize >> 24) & 0xff;

  // bfOffBits: offset of the pixel data.
  bmp[10] = dataOffset & 0xff;
  bmp[11] = (dataOffset >> 8) & 0xff;
  bmp[12] = (dataOffset >> 16) & 0xff;
  bmp[13] = (dataOffset >> 24) & 0xff;

  bmp.set(dib, 14);
  return bmp;
}
