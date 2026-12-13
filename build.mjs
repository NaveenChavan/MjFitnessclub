import { mkdir, readdir, copyFile, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import sharp from 'sharp';

const out = 'dist';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const staticExt = /\.(html|css|js|jpe?g|png|webp|svg|ico|mp4|xml|txt|webmanifest)$/i;
for (const entry of await readdir('.', { withFileTypes: true })) {
  if (entry.isFile() && staticExt.test(entry.name)) {
    await copyFile(entry.name, path.join(out, entry.name));
  }
}
const exists = async (p) => { try { return (await stat(p)).isFile(); } catch { return false; } };
// Only extract the two known campaign assets; never extract arbitrary paths.
// Directly uploaded files take precedence over the archive.
const required = ['anniversary-offer.jpg', 'anniversary-offer.mp4'];
const missing = [];
for (const name of required) if (!(await exists(path.join(out, name)))) missing.push(name);
if (missing.length && await exists('mj-anniversary-media.zip')) {
  const zip = await readFile('mj-anniversary-media.zip');
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50 && i + 22 + zip.readUInt16LE(i + 20) === zip.length) { end = i; break; }
  }
  if (end < 0) throw Error('Invalid campaign ZIP');
  const count = zip.readUInt16LE(end + 10);
  let pos = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(pos) !== 0x02014b50) throw Error('Invalid ZIP directory');
    const method = zip.readUInt16LE(pos + 10);
    const compressed = zip.readUInt32LE(pos + 20);
    const size = zip.readUInt32LE(pos + 24);
    const nameLen = zip.readUInt16LE(pos + 28);
    const extraLen = zip.readUInt16LE(pos + 30);
    const commentLen = zip.readUInt16LE(pos + 32);
    const local = zip.readUInt32LE(pos + 42);
    const name = zip.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    if (!missing.includes(name)) continue;
    if (size > 100 * 1024 * 1024 || zip.readUInt32LE(local) !== 0x04034b50) throw Error('Invalid campaign asset');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const bytes = zip.subarray(start, start + compressed);
    const data = method === 0 ? bytes : method === 8 ? inflateRawSync(bytes, { maxOutputLength: size }) : null;
    if (!data || data.length !== size) throw Error('Invalid campaign asset: ' + name);
    await writeFile(path.join(out, name), data);
  }
}
for (const name of required) if (!(await exists(path.join(out, name)))) console.warn('Campaign media missing:', name);
// Preserve the original gym artwork; fit the whole logo on a square canvas.
for (const [name, size] of [['favicon.png', 96], ['apple-touch-icon.png', 180]]) {
  await sharp('logo.jpeg').rotate().resize(size, size, { fit: 'contain', background: '#0a0a0a' }).png().toFile(path.join(out, name));
}
// The HQ poster may be supplied as a separate upload. Never pretend an upscale is the generated artwork.
const hq = await exists(path.join(out, 'anniversary-offer-hq.webp'));
const dates = await exists(path.join(out, 'anniversary-date-hq.webp'));
let home = await readFile(path.join(out, 'index.html'), 'utf8');
if (hq) home = home.replace('src="anniversary-offer.jpg"','src="anniversary-offer-hq.webp"').replace('width="606" height="855"','width="1122" height="1402"');
if (dates) home = home.replace('<!-- Optional campaign date artwork -->','<img class="anniversary-date-art" src="anniversary-date-hq.webp" alt="Anniversary offer valid from December 15 to January 15" width="1122" height="1402" loading="lazy" decoding="async">');
await writeFile(path.join(out, 'index.html'), home);
console.log('Static site prepared; original-brand square favicons generated. HQ poster:', hq, 'date art:', dates);
