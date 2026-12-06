import { ImageHelper } from "./ImageHelper";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

describe("ImageHelper", () => {
  describe("detectType", () => {
    it("should detect raster images from their leading bytes", () => {
      expect(ImageHelper.detectType(png)?.contentType).toBe("image/png");
      expect(
        ImageHelper.detectType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
          ?.contentType
      ).toBe("image/jpeg");
      expect(
        ImageHelper.detectType(Buffer.from("GIF89a..."))?.contentType
      ).toBe("image/gif");
      expect(
        ImageHelper.detectType(
          Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ")
        )?.contentType
      ).toBe("image/webp");
    });

    it("should not detect SVG or HTML", () => {
      expect(
        ImageHelper.detectType(
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
        )
      ).toBeUndefined();
      expect(
        ImageHelper.detectType(
          Buffer.from("<html><script>alert(1)</script></html>")
        )
      ).toBeUndefined();
    });

    it("should not detect an empty or truncated buffer", () => {
      expect(ImageHelper.detectType(Buffer.alloc(0))).toBeUndefined();
      expect(ImageHelper.detectType(png.subarray(0, 4))).toBeUndefined();
    });
  });

  describe("dimensions", () => {
    it("should read the size of a PNG", () => {
      expect(ImageHelper.dimensions(png)).toEqual({ width: 1, height: 1 });
    });

    it("should read the size of a GIF", () => {
      const gif = Buffer.concat([
        Buffer.from("GIF89a"),
        Buffer.from([0x40, 0x01, 0xf0, 0x00]),
      ]);
      expect(ImageHelper.dimensions(gif)).toEqual({ width: 320, height: 240 });
    });

    it("should read the size of a JPEG after other segments", () => {
      const jpeg = Buffer.concat([
        // Start of image, then an APP0 segment of 16 bytes.
        Buffer.from("ffd8ffe00010", "hex"),
        Buffer.alloc(14),
        // Start of frame: length, precision, height 480, width 640.
        Buffer.from("ffc000110801e0028003", "hex"),
      ]);
      expect(ImageHelper.dimensions(jpeg)).toEqual({ width: 640, height: 480 });
    });

    it("should return undefined for WebP and truncated data", () => {
      expect(
        ImageHelper.dimensions(Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBP"))
      ).toBeUndefined();
      expect(
        ImageHelper.dimensions(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))
      ).toBeUndefined();
    });
  });
});
