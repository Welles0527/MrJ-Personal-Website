import { callCloudFunction, getCloudSession } from './site-auth';

type Grant = { ok?: boolean; uid?: string; key?: string };
const unpack = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const photos = new Map<string, Promise<string>>();
const urls = new Set<string>();
let key: CryptoKey | undefined;
let observer: IntersectionObserver | undefined;
let revision = 0;

async function open(bytes: Uint8Array<ArrayBuffer>, id: string, secret: CryptoKey) {
  return crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(id),
  }, secret, bytes.slice(12));
}

async function loadPhoto(src: string, secret: CryptoKey) {
  const response = await fetch(import.meta.env.BASE_URL.replace(/\/$/, '') + src, { cache: 'no-store' });
  if (!response.ok) throw new Error('Travel photo unavailable');
  const bytes = await open(new Uint8Array(await response.arrayBuffer()), src, secret);
  if (key !== secret) throw new Error('Travel session changed');
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
  urls.add(url);
  return url;
}

export function showPhoto(image: HTMLImageElement, source: HTMLImageElement) {
  const src = source.dataset.privatePhoto;
  if (!src) {
    delete image.dataset.privatePhoto;
    image.src = source.src;
    return;
  }
  image.removeAttribute('src');
  image.dataset.privatePhoto = src;
  if (!key) return;
  const request = photos.get(src) ?? loadPhoto(src, key);
  photos.set(src, request);
  request.then(url => {
    if (image.dataset.privatePhoto === src && urls.has(url)) image.src = url;
  }).catch(() => photos.delete(src));
}

function clearPrivate() {
  revision++;
  if (!key) return;
  key = undefined;
  observer?.disconnect();
  document.querySelector<HTMLDialogElement>('dialog[open]')?.close();
  document.querySelector('[data-travel-view]')?.replaceChildren();
  document.querySelector('#travel-cover-preview')?.remove();
  document.querySelector('#lightbox')?.replaceChildren();
  urls.forEach(url => URL.revokeObjectURL(url));
  urls.clear();
  photos.clear();
}

async function authorize(session: Awaited<ReturnType<typeof getCloudSession>>) {
  if (!session) return;
  const { result } = await callCloudFunction('travel-photo-access', { uid: session.uid });
  const grant = result as Grant;
  if (grant?.ok && grant.uid === session.uid && grant.key) return grant;
}

async function decryptView(encrypted: HTMLScriptElement, secret: CryptoKey) {
  const raw = await open(unpack(encrypted.textContent!), encrypted.dataset.page!, secret);
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

export async function readAlbumPreview(template: HTMLTemplateElement) {
  const encrypted = template.content.querySelector<HTMLScriptElement>('#travel-private');
  const secret = key;
  if (!secret || !encrypted) return;
  const html = await decryptView(encrypted, secret);
  if (secret === key) template.innerHTML = html;
}

export function watchPhotos(view: HTMLElement, active = true) {
  view.querySelectorAll('img[data-private-photo]').forEach(image => {
    if (active) observer?.observe(image);
    else observer?.unobserve(image);
  });
}

export async function openTravelView() {
  const encrypted = document.querySelector<HTMLScriptElement>('#travel-private');
  const view = document.querySelector<HTMLElement>('[data-travel-view]');
  if (!encrypted?.textContent || !view) return;
  let ready = false;
  let uid: string | undefined;
  window.addEventListener('site-auth-change', event => {
    const next = (event as CustomEvent).detail;
    if (!ready && !uid && next?.uid && !next.reauthenticated) return;
    if ((ready || uid) && !next?.reauthenticated && next?.uid === uid) return;
    const reload = !!key || !!next?.uid;
    clearPrivate();
    if (reload) location.reload();
  });
  window.addEventListener('pagehide', clearPrivate);
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  const current = revision;
  try {
    const session = await getCloudSession();
    uid = session?.uid;
    if (!uid || current !== revision) return;
    const grant = await authorize(session);
    if (!grant?.key || revision !== current) return;
    const secret = await crypto.subtle.importKey('raw', unpack(grant.key), 'AES-GCM', false, ['decrypt']);
    const html = await decryptView(encrypted, secret);
    if (revision !== current) return;
    key = secret;
    // The login toolbar is mounted inside the public atlas. Keep its event handlers.
    const accountBar = view.querySelector('#mj-account[data-embedded="travel"]');
    view.innerHTML = html;
    if (accountBar) view.querySelector('.atlas')?.prepend(accountBar);
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer?.unobserve(entry.target);
        const image = entry.target as HTMLImageElement;
        showPhoto(image, image);
      }
    }, { rootMargin: '500px' });
    watchPhotos(view);
    const recheck = async () => {
      if (!key || document.hidden) return;
      const fresh = await getCloudSession().then(authorize).catch(() => undefined);
      if (!fresh || fresh.uid !== uid) {
        clearPrivate();
        location.reload();
      }
    };
    document.addEventListener('visibilitychange', recheck);
    window.setInterval(recheck, 5 * 60 * 1000);
  } catch {
    // The static view is always the public one.
    if (key) { clearPrivate(); location.reload(); }
  } finally {
    ready = true;
  }
}
