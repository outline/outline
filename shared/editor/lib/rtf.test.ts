import { bytesToHex } from "@noble/hashes/utils.js";
import { extractImagesFromRtf } from "./rtf";

async function fileBytes(file: File | undefined): Promise<Uint8Array> {
  assert.isDefined(file);
  return new Uint8Array(await file.arrayBuffer());
}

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

describe("extractImagesFromRtf", () => {
  it("extracts a single JPEG image", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\jpegblip\\picw1\\pich1 ${bytesToHex(jpegBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]?.type).toBe("image/jpeg");
    expect(files[0]?.name).toBe("pasted-image.jpg");
    expect(await fileBytes(files[0])).toEqual(jpegBytes);
  });

  it("extracts mixed PNG and JPEG images in document order", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}} {\\pict\\jpegblip\\picw1\\pich1 ${bytesToHex(jpegBytes)}} \\par}`;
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
    const rtf = `{\\rtf1\\ansi {\\pict\\emfblip\\picw1\\pich1 0102} {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(2);
    expect(files[0]).toBeUndefined();
    expect(files[1]?.type).toBe("image/png");
    expect(await fileBytes(files[1])).toEqual(pngBytes);
  });

  it("does not treat a digit after \\pngblip as a parameter", async () => {
    const hex = bytesToHex(pngBytes);
    const rtf = `{\\rtf1\\ansi {\\pict\\pngblip${hex}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });

  it("drops the \\nonshppict fallback of a shape picture", async () => {
    const rtf = `{\\rtf1\\ansi {\\shp {\\shppict {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}}}{\\nonshppict {\\pict\\jpegblip\\picw1\\pich1 ${bytesToHex(jpegBytes)}}}} {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(2);
    expect(files[0]?.type).toBe("image/png");
    expect(await fileBytes(files[0])).toEqual(pngBytes);
    expect(files[1]?.type).toBe("image/png");
  });

  it("keeps the \\nonshppict fallback when the \\shppict does not decode", async () => {
    const rtf = `{\\rtf1\\ansi {\\shp {\\shppict {\\pict\\emfblip\\picw1\\pich1 0102}}{\\nonshppict {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}}}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(files[0]?.type).toBe("image/png");
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });

  it("drops the fallback of a starred shape picture", async () => {
    const rtf = `{\\rtf1\\ansi {\\shp {\\*\\shppict {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}}}{\\nonshppict {\\pict\\jpegblip\\picw1\\pich1 ${bytesToHex(jpegBytes)}}}} {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(2);
    expect(files[0]?.type).toBe("image/png");
    expect(await fileBytes(files[0])).toEqual(pngBytes);
    expect(files[1]?.type).toBe("image/png");
  });

  it("ignores escaped braces in picture metadata", async () => {
    const rtf = `{\\rtf1\\ansi {\\pict\\pngblip\\picw1\\pich1 {\\*\\picprop \\{literal\\}} ${bytesToHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });

  it("extracts a picture after an escaped brace in earlier text", async () => {
    const rtf = `{\\rtf1\\ansi \\{not a group\\} {\\pict\\pngblip\\picw1\\pich1 ${bytesToHex(pngBytes)}} \\par}`;
    const files = extractImagesFromRtf(rtf);

    expect(files).toHaveLength(1);
    expect(await fileBytes(files[0])).toEqual(pngBytes);
  });

  it("decodes mixed-case hex split across lines", async () => {
    const [file] = extractImagesFromRtf("{\\pict\\pngblip 8A\r\nb C\t01}");
    expect(await fileBytes(file)).toEqual(new Uint8Array([0x8a, 0xbc, 1]));
  });

  it("keeps one position per invalid or unsupported picture", () => {
    const rtf =
      "{\\pict\\pngblip 012}{\\pict\\jpegblip gg}{\\pict\\dibitmap0 0102}";
    expect(extractImagesFromRtf(rtf)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("matches only adjacent shape pairs and preserves standalone fallbacks", () => {
    const shape = "{\\*\\shppict{\\pict\\pngblip 00}}";
    const fallback = "{\\nonshppict{\\pict\\jpegblip 01}}";
    const invalid = "{\\shppict{\\pict\\pngblip 0}}";
    const rtf = `${fallback}${shape}\n ${fallback}${invalid}${fallback}${shape}text${fallback}`;
    expect(extractImagesFromRtf(rtf).map((file) => file?.type)).toEqual([
      "image/jpeg",
      "image/png",
      "image/jpeg",
      "image/png",
      "image/jpeg",
    ]);
  });

  it("ignores escaped picture groups and incomplete pictures", () => {
    expect(
      extractImagesFromRtf("\\{\\pict\\pngblip 01\\}{\\pict\\pngblip 02")
    ).toEqual([]);
  });
});
