import sharp from "sharp";

/** A JPEG of the given size, as a phone camera would send. */
export function testJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#c84" } })
    .jpeg()
    .toBuffer();
}
