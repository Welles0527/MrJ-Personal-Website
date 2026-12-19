import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect } from '../cloudfunctions/codex-reset/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, 'public/super-calendar/codex-reset.json');
const snapshot = await collect();
const { events, sourceUpdatedAt } = snapshot;
let previous;
try { previous = JSON.parse(await readFile(target, 'utf8')); } catch {}
if (previous && (Date.parse(sourceUpdatedAt) < Date.parse(previous.sourceUpdatedAt) || previous.events.some(e => !events.some(next => next.id === e.id)))) throw new Error('Source regressed; preserving last snapshot for review');
await mkdir(dirname(target), { recursive: true });
await writeFile(target + '.tmp', JSON.stringify(snapshot), 'utf8');
await rename(target + '.tmp', target);
console.log(`Synced ${events.length} reset records, ${snapshot.timeline.length} trend points; source ${sourceUpdatedAt}`);
