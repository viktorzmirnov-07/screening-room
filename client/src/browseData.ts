import { useRef, useState } from 'react';

export type Kind = 'movie' | 'tv' | 'other';
export interface PersonRef {
  name: string;
  role?: string;
  key?: string;
  provider?: string;
  photo?: string;
  photo_original?: string;
}
export interface FranchiseRef {
  name: string;
  group: string;
  key: string;
  has_guide?: boolean;
}
export interface ReleaseDate {
  date?: string;
  event?: string;
  label?: string;
  source?: string;
  market?: string;
  platform?: string;
  episodes?: Episode[];
  sources?: Source[];
}
export interface Source {
  url: string;
  title?: string;
  publisher?: string;
}
export interface Episode {
  season: number;
  number: number | null;
  name?: string;
  date?: string;
  watched?: boolean;
}
export interface SeasonProgress {
  season: number;
  total: number;
  seen: number;
  remaining: number;
  upcoming: number;
  undated: number;
}
export interface WatchProgress {
  state: 'ended' | 'continuing' | 'unknown';
  known: boolean;
  partial: boolean;
  remaining: number;
  undated: number;
  seasons_left: number;
  seasons: SeasonProgress[];
  next_to_watch?: Episode;
  upcoming?: Episode;
  provider?: string;
  status_source?: string;
}
export interface Metadata {
  russian_title?: string;
  provider?: string;
  key?: string;
  tmdb_id?: string;
  source?: string;
  tmdb_source?: string;
  title?: string;
  original_title?: string;
  poster?: string;
  poster_original?: string;
  backdrop?: string;
  year?: number;
  tagline?: string;
  summary?: string;
  director?: string;
  directors?: PersonRef[];
  directors_scope?: string;
  creators?: PersonRef[];
  cast?: PersonRef[];
  rezka_cast?: string[];
  rezka_directors?: string[];
  rezka_release?: string;
  release_date?: string;
  genres?: string[];
  rezka_country?: string;
  countries?: string[];
  runtime?: number;
  network?: string;
  detail_status?: string;
  status?: string;
  rezka_status?: string;
  rezka_fields?: string[];
  seasons?: number[];
  trailer?: { site: string; key: string } | null;
}
export interface MediaItem extends Metadata {
  title: string;
  kind: Kind;
  id?: number;
  library_id?: number;
  original?: string;
  metadata?: Metadata;
  rating?: number | null;
  status?: string;
  card_status?: string;
  series_status?: string;
  season?: number;
  episode?: number;
  watched_on?: string;
  status_date?: string;
  audio?: string;
  franchise?: string;
  rezka_url?: string;
  rezka_link?: string;
  rezka_source?: string;
  notes?: string;
  taste_excluded?: boolean;
  imdb?: { score?: number; votes?: number; source?: string };
  watch_status?: string;
  my_rating?: number | null;
  role?: string;
  appearance?: boolean;
  popularity?: number | null;
  release_update?: ReleaseDate;
  watch_progress?: WatchProgress;
  rezka?: { status?: string };
  franchise_refs?: FranchiseRef[];
  franchise_ref?: FranchiseRef;
  director_collection?: FranchiseRef;
  release_updates?: {
    upcoming?: ReleaseDate[];
    research?: {
      title: string;
      status?: string;
      summary?: string;
      releases?: ReleaseDate[];
      sources?: Source[];
    };
  };
  note?: string;
}
export interface Franchise {
  name: string;
  parts: MediaItem[];
  summary?: string;
  partial?: boolean;
  source?: string;
  source_label?: string;
  related_groups?: FranchiseRef[];
  guide?: {
    intro: string;
    mode: string;
    source?: [string, string];
    sections: { label: string; items: MediaItem[] }[];
  };
}
export interface Person {
  name: string;
  summary?: string;
  department?: string;
  photo?: string;
  photo_original?: string;
  birth?: string;
  death?: string;
  birthplace?: string;
  source?: string;
  acting: MediaItem[];
  directing: MediaItem[];
}
export const formats = { movie: 'Movie', tv: 'TV series', other: 'Other' };
export const statuses: Record<string, string> = {
  watching: 'Watching',
  watched: 'Finished',
  watchlist: 'Watch Later',
  paused: 'Paused',
  dropped: 'Dropped',
  logged: 'Progress logged',
};
export const cardStatuses: Record<string, string> = {
  finished: 'Finished',
  'caught-up': 'Caught up',
  watching: 'Watching',
  paused: 'Paused',
  dropped: 'Dropped',
  unconfirmed: 'Unconfirmed',
  watchlist: 'Watch Later',
};
export const seriesStatuses: Record<string, string> = {
  continuing: 'Series ongoing',
  ended: 'Series ended',
  unknown: 'Series status unknown',
};
export const researchStatuses: Record<string, string> = {
  confirmed: 'Confirmed',
  announced: 'Announced',
  released: 'Released',
  ended: 'Ended',
  no_update: 'No update',
  unconfirmed: 'Unconfirmed',
  update: 'Release update',
};
export const cardStatus = (item: MediaItem) =>
  item.card_status ||
  ({ watched: 'finished', logged: 'unconfirmed' }[item.status || ''] ?? item.status ?? 'unconfirmed');
export const display = (item: MediaItem) => item.metadata?.title || item.original || item.title;
export const franchiseUrl = (ref: FranchiseRef) =>
  '/franchises/' + encodeURIComponent(ref.group) + '/' + encodeURIComponent(ref.key) + '/';
export const personUrl = (p: PersonRef) =>
  p.provider && p.key
    ? '/people/' + encodeURIComponent(p.provider) + '/' + encodeURIComponent(p.key) + '/'
    : undefined;
export function mediaUrl(item: MediaItem) {
  if (item.library_id || item.id) return '/titles/' + (item.library_id || item.id) + '/';
  const provider = item.tmdb_id ? 'tmdb' : item.provider,
    key = item.tmdb_id || item.key;
  return provider && key
    ? '/catalog/' +
        encodeURIComponent(provider) +
        '/' +
        (item.kind === 'tv' ? 'tv' : 'movie') +
        '/' +
        encodeURIComponent(key) +
        '/'
    : undefined;
}
export function dateText(date?: string) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || '';
  const value = new Date(date + 'T00:00:00Z');
  return Number.isNaN(value.getTime())
    ? date
    : new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(value);
}
export const episodeText = (season?: number, episode?: number | null) =>
  episode == null ? '' : 'S' + String(season ?? 1).padStart(2, '0') + ' E' + String(episode).padStart(2, '0');
export function safeExternal(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'data' in error) {
    const data = error.data;
    if (typeof data === 'string') return data;
    if (data && typeof data === 'object' && 'error' in data) return String(data.error);
  }
  return 'The request could not be completed.';
}
export function useTitleAction() {
  const running = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run(work: () => Promise<unknown>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(message(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
