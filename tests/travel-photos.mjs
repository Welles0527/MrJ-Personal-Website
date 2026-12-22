import assert from 'node:assert/strict';
import { createDecipheriv, createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const data = name => JSON.parse(read('src/data/' + name + '.json'));
const approved = data('travel-public');
const albums = ['travel-2018-albums', 'jamaica-photo-album', 'japan-kanto-2015-album', 'sanya-2016-album'].flatMap(data);
const publicPhotos = album => album.photos.filter(photo => approved[photo.src]);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const folder = path => new URL('../' + path, import.meta.url);

function decrypt(bytes, id) {
  const key = Buffer.from(process.env.TRAVEL_PHOTO_KEY, 'base64');
  const reader = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  reader.setAAD(Buffer.from(id));
  reader.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([reader.update(bytes.subarray(12, -16)), reader.final()]);
}

function views(slug) {
  const file = 'topics/space/travel/' + slug;
  const guest = read('dist/' + file + '/index.html').toString();
  const payload = guest.match(/<script[^>]*id="travel-private"[^>]*>([^<]+)<\/script>/);
  assert.ok(payload, slug);
  const bytes = Buffer.from(payload[1], 'base64');
  const owner = gunzipSync(decrypt(bytes, '/officialwebsite/' + file)).toString();
  assert.doesNotMatch(guest, /data-private-photo/);
  for (const [, src] of guest.matchAll(/(\/images\/photo-wall\/(?!editorial\/)[a-z0-9/-]+\.webp)/g)) {
    assert.ok(approved[src], 'Unexpected cover or card in ' + slug);
  }
  return { guest, owner };
}

test('travel map, wall, covers and gallery previews agree for both audiences', () => {
  const map = views('travel-map');
  const wall = views('photo-wall');
  for (const who of ['guest', 'owner']) {
    const getPhotos = who === 'guest' ? publicPhotos : a => a.photos;
    const entries = JSON.parse(map[who].match(/id="cesium-albums"[^>]*>([^<]+)</)[1]);
    const expected = new Map(albums.filter(a => getPhotos(a).length).map(a => [a.album.slug, getPhotos(a).length]));
    assert.equal(entries.length, expected.size);
    for (const entry of entries) {
      const slug = entry.href.split('/').filter(Boolean).at(-1);
      assert.equal(entry.count, expected.get(slug), slug);
      expected.delete(slug);
    }
    assert.equal(wall[who].match(/class="album-card"/g)?.length ?? 0, entries.length);
  }
  for (const album of albums) {
    const { guest, owner } = views('photo-wall/' + album.album.slug);
    for (const [html, photos] of [[guest, publicPhotos(album)], [owner, album.photos]]) {
      const cards = [...html.matchAll(/<button\b[^>]*class="photo-card"[^>]*>\s*<img\b[^>]*?(?:src|data-private-photo)="(?:\/officialwebsite)?([^"]+)"/g)];
      assert.equal(cards.length, photos.length, album.album.slug);
      for (const [i, card] of cards.entries()) assert.equal(card[1], photos[i].src);
    }
  }
});

test('all direct URLs preserve approved bytes or require authenticated decryption', () => {
  const root = 'public/images/photo-wall';
  const files = new Set();
  for (const dir of readdirSync(folder(root))) {
    if (dir === 'coffee-latte-art' || dir === 'editorial') continue;
    for (const name of readdirSync(folder(root + '/' + dir))) {
      const src = '/images/photo-wall/' + dir + '/' + name;
      const bytes = read('dist' + src);
      files.add(src);
      if (approved[src]) {
        assert.equal(hash(bytes), approved[src]);
      } else {
        assert.notEqual(bytes.toString('ascii', 0, 4), 'RIFF');
        assert.ok(decrypt(bytes, src).equals(read('public' + src)), 'Private file mismatch');
      }
    }
  }
  for (const album of albums) for (const photo of album.photos) assert.ok(files.has(photo.src));
  for (const src of Object.keys(approved)) assert.ok(files.has(src));
  for (const name of readdirSync(folder('dist/data/travel-cities'))) {
    for (const photo of JSON.parse(read('dist/data/travel-cities/' + name)).photos) {
      assert.ok(!files.has(photo.src) || approved[photo.src]);
    }
  }
});
