import {
  decodePictGroup,
  deduplicateShppict,
  dibToBmp,
  extractImagesFromRtf,
} from "./rtf";

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fileBytes(file: File | undefined): Promise<Uint8Array> {
  return new Uint8Array(await file!.arrayBuffer());
}

// Minimal valid PNG (signature + IHDR + IEND) and JPEG (SOI + EOI).
const pngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02,
  0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
  0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
const jpegBytes = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff,
  0xd9,
]);

// 1x1 24-bit DIB (BITMAPINFOHEADER + 4 pixel bytes with padding) and the
// BMP it converts to (14-byte BITMAPFILEHEADER prepended).
const dibBytes = new Uint8Array(44);
dibBytes[0] = 40;
dibBytes[4] = 1;
dibBytes[8] = 1;
dibBytes[12] = 1;
dibBytes[14] = 24;
dibBytes[20] = 4;
dibBytes[40] = 0x11;
dibBytes[41] = 0x22;
dibBytes[42] = 0x33;
dibBytes[43] = 0x00;

const expectedBmp = new Uint8Array(58);
expectedBmp[0] = 0x42;
expectedBmp[1] = 0x4d;
expectedBmp[2] = 58;
expectedBmp[10] = 54;
expectedBmp.set(dibBytes, 14);

describe("extractImagesFromRtf", () => {
  it("extracts a single JPEG image", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\jpegblip\\picw1\\pich1 ${toHex(jpegBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]?.type).toBe("image/jpeg");
    expect(files[0]?.name).toBe("pasted-image.jpg");
    expect(await fileBytes(files[0])).toEqual(jpegBytes);
  });

  it("extracts mixed PNG and JPEG images in document order", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}} {\\pict\\jpegblip\\picw1\\pich1 ${toHex(jpegBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(2);
    expect(files[0]?.type).toBe("image/png");
    expect(await fileBytes(files[0])).toEqual(pngBytes);
    expect(files[1]?.type).toBe("image/jpeg");
    expect(await fileBytes(files[1])).toEqual(jpegBytes);
  });

  it("returns an empty list when there is no image", () => {
    expect(extractImagesFromRtf("{\\rtf1\\ansi hello \\par}")).toEqual([]);
  });

  it("keeps a placeholder for an unsupported picture", () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\emfblip\\picw1\\pich1 0102} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]).toBeUndefined();
  });

  it("keeps a placeholder for a picture without a blip", () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\picw1\\pich1 0102} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]).toBeUndefined();
  });

  it("keeps positions aligned when an unsupported picture comes first", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\emfblip\\picw1\\pich1 0102} {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(2);
    expect(files[0]).toBeUndefined();
    expect(files[1]?.type).toBe("image/png");
    expect(await fileBytes(files[1])).toEqual(pngBytes);
  });

  it("converts a DIB to a valid BMP file", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\dibitmap\\picw1\\pich1 ${toHex(dibBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]?.type).toBe("image/bmp");
    expect(files[0]?.name).toBe("pasted-image.bmp");
    expect(await fileBytes(files[0])).toEqual(expectedBmp);
  });

  it("keeps a placeholder for a DIB that is too short", () => {
    const short = new Uint8Array(10);
    const rtf = `{\\rtf1\\ansi {\\pict\\dibitmap\\picw1\\pich1 ${toHex(short)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]).toBeUndefined();
  });

  it("consumes the numeric parameter of \\dibitmap", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\dibitmap0\\picw1\\pich1 ${toHex(dibBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(await fileBytes(files[0])).toEqual(expectedBmp);
  });

  it("does not treat a digit after \\pngblip as a parameter", async () => {
    // No \\picw between the blip and the hex data, and the hex data starts
    // with a digit: the digit is image data, not a control word parameter.
    const hex = toHex(pngBytes);
    const rtf = `{\\rtf1\\ansi {\\pict\\pngblip${hex}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });

  it("drops the \\nonshppict fallback of a shape picture", async () => {
    const rtf = `{\\rtf1\\ansi {\\shp {\\shppict {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}}}{\\nonshppict {\\pict\\jpegblip\\picw1\\pich1 ${toHex(jpegBytes)}}}} {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(2);
    expect(files[0]?.type).toBe("image/png");
    expect(await fileBytes(files[0])).toEqual(pngBytes);
    expect(files[1]?.type).toBe("image/png");
  });

  it("keeps the \\nonshppict fallback when the \\shppict does not decode", async () => {
    // A vector shape: the preferred representation is EMF, the fallback is
    // PNG. The EMF cannot be used, so the PNG must survive.
    const rtf = `{\\rtf1\\ansi {\\shp {\\shppict {\\pict\\emfblip\\picw1\\pich1 0102}}{\\nonshppict {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}}}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]?.type).toBe("image/png");
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });

  it("drops the fallback of a starred shape picture", async () => {
    // The shape picture can use the ignorable-destination form
    // `{\\*\\shppict ...}`; it is the same picture as the fallback.
    const rtf = `{\\rtf1\\ansi {\\shp {\\*\\shppict {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}}}{\\nonshppict {\\pict\\jpegblip\\picw1\\pich1 ${toHex(jpegBytes)}}}} {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(2);
    expect(files[0]?.type).toBe("image/png");
    expect(await fileBytes(files[0])).toEqual(pngBytes);
    expect(files[1]?.type).toBe("image/png");
  });

  it("accounts for bitfield masks in a 16-bit DIB", async () => {
    const dib16 = new Uint8Array(40 + 12 + 2);
    dib16[0] = 40;
    dib16[4] = 1;
    dib16[8] = 1;
    dib16[12] = 1;
    dib16[14] = 16;
    dib16[16] = 3;
    dib16[20] = 2;
    dib16[40] = 0x00;
    dib16[41] = 0x7c;
    dib16[44] = 0xe0;
    dib16[45] = 0x03;
    dib16[48] = 0x1f;
    dib16[52] = 0xab;
    dib16[53] = 0xcd;

    const rtf = `{\\rtf1\\ansi {\\pict\\dibitmap\\picw1\\pich1 ${toHex(dib16)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    const bytes = await fileBytes(files[0]);
    // bfOffBits (bytes 10-13) must be 66: 14 header + 40 info + 12 masks.
    const offBits =
      (bytes[10] | (bytes[11] << 8) | (bytes[12] << 16) | (bytes[13] << 24)) >>>
      0;
    expect(offBits).toBe(66);
    expect(bytes[66]).toBe(0xab);
    expect(bytes[67]).toBe(0xcd);
  });

  it("ignores escaped braces in picture metadata", async () => {
    // An escaped brace in a nested group must not end the picture group.
    const rtf = `{\\rtf1\\ansi {\\pict\\pngblip\\picw1\\pich1 {\\*\\picprop \\{literal\\}} ${toHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });

  it("extracts a picture after an escaped brace in earlier text", async () => {
    const rtf = `{\\rtf1\\ansi \\{not a group\\} {\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });
});

describe("decodePictGroup", () => {
  it("decodes a PNG group", async () => {
    const file = decodePictGroup(
      `{\\pict\\pngblip\\picw1\\pich1 ${toHex(pngBytes)}}`
    );

    expect(file?.type).toBe("image/png");
    expect(await fileBytes(file)).toEqual(pngBytes);
  });

  it("returns undefined for an unsupported blip", () => {
    expect(
      decodePictGroup("{\\pict\\emfblip\\picw1\\pich1 0102}")
    ).toBeUndefined();
  });
});

describe("deduplicateShppict", () => {
  it("removes a \\nonshppict group when the \\shppict decodes", () => {
    const rtf = `{\\rtf1\\ansi {\\shp {\\shppict {\\pict\\pngblip 0102}}{\\nonshppict {\\pict\\jpegblip 0304}}} \\par}`;
    expect(deduplicateShppict(rtf)).toBe(
      `{\\rtf1\\ansi {\\shp {\\shppict {\\pict\\pngblip 0102}}} \\par}`
    );
  });

  it("removes the \\shppict group when it does not decode", () => {
    const rtf = `{\\rtf1\\ansi {\\shp {\\shppict {\\pict\\emfblip 0102}}{\\nonshppict {\\pict\\pngblip 0304}}} \\par}`;
    expect(deduplicateShppict(rtf)).toBe(
      `{\\rtf1\\ansi {\\shp {\\nonshppict {\\pict\\pngblip 0304}}} \\par}`
    );
  });

  it("leaves RTF without a fallback untouched", () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\pngblip 0102} \\par}`;
    expect(deduplicateShppict(rtf)).toBe(rtf);
  });
});

describe("dibToBmp", () => {
  it("prepends a BITMAPFILEHEADER to a DIB", () => {
    expect(dibToBmp(dibBytes)).toEqual(expectedBmp);
  });

  it("returns undefined for a DIB shorter than the header", () => {
    expect(dibToBmp(new Uint8Array(10))).toBeUndefined();
  });

  it("honors a color table at 16 bits per pixel", () => {
    // 16-bit DIB with clrUsed = 2: the pixel data starts after the
    // 2-entry color table, not right after the header.
    const dib16 = new Uint8Array(40 + 8 + 2);
    dib16[0] = 40;
    dib16[4] = 1;
    dib16[8] = 1;
    dib16[12] = 1;
    dib16[14] = 16;
    dib16[20] = 2;
    dib16[32] = 2;
    dib16[40] = 0x11;
    dib16[41] = 0x22;
    dib16[42] = 0x33;
    dib16[43] = 0x44;
    dib16[44] = 0x55;
    dib16[45] = 0x66;
    dib16[46] = 0x77;
    dib16[47] = 0x88;
    dib16[48] = 0xab;
    dib16[49] = 0xcd;

    const bmp = dibToBmp(dib16);
    expect(bmp).not.toBeUndefined();
    const offBits =
      (bmp![10] | (bmp![11] << 8) | (bmp![12] << 16) | (bmp![13] << 24)) >>> 0;
    // 14 header + 40 info + 2 palette entries * 4 bytes.
    expect(offBits).toBe(62);
    expect(bmp![62]).toBe(0xab);
    expect(bmp![63]).toBe(0xcd);
  });
});
