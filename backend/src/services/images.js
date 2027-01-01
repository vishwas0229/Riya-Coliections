import { mkdir, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { paths } from '../paths.js';
import { check } from '../http.js';

export const photos = multer({
  limits: { fileSize: 5 * 1024 * 1024, files: 10, fields: 16, fieldSize: 256 * 1024 },
  storage: multer.memoryStorage(),
});

// Keep originals out of the public directory. Remove any new files on a rejected batch.
export async function withImages(files, folder, use) {
  const dir = join(paths.uploads, folder);
  const urls = [];
  const written = [];
  try {
    if (files.length) await mkdir(dir, {recursive: true});
    for (const file of files) {
      const image = sharp(file.buffer, { limitInputPixels: 25000000 });
      const meta = await image.metadata().catch(() => null);
      check(meta && ['jpeg', 'png', 'webp', 'gif'].includes(meta.format), 'Use a valid JPG, PNG or WebP photo.', 422);
      const logo = file.fieldname === 'logo';
      const size = logo ? 512 : file.fieldname === 'hero_image' ? 2400 : 1800;
      image.rotate().resize(size, size, { fit: 'inside', withoutEnlargement: true });
      const output = logo ? image.webp({quality:92}) : image.flatten({background:'#fff'}).jpeg({quality:90});
      const bytes = await output.toBuffer().catch(() => null);
      check(bytes, 'One of the images could not be read.', 422);
      const filename = randomUUID() + (logo ? '.webp' : '.jpg');
      written.push(join(dir, filename));
      await writeFile(written.at(-1), bytes);
      urls.push('/uploads/' + folder + '/' + filename);
    }
    return await use(urls);
  } catch (error) {
    await Promise.allSettled(written.map(file => rm(file, {force:true})));
    throw error;
  }
}
