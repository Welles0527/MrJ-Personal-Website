import { callCloudFunction, getCloudSession } from './site-auth';

type GateWindow = Window & { letterAccessReady?: boolean };
type Grant = { ok?: boolean; uid?: string; key?: string };
const gate = window as GateWindow;
const cover = document.getElementById('cover')!;
const reader = document.getElementById('reader')!;
const article = document.getElementById('letter-content')!;
const openButton = cover.querySelector<HTMLButtonElement>('button')!;
const notice = document.getElementById('private-notice') as HTMLDialogElement;
const capsule = document.getElementById('sealed-letter')!;
const unpack = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const denied = () => { if (!notice.open) notice.showModal(); };
let revision = 0;
let activeUid: string | undefined;
let timer: number | undefined;
let busy = false;
let closed = false;

function clearLetter() {
  revision++;
  activeUid = undefined;
  if (timer !== undefined) window.clearTimeout(timer);
  article.replaceChildren();
  reader.hidden = true;
  reader.classList.remove('reveal');
  cover.classList.remove('open');
  cover.hidden = false;
}

async function grantOwner() {
  const session = await getCloudSession();
  if (!session?.uid) return;
  const { result } = await callCloudFunction('year-end-letter-access', { uid: session.uid });
  const grant = result as Grant;
  if (!grant?.ok || grant.uid !== session.uid || !grant.key) return;
  const key = await crypto.subtle.importKey('raw', unpack(grant.key), 'AES-GCM', false, ['decrypt']);
  return { uid: session.uid, key };
}

async function checkAccess(open: boolean) {
  if (busy) return;
  busy = true;
  const mine = revision;
  openButton.disabled = true;
  try {
    const grant = await grantOwner();
    if (mine !== revision || closed) return;
    if (!grant) { clearLetter(); denied(); return; }
    if (notice.open) notice.close();
    if (!open) return;
    const bytes = unpack(capsule.textContent!.trim());
    const raw = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode('magicj:2026-letter:v1') },
      grant.key, bytes.slice(12)
    );
    if (mine !== revision || closed) return;
    activeUid = grant.uid;
    article.innerHTML = new TextDecoder().decode(raw);
    cover.classList.add('open');
    timer = window.setTimeout(() => {
      if (mine !== revision || closed) return;
      cover.hidden = true;
      reader.hidden = false;
      reader.classList.add('reveal');
      window.scrollTo(0, 0);
      reader.focus({preventScroll:true});
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1050);
  } catch {
    if (mine === revision && !closed) { clearLetter(); denied(); }
  } finally {
    busy = false;
    openButton.disabled = false;
  }
}
function closeLetter() {
  clearLetter();
  window.scrollTo(0, 0);
  openButton.focus({preventScroll:true});
}
gate.letterAccessReady = true;
openButton.addEventListener('click', () => { void checkAccess(true); });
reader.querySelectorAll('button').forEach(button => button.addEventListener('click', closeLetter));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && cover.classList.contains('open')) closeLetter();
});
window.addEventListener('site-auth-change', event => {
  const next = (event as CustomEvent).detail;
  if (activeUid && (next?.uid !== activeUid || next?.reauthenticated)) {
    clearLetter();
    if (!next?.uid) denied();
  }
});
window.addEventListener('pagehide', () => { closed = true; clearLetter(); });
window.addEventListener('pageshow', event => {
  if (event.persisted) { closed = false; void checkAccess(false); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearLetter();
});
window.addEventListener('storage', () => { if (activeUid) clearLetter(); });
setInterval(async () => {
  if (!activeUid || busy || document.hidden) return;
  const uid = activeUid, current = revision;
  const grant = await grantOwner().catch(() => undefined);
  if (current === revision && grant?.uid !== uid) { clearLetter(); denied(); }
}, 60000);
void checkAccess(false);
