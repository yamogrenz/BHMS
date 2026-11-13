const sharp = require("sharp");
const { imageWork } = require("./image-work-queue");
sharp.concurrency(2);
sharp.cache({ memory: 32, files: 0, items: 32 });
const maxBytes = 5 * 1024 * 1024;
async function normalizeImage(buffer, limitBytes = maxBytes) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > limitBytes)
    throw Object.assign(
      new Error(
        `Upload a JPG, PNG, or WebP photo up to ${limitBytes / 1024 / 1024} MB.`,
      ),
      { status: 400 },
    );
  return imageWork(async () => {
    try {
      const image = sharp(buffer, {
        limitInputPixels: 40_000_000,
        failOn: "warning",
      });
      const meta = await image.metadata();
      if (
        !["jpeg", "png", "webp"].includes(meta.format) ||
        (meta.pages || 1) > 1
      )
        throw new Error("Unsupported image");
      return await image
        .rotate()
        .resize({
          width: 2000,
          height: 2000,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      throw Object.assign(
        new Error(
          "This photo could not be read. Choose a valid JPG, PNG, or WebP image.",
        ),
        { status: 400 },
      );
    }
  });
}
async function validDataImage(value) {
  if (
    typeof value !== "string" ||
    value.length > Math.ceil(maxBytes / 3) * 4 + 64
  )
    return false;
  const match =
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4) return false;
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.toString("base64") !== match[2]) return false;
  try {
    await normalizeImage(buffer);
    return true;
  } catch {
    return false;
  }
}
module.exports = { normalizeImage, maxBytes, validDataImage };
