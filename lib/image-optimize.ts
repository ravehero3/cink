import sharp from 'sharp';

const MAX_DIMENSION = 1800;

/**
 * Resize overly large uploaded images (max 1800px on longest side) and apply
 * web-friendly compression while preserving EXIF orientation and format.
 * Animated GIFs are returned untouched. Never returns a buffer larger than original.
 */
export async function optimizeUploadedImage(
  input: Buffer,
  mimeType: string
): Promise<Buffer> {
  if (!mimeType.startsWith('image/') || mimeType === 'image/gif') {
    return input;
  }

  try {
    const pipeline = sharp(input, { failOn: 'none' }).rotate();
    const meta = await pipeline.metadata();

    const needsResize =
      (meta.width && meta.width > MAX_DIMENSION) ||
      (meta.height && meta.height > MAX_DIMENSION);

    const resized = needsResize
      ? pipeline.resize(MAX_DIMENSION, MAX_DIMENSION, {
          fit: 'inside',
          withoutEnlargement: true,
        })
      : pipeline;

    let output: Buffer;
    if (mimeType === 'image/jpeg' || mimeType === 'image/jpg' || meta.format === 'jpeg') {
      output = await resized
        .jpeg({ quality: 84, progressive: true, mozjpeg: true })
        .toBuffer();
    } else if (mimeType === 'image/webp' || meta.format === 'webp') {
      output = await resized.webp({ quality: 84 }).toBuffer();
    } else if (mimeType === 'image/png' || meta.format === 'png') {
      output = await resized
        .png({ compressionLevel: 9, adaptiveFiltering: true, palette: true, quality: 85 })
        .toBuffer();
    } else if (mimeType === 'image/avif' || meta.format === 'heif') {
      output = await resized.avif({ quality: 75 }).toBuffer();
    } else {
      return input;
    }

    // Only keep optimized output if it's actually smaller (or was resized down)
    if (output.length < input.length || needsResize) {
      return output.length < input.length ? output : input;
    }
    return input;
  } catch (err) {
    console.warn('Image optimization skipped due to error:', err);
    return input;
  }
}
