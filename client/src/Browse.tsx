import { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  Switch,
  FormControlLabel,
  MenuItem,
  Select,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import GridView from '@mui/icons-material/GridView';
import ViewList from '@mui/icons-material/ViewList';
import StarRounded from '@mui/icons-material/StarRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import BookmarkBorderRounded from '@mui/icons-material/BookmarkBorderRounded';
import { useRoom, useApi } from './state';
import { Poster, QuickActions, RezkaLink } from './Media';
import { russianTitle } from './titleLanguage';
import { SeriesStatus } from './SeriesStatus';
import { PageSkeleton } from './PageSkeleton';
import {
  cardStatus,
  cardStatuses,
  display,
  episodeText,
  formats,
  message,
  type MediaItem,
} from './browseData';
import {
  setKind,
  setSort,
  setView,
  setHideFinished,
  setStatus,
  type BrowsePreferences,
} from './browsePreferences';
import { WatchStatus, RemoveTitle } from './BrowseControls';
import './browse.css';
import './library-refinement.css';
import './watch-later.css';

export { TitlePage, CatalogPage } from './Details';
export { PersonPage, FranchisePage } from './Filmography';
export { TitleEditor } from './TitleEditor';

function LibraryCard({
  item,
  list = false,
  genre = false,
}: {
  item: MediaItem;
  list?: boolean;
  genre?: boolean;
}) {
  const name = display(item),
    alternate = russianTitle(item),
    url = '/titles/' + item.id + '/';
  const art = <Poster item={item} zoomable={genre} />;
  const production = item.kind === 'tv' && <SeriesStatus state={item.series_status} compact />;
  return (
    <Card variant="outlined" component="article" className={'browse-library-card' + (list ? ' as-list' : '')}>
      <div className="browse-library-art">
        {genre ? (
          art
        ) : (
          <RouterLink to={url} aria-label={name} className="browse-post-link">
            {art}
          </RouterLink>
        )}
        {!list && production && <span className="library-production">{production}</span>}
        {item.rating != null && (
          <span className="browse-score" aria-label={'My rating ' + item.rating + ' out of 10'}>
            <StarRounded aria-hidden="true" /> {item.rating}
          </span>
        )}
      </div>
      <div className="browse-card-caption">
        <Typography component="h3" variant="subtitle2">
          <RouterLink to={url} title={name}>
            {name}
          </RouterLink>
        </Typography>
        {alternate && alternate !== name && (
          <Typography
            className="library-alternate"
            component="p"
            variant="caption"
            color="text.secondary"
            lang="ru"
            title={alternate}
          >
            {alternate}
          </Typography>
        )}
        <Typography className="library-media-meta" component="p" variant="caption" color="text.secondary">
          {[item.year, episodeText(item.season, item.episode) || formats[item.kind]]
            .filter(Boolean)
            .join(' · ')}
        </Typography>
      </div>
      <div className="browse-watch-controls">
        <WatchStatus item={item} />
        {item.status === 'watchlist' && <QuickActions item={{ ...item, library_id: item.id }} />}
        {list && production}
      </div>
      <div className="browse-library-tools">
        <RezkaLink item={item} />
        <RemoveTitle item={item} />
      </div>
    </Card>
  );
}
function LibrarySection({ home = false, later = false }: { home?: boolean; later?: boolean }) {
  const room = useRoom(),
    dispatch = useDispatch();
  const preferences = useSelector((s: { browse: BrowsePreferences }) => s.browse);
  const { hideFinished, view } = preferences,
    scope = later ? 'later' : 'library',
    section = preferences[scope];
  const { kind, sort } = section,
    status = later ? '' : preferences.library.status;
  const items = useMemo(() => {
    const results = (room?.entries || []).filter((e: MediaItem) => {
      const watch = cardStatus(e);
      return (
        (e.status === 'watchlist') === later &&
        (!kind || e.kind === kind) &&
        (!status || watch === status) &&
        (later || !hideFinished || watch !== 'finished')
      );
    }) as MediaItem[];
    switch (sort) {
      case 'title':
        return results.sort((a, b) => display(a).localeCompare(display(b)));
      case 'rating':
        return results.sort((a, b) => (b.rating || 0) - (a.rating || 0));
      case 'added':
        return results.sort(
          (a, b) => (b.status_date || '').localeCompare(a.status_date || '') || Number(b.id) - Number(a.id)
        );
      default:
        return results;
    }
  }, [room?.entries, kind, status, sort, hideFinished, later]);
  useEffect(() => {
    try {
      localStorage.setItem('screening.libraryHideFinished', String(hideFinished));
    } catch {}
  }, [hideFinished]);
  const [limit, setLimit] = useState(30),
    tail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setLimit(30);
  }, [kind, status, sort, hideFinished, later]);
  useEffect(() => {
    if (!tail.current || limit >= items.length) return;
    if (!('IntersectionObserver' in window)) {
      setLimit(items.length);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((count) => Math.min(items.length, count + 30));
      },
      { rootMargin: '360px' }
    );
    observer.observe(tail.current);
    return () => observer.disconnect();
  }, [limit, items]);
  const heading = later ? 'Watch Later' : 'Library';
  const savedCount = later ? room.entries.filter((e) => e.status === 'watchlist').length : 0;
  return (
    <Box
      component="section"
      aria-label={heading}
      className={'library-browser' + (later ? ' watch-later-browser' : '')}
    >
      <Stack
        className="library-heading"
        direction="row"
        alignItems="center"
        flexWrap="wrap"
        gap={1.25}
        sx={{ mb: 1.25 }}
      >
        <Typography component={home ? 'h2' : 'h1'} variant={home ? 'h5' : 'h4'}>
          {later && <BookmarkBorderRounded className="watch-later-heading-icon" aria-hidden="true" />}
          {heading}
        </Typography>
        <Typography className="library-count" variant="body2" color="text.secondary" aria-live="polite">
          {later
            ? (kind ? items.length + ' of ' + savedCount : savedCount) + ' saved'
            : items.length + (items.length === 1 ? ' title' : ' titles')}
        </Typography>
        {home && (
          <Button component={RouterLink} sx={{ ml: 'auto' }} to="/library/" endIcon={<ArrowForwardRounded />}>
            View library
          </Button>
        )}
      </Stack>
      <div className="browse-toolbar">
        <ToggleButtonGroup
          size="small"
          exclusive
          value={kind}
          aria-label="Title format"
          onChange={(_, v) => v !== null && dispatch(setKind({ scope, kind: v }))}
        >
          {Object.entries({ '': 'All titles', movie: 'Movies', tv: 'TV series', other: 'Other' }).map(
            ([value, label]) => (
              <ToggleButton key={value} value={value}>
                {label}
              </ToggleButton>
            )
          )}
        </ToggleButtonGroup>
        <div className="browse-filter-controls">
          {!later && (
            <FormControlLabel
              className="library-hide-finished"
              control={
                <Switch
                  size="small"
                  checked={hideFinished}
                  onChange={(e) => dispatch(setHideFinished(e.target.checked))}
                />
              }
              label="Hide finished"
            />
          )}
          {!later && (
            <Select
              size="small"
              displayEmpty
              value={status}
              inputProps={{ 'aria-label': 'Filter by watch status' }}
              onChange={(e) => dispatch(setStatus(e.target.value))}
            >
              <MenuItem value="">All statuses</MenuItem>
              {Object.entries(cardStatuses)
                .filter(([key]) => key !== 'watchlist')
                .map(([key, s]) => (
                  <MenuItem key={key} value={key}>
                    {s}
                  </MenuItem>
                ))}
            </Select>
          )}
          <Select
            size="small"
            value={sort}
            inputProps={{ 'aria-label': 'Sort titles' }}
            onChange={(e) => dispatch(setSort({ scope, sort: e.target.value }))}
          >
            {!later && <MenuItem value="recent">Recently watched</MenuItem>}
            {later && <MenuItem value="added">Recently saved</MenuItem>}
            {!later && <MenuItem value="rating">Highest rated</MenuItem>}
            <MenuItem value="title">Title A–Z</MenuItem>
          </Select>
          <LibraryLayoutSwitch view={view} label={later ? 'Watch Later layout' : 'Library layout'} />
        </div>
      </div>
      {!items.length ? (
        later ? (
          <Card className="watch-later-empty" variant="outlined">
            <BookmarkBorderRounded aria-hidden="true" />
            <div>
              <Typography variant="h6" component="h2">
                {savedCount ? 'No saved titles in this format' : 'Watch Later is empty'}
              </Typography>
              <Typography color="text.secondary" variant="body2">
                {savedCount
                  ? 'Choose another format to see your saved titles.'
                  : 'Use the bookmark on a movie or TV series to save it here.'}
              </Typography>
              {savedCount ? (
                <Button onClick={() => dispatch(setKind({ scope: 'later', kind: '' }))}>
                  Show all saved titles
                </Button>
              ) : (
                <Button component={RouterLink} to="/upcoming/?view=all" endIcon={<ArrowForwardRounded />}>
                  Browse upcoming releases
                </Button>
              )}
            </div>
          </Card>
        ) : (
          <Alert severity="info">No titles match those filters.</Alert>
        )
      ) : (
        <div className={view === 'list' ? 'browse-list' : 'browse-grid'}>
          {items.slice(0, limit).map((e) => (
            <LibraryCard item={e} list={view === 'list'} key={e.id} />
          ))}
        </div>
      )}
      {limit < items.length && <div ref={tail} aria-hidden="true" style={{ height: 2 }} />}
    </Box>
  );
}
export const LibraryPage = () => <LibrarySection />;
export const WatchLaterPage = () => <LibrarySection later />;
export const HomeLibrary = () => <LibrarySection home />;

function LibraryLayoutSwitch({ view, label }: { view: BrowsePreferences['view']; label: string }) {
  const dispatch = useDispatch();
  return (
    <ToggleButtonGroup
      size="small"
      exclusive
      value={view}
      aria-label={label}
      onChange={(_, next: BrowsePreferences['view'] | null) => {
        if (!next) return;
        dispatch(setView(next));
        try {
          localStorage.setItem('screening.libraryView', next);
        } catch {}
      }}
    >
      <ToggleButton value="grid" title="Poster grid" aria-label="Poster grid">
        <GridView fontSize="small" />
      </ToggleButton>
      <ToggleButton value="list" title="Compact list" aria-label="Compact list">
        <ViewList fontSize="small" />
      </ToggleButton>
    </ToggleButtonGroup>
  );
}

export function GenrePage() {
  const { key } = useParams(),
    room = useRoom(),
    result = useApi<{ name: string; titles: MediaItem[] }>('genres/' + encodeURIComponent(key || ''));
  const view = useSelector((s: { browse: BrowsePreferences }) => s.browse.view);
  const ids = new Set(result.data?.titles.map((t) => t.library_id));
  const entries: MediaItem[] = (room?.entries || []).filter(
    (e: MediaItem) => e.status !== 'watchlist' && ids.has(e.id)
  );
  return (
    <section className="library-browser genre-browser" aria-label="Library genre">
      <Button
        component={RouterLink}
        to="/library/"
        size="small"
        startIcon={<ArrowBackRounded />}
        sx={{ mb: 0.5 }}
      >
        Library
      </Button>
      {result.error ? (
        <Alert severity="error">{message(result.error)}</Alert>
      ) : !result.data ? (
        <PageSkeleton path="/genres" />
      ) : (
        <>
          <Box className="browse-toolbar" sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Stack
              className="library-heading"
              direction="row"
              alignItems="baseline"
              flexWrap="wrap"
              columnGap={1.25}
            >
              <Typography variant="h4" component="h1">
                {result.data.name}
              </Typography>
              <Typography className="library-count" variant="body2" color="text.secondary">
                {entries.length} {entries.length === 1 ? 'title' : 'titles'}
              </Typography>
            </Stack>
            {entries.length > 0 && <LibraryLayoutSwitch view={view} label="Genre layout" />}
          </Box>
          {entries.length ? (
            <div className={view === 'list' ? 'browse-list' : 'browse-grid'}>
              {entries.map((e) => (
                <LibraryCard key={e.id} item={e} list={view === 'list'} genre />
              ))}
            </div>
          ) : (
            <Alert severity="info">No library titles in this genre.</Alert>
          )}
        </>
      )}
    </section>
  );
}
