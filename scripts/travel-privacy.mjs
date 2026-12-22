import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import approved from '../src/data/travel-public.json' with { type: 'json' };

const prefix = '/images/photo-wall/';
const travelFile = src => src.startsWith(prefix) && !/^\/images\/photo-wall\/(coffee-latte-art|editorial)\//.test(src);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function keyBytes() {
  const raw = process.env.TRAVEL_PHOTO_KEY;
  const key = Buffer.from(raw || '', 'base64');
  if (key.length !== 32 || key.toString('base64') !== raw) throw new Error('TRAVEL_PHOTO_KEY must be a 32-byte base64 secret');
  return key;
}

// Bind each object to its location. A separate IV key keeps unchanged assets stable across builds.
export function seal(bytes, id) {
  const key = keyBytes();
  const ivKey = hkdfSync('sha256', key, '', 'travel-photo-iv-v1', 32);
  const iv = createHmac('sha256', ivKey).update(id).update('\0').update(bytes).digest().subarray(0, 12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}

export async function sealView(page, render) {
  if (!process.env.TRAVEL_PHOTO_KEY) return '';
  return seal(gzipSync(String(await render())), page).toString('base64');
}

function protect(src, bytes, allow = approved) {
  if (!allow[src]) return seal(bytes, src);
  if (allow[src] !== digest(bytes)) throw new Error('Travel photo changed since review: ' + src);
  return bytes;
}

function publicCity(text, allow = approved) {
  const data = JSON.parse(text);
  const photos = data.photos.filter(({ src }) => !travelFile(src) || allow[src]);
  return photos.length === data.photos.length ? text : JSON.stringify({ ...data, photos }) + '\n';
}

export async function protectTravelAssets(root) {
  const folder = join(root, prefix);
  const files = await readdir(folder, { recursive: true, withFileTypes: true });
  let locked = 0;
  for (const file of files) {
    if (file.isDirectory()) continue;
    const path = join(file.parentPath, file.name);
    const src = prefix + path.slice(folder.length).replaceAll('\\', '/').replace(/^\//, '');
    if (!travelFile(src)) continue;
    if (!file.isFile()) throw new Error('Unexpected travel photo link');
    const bytes = await readFile(path);
    const result = protect(src, bytes);
    if (result !== bytes) {
      await writeFile(path, result);
      locked++;
    }
  }
  // Older Jamaica URLs have no Git originals. Only migrate from an authenticated offline backup.
  const archive = process.env.TRAVEL_PHOTO_ARCHIVE;
  if (archive) {
    const manifest = JSON.parse(await readFile(join(archive, 'manifest.json'), 'utf8'));
    for (const { name, sha256 } of manifest) {
      if (!/^images\/photo-wall\/jamaica\/[a-f0-9-]+\.webp$/.test(name)) throw new Error('Invalid archive path');
      const bytes = await readFile(join(archive, name.split('/').at(-1)));
      const reader = createDecipheriv('aes-256-gcm', keyBytes(), bytes.subarray(0, 12));
      reader.setAAD(Buffer.from('/' + name));
      reader.setAuthTag(bytes.subarray(-16));
      const original = Buffer.concat([reader.update(bytes.subarray(12, -16)), reader.final()]);
      if (digest(original) !== sha256) throw new Error('Unverified archive image');
      await writeFile(join(root, name), bytes, { flag: 'wx' });
      locked++;
    }
  }
  const cities = join(root, 'data/travel-cities');
  for (const name of await readdir(cities)) {
    if (!name.endsWith('.json')) continue;
    const path = join(cities, name);
    const text = await readFile(path, 'utf8');
    const filtered = publicCity(text);
    if (filtered !== text) await writeFile(path, filtered);
  }
  console.info('Protected travel files:', locked);
}

export default function travelPrivacy() {
  return {
    name: 'travel-photo-access',
    hooks: {
      'astro:build:start': () => { keyBytes(); },
      'astro:build:done': ({ dir }) => protectTravelAssets(fileURLToPath(dir)),
      'astro:server:setup': ({ server }) => {
        const root = server.config.publicDir;
        let allow = approved;
        server.watcher.on('all', (_, path) => {
          if (!path.replaceAll('\\', '/').endsWith('/src/data/travel-public.json')) return;
          try { allow = JSON.parse(readFileSync(path, 'utf8')); }
          catch { allow = {}; }
        });
        server.middlewares.use(async (req, res, next) => {
          let path;
          try { path = decodeURIComponent(req.url.split('?')[0]).replaceAll('\\', '/'); }
          catch { res.writeHead(400).end(); return; }
          const city = path.match(/\/data\/travel-cities\/[a-z0-9-]+\.json$/i);
          if (city) {
            try {
              const json = publicCity(await readFile(join(root, city[0]), 'utf8'), allow);
              res.writeHead(200, { 'content-type': 'application/json' }).end(json);
            } catch { res.writeHead(404).end(); }
            return;
          }
          const start = path.toLowerCase().indexOf(prefix);
          if (start < 0) return next();
          const src = path.slice(start);
          if (!travelFile(src)) return next();
          if (!/^\/images\/photo-wall\/[a-z0-9-]+\/[a-z0-9-]+\.webp$/.test(src)) { res.writeHead(404).end(); return; }
          try {
            const data = protect(src, await readFile(join(root, src)), allow);
            res.writeHead(200, { 'content-type': allow[src] ? 'image/webp' : 'application/octet-stream', 'cache-control': 'no-store' });
            res.end(data);
          } catch { res.writeHead(404).end(); }
        });
      },
    },
  };
}
