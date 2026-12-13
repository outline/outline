/** A raster image type detected from file contents. */
export interface ImageType {
  /** The mime type of the image. */
  contentType: string;
  /** The file extension for the image, without a leading dot. */
  extension: string;
}

export class ImageHelper {
  /**
   * Detect a supported raster image from its leading bytes. A content type
   * sent by a remote host is not trusted, and SVG is never detected because it
   * can contain scripts.
   *
   * @param body the image data.
   * @returns the image type, or undefined if it is not a PNG, JPEG, GIF or WebP.
   */
  public static detectType(body: Buffer): ImageType | undefined {
    const startsWith = (bytes: number[]) =>
      bytes.every((byte, index) => body[index] === byte);

    if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      return { contentType: "image/png", extension: "png" };
    }
    if (startsWith([0xff, 0xd8, 0xff])) {
      return { contentType: "image/jpeg", extension: "jpg" };
    }
    if (/^GIF8[79]a$/.test(body.subarray(0, 6).toString("ascii"))) {
      return { contentType: "image/gif", extension: "gif" };
    }
    if (
      body.subarray(0, 4).toString("ascii") === "RIFF" &&
      body.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
      return { contentType: "image/webp", extension: "webp" };
    }
    return undefined;
  }

  /**
   * Read the pixel size of a PNG, JPEG or GIF image from its header.
   *
   * @param body the image data.
   * @returns the width and height in pixels, or undefined if they cannot be read.
   */
  public static dimensions(
    body: Buffer
  ): { width: number; height: number } | undefined {
    const type = ImageHelper.detectType(body)?.extension;

    if (type === "png" && body.length >= 24) {
      return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
    }
    if (type === "gif" && body.length >= 10) {
      return { width: body.readUInt16LE(6), height: body.readUInt16LE(8) };
    }
    if (type !== "jpg") {
      return undefined;
    }

    // Walk the JPEG segments to the start-of-frame marker, which holds the size.
    let offset = 2;
    while (offset + 9 < body.length) {
      if (body[offset] !== 0xff) {
        return undefined;
      }
      const marker = body[offset + 1];
      const isStartOfFrame =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc;
      if (isStartOfFrame) {
        return {
          height: body.readUInt16BE(offset + 5),
          width: body.readUInt16BE(offset + 7),
        };
      }
      offset += 2 + body.readUInt16BE(offset + 2);
    }
    return undefined;
  }
}
