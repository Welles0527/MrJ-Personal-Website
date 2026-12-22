import approved from './travel-public.json';
import { sitePath } from './site';

type Photo = { id: string; src: string; width: number; height: number; dayKey?: string; event?: string; category?: string; chapter?: string };
type Collection = { album: { count: number; cover: string; coverId: string; dayOrder?: string[]; eventOrder?: string[] }; photos: Photo[] };
const visible = (src: string) => Object.hasOwn(approved, src);

export function photoSource(src: string) {
  return visible(src) ? { src: sitePath(src) } : { 'data-private-photo': src };
}

export function travelAlbum<T extends Collection>(original: T, owner: boolean): T {
  if (owner) return original;
  const photos = original.photos.filter(photo => visible(photo.src));
  const cover = photos.find(photo => photo.src === original.album.cover) ?? photos[0];
  const counts = (by: 'dayKey' | 'event' | 'category') => {
    const result: Record<string, number> = {};
    for (const photo of photos) {
      const key = photo[by];
      if (key) result[key] = (result[key] || 0) + 1;
    }
    return result;
  };
  const countsByDay = counts('dayKey');
  const countsByEvent = counts('event');
  const dayOrder = original.album.dayOrder?.filter(key => countsByDay[key]);
  const eventOrder = original.album.eventOrder?.filter(key => countsByEvent[key]);
  const album = {
    ...original.album, count: photos.length, cover: cover?.src ?? '', coverId: cover?.id ?? '',
    dayOrder, dayCount: dayOrder?.length, countsByDay, eventOrder, countsByEvent,
    countsByCategory: { people: 0, scenery: 0, ...counts('category') },
    chapterCount: new Set(photos.map(p => p.event + '\0' + p.chapter)).size,
  };
  return { ...original, album, photos };
}
