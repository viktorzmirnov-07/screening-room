import { useState } from 'react';
import { Box, Dialog, DialogTitle, IconButton, Skeleton, Snackbar, Alert, Tooltip } from '@mui/material';
import Close from '@mui/icons-material/Close';
import BookmarkAddOutlined from '@mui/icons-material/BookmarkAddOutlined';
import PlaylistAddCheck from '@mui/icons-material/PlaylistAddCheck';
import LocalMoviesOutlined from '@mui/icons-material/LocalMoviesOutlined';
import SearchRounded from '@mui/icons-material/SearchRounded';
import { useRoom, request, refreshRoom } from './state';
import { display, safeExternal, type MediaItem, message } from './browseData';

export function artwork(url?: string) {
  if (!url) return undefined;
  const match =
    /^https:\/\/image\.tmdb\.org\/t\/p\/(w185|w500|w1280|original)\/([\w-]+\.(?:jpe?g|png|webp))$/.exec(url);
  return match ? '/screening/media/' + match[1] + '/' + match[2] : safeExternal(url);
}
export function Poster({ item, zoomable = false }: { item: MediaItem; zoomable?: boolean }) {
  const title = display(item),
    src = artwork(item.metadata?.poster || item.poster);
  const full =
    artwork(item.metadata?.poster_original || item.poster_original) ||
    src?.replace(/\/media\/w\d+\//, '/media/original/');
  const [failed, setFailed] = useState(''),
    [loaded, setLoaded] = useState(''),
    [open, setOpen] = useState(false),
    [fallback, setFallback] = useState(false);
  const image =
    src && failed !== src ? (
      <>
        {loaded !== src && <Skeleton aria-hidden="true" variant="rectangular" className="poster-loading" />}
        <img
          className={'poster-image' + (loaded === src ? ' is-visible' : '')}
          loading="lazy"
          alt={title}
          src={src}
          onLoad={() => setLoaded(src)}
          onError={() => setFailed(src)}
        />
      </>
    ) : (
      <LocalMoviesOutlined aria-label={title} />
    );
  return (
    <>
      {zoomable && src && failed !== src ? (
        <button
          type="button"
          className="poster-art poster-zoom"
          aria-label={'View full poster · ' + title}
          onClick={() => {
            setOpen(true);
            setFallback(false);
          }}
        >
          {image}
        </button>
      ) : (
        <span className="poster-art">{image}</span>
      )}
      {open && (
        <Dialog open maxWidth="lg" onClose={() => setOpen(false)}>
          <DialogTitle
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 3 }}
          >
            {title}
            <IconButton aria-label="Close image" onClick={() => setOpen(false)}>
              <Close />
            </IconButton>
          </DialogTitle>
          <Box
            component="img"
            alt={title}
            src={fallback ? src : full}
            onError={() => setFallback(true)}
            sx={{ objectFit: 'contain', maxWidth: '100%', maxHeight: '78vh' }}
          />
        </Dialog>
      )}
    </>
  );
}
const directRezka = (item: MediaItem) =>
  [item.rezka_link, item.rezka_url, item.rezka_source, item.source, item.metadata?.source]
    .find(
      (url) =>
        url &&
        /^https:\/\/rezka\.ag\/(?:series|films|animation|cartoons)\/[\w-]+\/\d+-[\w-]+\.html(?:[?#].*)?$/i.test(
          url
        )
    )
    ?.split(/[?#]/)[0];
export function RezkaLink({ item }: { item: MediaItem }) {
  const direct = directRezka(item),
    label = (direct ? 'Open on Rezka' : 'Find on Rezka') + ' · ' + display(item);
  return (
    <Tooltip title={label}>
      <IconButton
        component="a"
        className={'rezka-action' + (direct ? '' : ' is-search')}
        size="small"
        href={
          direct ||
          'https://rezka.ag/search/?' +
            new URLSearchParams({ do: 'search', subaction: 'search', q: item.title })
        }
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
      >
        <span className="rezka-mark" aria-hidden="true">
          Rezka
        </span>
        {!direct && <SearchRounded className="rezka-search-mark" aria-hidden="true" />}
      </IconButton>
    </Tooltip>
  );
}
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .match(/[\p{L}\p{N}_]+/gu)
    ?.join(' ') || '';
const aliases = (...names: (string | undefined)[]) =>
  names.flatMap((name) => (name ? [name, ...name.split(' / ')].map(normalize) : []));
export function savedEntry(item: MediaItem, entries: MediaItem[]) {
  if (item.library_id || item.id) return entries.find((e) => e.id === (item.library_id || item.id));
  const meta = { ...item.metadata, ...item };
  const key = meta.tmdb_id || (meta.provider === 'tmdb' ? meta.key : undefined);
  const names = new Set(aliases(meta.title, meta.original, meta.original_title));
  const candidates: MediaItem[] = [];
  for (const e of entries) {
    if (e.kind !== item.kind && !(item.kind === 'movie' && e.kind === 'other')) continue;
    const m = e.metadata || {},
      external = m.tmdb_id || (m.provider === 'tmdb' ? m.key : undefined);
    if (key && external) {
      if (String(key) === String(external)) return e;
      continue;
    }
    if (meta.key && m.key && meta.provider === m.provider) {
      if (String(meta.key) === String(m.key)) return e;
      continue;
    }
    if (item.rezka_url && item.rezka_url === e.rezka_url) return e;
    if (
      Number(meta.year || 0) === Number(e.year || m.year || 0) &&
      aliases(e.title, e.original, m.title, m.original_title).some((n) => names.has(n))
    )
      candidates.push(e);
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}
export type QuickStatus = 'watched' | 'watchlist';
export async function saveQuickTitle(item: MediaItem, status: QuickStatus, entries: MediaItem[]) {
  const existing = savedEntry(item, entries),
    m = { ...item.metadata, ...item };
  if (existing && (existing.status !== 'watchlist' || status === 'watchlist')) return existing.id!;
  const result = await request<{ id: number }>(
    'titles/quick-add',
    'POST',
    existing
      ? { library_id: existing.id, status }
      : {
          kind: m.kind,
          title: m.title,
          original_title: m.original_title,
          year: m.year,
          provider: m.provider,
          key: m.key,
          tmdb_id: m.tmdb_id,
          poster: m.poster,
          poster_original: m.poster_original,
          rezka_url: directRezka(item),
          status,
        }
  );
  await refreshRoom();
  return result.id;
}
export function QuickActions({ item }: { item: MediaItem }) {
  const room = useRoom(),
    existing = savedEntry(item, room.entries);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (
    !item.title ||
    (!existing && !['tv', 'movie'].includes(item.kind)) ||
    (existing && existing.status !== 'watchlist')
  )
    return null;
  async function add(status: QuickStatus) {
    if (busy) return;
    setBusy(true);
    try {
      await saveQuickTitle(item, status, room.entries);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Tooltip title="Add to library as watched">
        <span>
          <IconButton
            size="small"
            disabled={busy}
            aria-label={'Add to library as watched · ' + item.title}
            className="watched-action"
            onClick={() => void add('watched')}
          >
            <PlaylistAddCheck fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      {!existing && (
        <Tooltip title="Save to Watch Later">
          <span>
            <IconButton
              size="small"
              disabled={busy}
              aria-label={'Save to Watch Later · ' + item.title}
              className="bookmark-action"
              onClick={() => void add('watchlist')}
            >
              <BookmarkAddOutlined fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      )}
      <Snackbar open={!!error} onClose={() => setError('')} autoHideDuration={6000}>
        <Alert severity="error" onClose={() => setError('')}>
          {error}
        </Alert>
      </Snackbar>
    </>
  );
}
