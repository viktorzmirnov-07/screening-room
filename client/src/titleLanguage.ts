import type { MediaItem } from './browseData';

type TitleRef = Partial<MediaItem>;
const isRussian = (s: string | undefined): s is string => !!s && /[а-яё]/i.test(s) && !/[іїєґў]/i.test(s);
const russianAlias = (item: TitleRef) =>
  [
    item.russian_title,
    item.metadata?.russian_title,
    item.title,
    item.original,
    item.original_title,
    item.metadata?.original_title,
    item.metadata?.title,
  ]
    .find(isRussian)
    ?.trim() || '';

export function russianTitle(item: TitleRef, entries: readonly MediaItem[] = []): string {
  const name = item.metadata?.title || item.original || item.title;
  const own = russianAlias(item);
  if (own) return own === name ? '' : own;
  const id = item.library_id || item.id;
  const provider = item.provider || item.metadata?.provider;
  const key = String(item.key || item.metadata?.key || '');
  const tmdb = String(item.tmdb_id || item.metadata?.tmdb_id || (provider === 'tmdb' && key) || '');
  const entry = id
    ? entries.find((e) => e.id === id)
    : entries.find(
        (e) =>
          e.kind === item.kind &&
          ((provider && key && e.metadata?.provider === provider && String(e.metadata.key) === key) ||
            (tmdb &&
              String(e.metadata?.tmdb_id || (e.metadata?.provider === 'tmdb' && e.metadata.key) || '') ===
                tmdb))
      );
  if (!entry) return '';
  const alias = russianAlias(entry);
  return alias === name ? '' : alias;
}
