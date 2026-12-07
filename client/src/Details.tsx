import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link as RouterLink, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Card,
  Chip,
  IconButton,
  Link,
  LinearProgress,
  Menu,
  MenuItem,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import PlayArrow from '@mui/icons-material/PlayArrow';
import ArrowBack from '@mui/icons-material/ArrowBack';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import OndemandVideoOutlined from '@mui/icons-material/OndemandVideoOutlined';
import PersonOutline from '@mui/icons-material/PersonOutline';
import StarOutline from '@mui/icons-material/StarOutline';
import { useApi, refreshRoom, request, useRoom } from './state';
import { russianTitle } from './titleLanguage';
import { SeriesStatus } from './SeriesStatus';
import './details-refinement.css';
import { Poster, QuickActions, RezkaLink } from './Media';
import { TitleEditor } from './TitleEditor';
import { WatchStatus, RemoveTitle } from './BrowseControls';
import { FranchisePreview, ImdbScore } from './Filmography';
import {
  dateText,
  display,
  episodeText,
  formats,
  message,
  personUrl,
  researchStatuses,
  safeExternal,
  useTitleAction,
  type Episode,
  type MediaItem,
  type PersonRef,
  type Source,
  type ReleaseDate,
} from './browseData';

function PersonLink({ person }: { person: PersonRef }) {
  const url = personUrl(person);
  return url ? (
    <Link component={RouterLink} to={url}>
      {person.name}
    </Link>
  ) : (
    <>{person.name}</>
  );
}
function people(items: PersonRef[] | undefined) {
  return items?.length
    ? items.map((person, i) => (
        <Fragment key={person.key || person.name}>
          {i > 0 ? ', ' : ''}
          <PersonLink person={person} />
        </Fragment>
      ))
    : undefined;
}
function Facts({ entry }: { entry: MediaItem }) {
  const m = entry.metadata || {},
    regions = new Intl.DisplayNames(['en'], { type: 'region' });
  const countries = m.countries?.map((c) => (/^[A-Z]{2}$/.test(c) ? regions.of(c) : c)).join(', ');
  const genres = m.genres?.map((g, i) => {
    const slug = g
      .toLowerCase()
      .replaceAll('ё', 'е')
      .normalize('NFKC')
      .match(/[\p{L}\p{N}_]+/gu)
      ?.join('-');
    return (
      <Fragment key={g}>
        {i > 0 ? ', ' : ''}
        {slug ? (
          <Link component={RouterLink} to={'/genres/' + encodeURIComponent(slug) + '/'}>
            {g}
          </Link>
        ) : (
          g
        )}
      </Fragment>
    );
  });
  const rows: [string, ReactNode][] = [
    ['Release date', m.rezka_release || dateText(m.release_date)],
    ['Country', m.rezka_country || countries],
    ['Genres', genres?.length ? genres : null],
    ['Runtime', m.runtime ? m.runtime + ' min' : null],
    ['Network', m.network],
    [
      'Production status',
      entry.kind === 'tv' && !entry.watch_progress && (m.rezka_status || m.detail_status || m.status),
    ],
    [
      m.directors_scope ? 'Director · ' + m.directors_scope : 'Director',
      people(m.directors) || m.rezka_directors?.join(', ') || m.director,
    ],
    ['Created by', people(m.creators)],
  ];
  return (
    <dl className="browse-facts" aria-label="Title details">
      {rows
        .filter(([, v]) => !!v)
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}
function Cast({ credits }: { credits: PersonRef[] }) {
  const grid = useRef<HTMLDivElement>(null),
    [columns, setColumns] = useState(1),
    [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node) return;
    const update = () =>
      setColumns(Math.max(1, getComputedStyle(node).gridTemplateColumns.trim().split(/\s+/).length));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <section className="browse-section">
      <Stack direction="row" alignItems="center" gap={1.5}>
        <Typography component="h2" variant="h6">
          Cast
        </Typography>
        {credits.length > columns && (
          <Button
            size="small"
            aria-controls="detail-cast"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : 'Show all ' + credits.length + ' cast members'}
          </Button>
        )}
      </Stack>
      <div ref={grid} id="detail-cast" className="browse-cast-grid">
        {(expanded ? credits : credits.slice(0, columns)).map((c, i) => (
          <Card variant="outlined" key={(c.key || c.name) + i}>
            {c.photo ? (
              <Poster
                item={{ title: c.name, kind: 'other', poster: c.photo, poster_original: c.photo_original }}
                zoomable
              />
            ) : (
              <div className="detail-cast-placeholder" aria-hidden="true">
                <PersonOutline />
              </div>
            )}
            <div className="browse-cast-copy">
              <Typography variant="subtitle2">
                <PersonLink person={c} />
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {c.role}
              </Typography>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
function SeriesProgress({ entry }: { entry: MediaItem }) {
  const p = entry.watch_progress;
  if (!p) return null;
  const tracking = Boolean(entry.id && entry.status !== 'watchlist');
  const seasons = p.seasons || [];
  const hasUpcoming = seasons.some((s) => s.upcoming > 0);
  const hasUndated = seasons.some((s) => s.undated > 0);
  const summary = !p.known
    ? 'Episode counts unavailable'
    : p.remaining
      ? p.remaining + ' aired ' + (p.remaining === 1 ? 'episode' : 'episodes') + ' left'
      : p.partial
        ? 'Caught up on listed episodes'
        : p.state === 'ended' && !p.undated && !p.upcoming
          ? 'Finished watching'
          : 'Caught up on aired episodes';
  const episodeSummary = (e: Episode) =>
    [episodeText(e.season, e.number), e.name !== 'TBA' && e.name].filter(Boolean).join(' · ');
  const source = [
    p.status_source && 'Production status · ' + p.status_source,
    p.provider && 'Episodes · ' + p.provider,
  ]
    .filter(Boolean)
    .join('  /  ');

  return (
    <section className="browse-section detail-progress" aria-labelledby="series-progress-title">
      <div className="detail-progress-heading">
        <Typography component="h2" variant="h6" id="series-progress-title">
          {tracking ? 'Series progress' : 'Series overview'}
        </Typography>
        <SeriesStatus state={p.state} />
      </div>
      <div className="detail-progress-body">
        {tracking && (
          <Typography className="detail-progress-summary" variant="body2">
            <strong>{summary}</strong>
            {tracking && p.remaining > 0 && p.seasons_left > 0 && (
              <span>
                {' '}
                across {p.seasons_left} {p.seasons_left === 1 ? 'season' : 'seasons'}
              </span>
            )}
          </Typography>
        )}
        {((tracking && p.next_to_watch) || p.upcoming || p.state !== 'ended') && (
          <dl className="detail-next">
            {tracking && p.next_to_watch && (
              <div>
                <dt>
                  <OndemandVideoOutlined fontSize="small" />
                  Next to watch
                </dt>
                <dd>{episodeSummary(p.next_to_watch)}</dd>
              </div>
            )}
            {p.upcoming ? (
              <div>
                <dt>
                  <CalendarMonthOutlined fontSize="small" />
                  Next release
                </dt>
                <dd>
                  {episodeSummary(p.upcoming)}{' '}
                  <time dateTime={p.upcoming.date}>{dateText(p.upcoming.date)}</time>
                </dd>
              </div>
            ) : (
              p.state !== 'ended' && (
                <div>
                  <dt>
                    <CalendarMonthOutlined fontSize="small" />
                    Next release
                  </dt>
                  <dd>Awaiting a date</dd>
                </div>
              )
            )}
          </dl>
        )}
        {seasons.length > 0 && (
          <Accordion disableGutters elevation={0} className="detail-season-breakdown">
            <AccordionSummary
              id="breakdown-heading"
              aria-controls="breakdown-content"
              expandIcon={<ExpandMore />}
            >
              <span>Season breakdown</span>
              <span className="season-count">
                {seasons.length} {seasons.length === 1 ? 'season' : 'seasons'}
              </span>
            </AccordionSummary>
            <AccordionDetails sx={{ p: 0 }}>
              <TableContainer>
                <Table size="small" aria-labelledby="breakdown-heading">
                  <TableHead>
                    <TableRow>
                      <TableCell>Season</TableCell>
                      {tracking && <TableCell>Watched</TableCell>}
                      <TableCell align="right">{tracking ? 'Aired left' : 'Aired'}</TableCell>
                      {hasUpcoming && <TableCell align="right">Upcoming</TableCell>}
                      {hasUndated && <TableCell align="right">Undated</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {seasons.map((s) => {
                      const aired = s.seen + s.remaining;
                      return (
                        <TableRow key={s.season}>
                          <TableCell component="th" scope="row">
                            Season {s.season}
                          </TableCell>
                          {tracking && (
                            <TableCell>
                              <div className="season-watch">
                                <span>
                                  {s.seen}
                                  <small> / {aired}</small>
                                </span>
                                {aired > 0 && (
                                  <LinearProgress
                                    variant="determinate"
                                    value={(100 * s.seen) / aired}
                                    aria-label={'Season ' + s.season + ' watched'}
                                    aria-valuetext={s.seen + ' of ' + aired + ' aired episodes watched'}
                                    color={s.seen === aired ? 'success' : 'info'}
                                  />
                                )}
                              </div>
                            </TableCell>
                          )}
                          <TableCell align="right">{tracking ? s.remaining : aired}</TableCell>
                          {hasUpcoming && <TableCell align="right">{s.upcoming || '—'}</TableCell>}
                          {hasUndated && <TableCell align="right">{s.undated || '—'}</TableCell>}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </AccordionDetails>
          </Accordion>
        )}
        {(source || p.partial) && (
          <Typography variant="caption" component="p" color="text.secondary" className="detail-data-source">
            {p.partial && 'Some season counts are unavailable.'} {source}
          </Typography>
        )}
      </div>
    </section>
  );
}
function Sources({ sources }: { sources?: Source[] }) {
  return (
    <Stack component="span" direction="row" flexWrap="wrap" gap={1}>
      {sources
        ?.filter((s) => safeExternal(s.url))
        .map((s, i) => (
          <Link key={s.url + i} variant="caption" href={s.url} target="_blank" rel="noopener noreferrer">
            {s.publisher || s.title || new URL(s.url).hostname}
          </Link>
        ))}
    </Stack>
  );
}
function Dates({ dates }: { dates: ReleaseDate[] }) {
  function row(item: ReleaseDate, i: number) {
    const episodes = item.episodes || [],
      where = [item.market, item.platform].filter(Boolean).join(' · ');
    return (
      <div key={i} className="browse-release-row">
        <strong>{dateText(item.date) || 'Date unconfirmed'}</strong>
        <span>
          {item.event || item.label}
          {episodes.length ? ' · ' + episodes.map((e) => episodeText(e.season, e.number)).join(', ') : ''}
        </span>
        {where && <small>{where}</small>}
        <Sources sources={item.sources || (item.source ? [{ url: item.source }] : [])} />
      </div>
    );
  }
  return (
    <>
      {dates[0] && row(dates[0], 0)}
      {dates.length > 1 && (
        <Accordion disableGutters elevation={0}>
          <AccordionSummary expandIcon={<ExpandMore />}>
            {dates.length - 1} more {dates.length === 2 ? 'date' : 'dates'}
          </AccordionSummary>
          <AccordionDetails>{dates.slice(1).map(row)}</AccordionDetails>
        </Accordion>
      )}
    </>
  );
}
function ReleaseUpdates({ entry }: { entry: MediaItem }) {
  const updates = entry.release_updates,
    research = updates?.research,
    { hash } = useLocation(),
    section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (hash === '#release-updates' && section.current) section.current.scrollIntoView();
  }, [hash, updates]);
  if (!updates?.upcoming?.length && !research) return null;
  return (
    <section className="browse-section" id="release-updates" tabIndex={-1} ref={section}>
      <Typography component="h2" variant="h6">
        Release updates
      </Typography>
      <Dates dates={updates?.upcoming || []} />
      {research && (
        <>
          {research.status && (
            <Chip size="small" label={researchStatuses[research.status] || researchStatuses.update} />
          )}
          <Typography variant="body2" sx={{ my: 0.5 }}>
            {research.summary}
          </Typography>
          <Dates dates={research.releases || []} />
          <Sources sources={research.sources} />
        </>
      )}
    </section>
  );
}
function EpisodeRows({ items }: { items: Episode[] }) {
  return items.length ? (
    <ol className="browse-episodes">
      {items.map((e, i) => (
        <li key={i}>
          <strong>E{e.number ?? '–'}</strong> <span>{e.name}</span>
          <time dateTime={e.date}>{dateText(e.date)}</time>
          <span>
            {e.watched && (
              <Tooltip title="Watched">
                <CheckCircleOutline className="detail-seen" fontSize="small" titleAccess="Watched" />
              </Tooltip>
            )}
          </span>
        </li>
      ))}
    </ol>
  ) : (
    <Typography variant="body2">No episodes available.</Typography>
  );
}
function EpisodeSkeleton() {
  return (
    <div role="status" aria-label="Loading episodes" className="detail-episode-skeleton">
      {[75, 90, 66].map((width) => (
        <Skeleton key={width} width={width + '%'} />
      ))}
    </div>
  );
}
function Season({
  season,
  path,
  items,
  initial = false,
}: {
  season: number;
  path?: string;
  items?: Episode[];
  initial?: boolean;
}) {
  const [open, setOpen] = useState(initial),
    result = useApi<Episode[]>(path && open ? path : null);
  return (
    <Accordion disableGutters expanded={open} onChange={(_, b) => setOpen(b)} elevation={0}>
      <AccordionSummary expandIcon={<ExpandMore />}>Season {season}</AccordionSummary>
      <AccordionDetails>
        {result.error ? (
          <Alert severity="warning">{message(result.error)}</Alert>
        ) : items || result.data ? (
          <EpisodeRows items={items || result.data || []} />
        ) : (
          <EpisodeSkeleton />
        )}
      </AccordionDetails>
    </Accordion>
  );
}
function EpisodeGuide({ entry, path }: { entry: MediaItem; path: string }) {
  const [opened, setOpened] = useState(false),
    tmdb = entry.metadata?.provider === 'tmdb',
    episodesPath = path + '/episodes',
    result = useApi<Episode[]>(opened && !tmdb ? episodesPath : null);
  const seasons = tmdb
    ? entry.metadata?.seasons || []
    : [...new Set(result.data?.map((e) => e.season) || [])];
  return (
    <section className="browse-section">
      <Typography component="h2" variant="h6">
        Seasons and episodes
      </Typography>
      {!opened ? (
        <Button size="small" variant="outlined" onClick={() => setOpened(true)}>
          Load episode guide
        </Button>
      ) : result.error ? (
        <Alert severity="error">{message(result.error)}</Alert>
      ) : seasons.length ? (
        seasons.map((s) => (
          <Season
            key={s}
            season={s}
            initial={!tmdb && s === entry.season}
            path={tmdb ? episodesPath + '?season=' + s : undefined}
            items={tmdb ? undefined : result.data?.filter((e) => e.season === s)}
          />
        ))
      ) : !tmdb && !result.data ? (
        <EpisodeSkeleton />
      ) : (
        <Typography variant="body2">No episode guide is listed.</Typography>
      )}
    </section>
  );
}
function TitleContent({
  entry,
  path,
  onReload,
}: {
  entry: MediaItem;
  path: string;
  onReload: () => unknown;
}) {
  const room = useRoom();
  const m = entry.metadata || {},
    name = display(entry),
    russian = russianTitle(entry, room.entries),
    alternate = [russian, entry.title, m.original_title].find((t) => t && t !== name),
    later = entry.status === 'watchlist';
  const [anchor, setAnchor] = useState<HTMLElement | null>(null),
    [editor, setEditor] = useState(false),
    action = useTitleAction(),
    navigate = useNavigate();
  const backToSource = !entry.id && window.history.state?.idx > 0;
  const [ratingAnchor, setRatingAnchor] = useState<HTMLElement | null>(null);
  async function update(work: () => Promise<unknown>) {
    await work();
    await refreshRoom();
    await onReload();
  }
  const close = () => setAnchor(null),
    source = safeExternal(m.tmdb_source || m.source);
  const trailer =
    m.trailer?.site === 'YouTube' && /^[\w-]{11}$/.test(m.trailer.key)
      ? 'https://www.youtube.com/watch?v=' + m.trailer.key
      : '/screening/api/' + path + '/trailer?open=youtube';
  function changeRating(score: number | null) {
    setRatingAnchor(null);
    void action.run(() => update(() => request(path, 'PATCH', { rating: score })));
  }
  return (
    <article className="browse-title">
      {backToSource ? (
        <Button size="small" startIcon={<ArrowBack />} sx={{ mb: 1 }} onClick={() => navigate(-1)}>
          Back
        </Button>
      ) : (
        <Button
          component={RouterLink}
          to={later ? '/watch-later/' : '/library/'}
          size="small"
          startIcon={<ArrowBack />}
          sx={{ mb: 1 }}
        >
          {later ? 'Watch Later' : 'Library'}
        </Button>
      )}
      <div className="browse-title-hero">
        <div className="browse-hero-art">
          <Poster item={entry} zoomable />
        </div>
        <div className="browse-title-info">
          <header className="browse-title-heading">
            <Typography variant="h4" component="h1">
              {name}
            </Typography>
            {alternate && (
              <Typography
                variant="body2"
                color="text.secondary"
                lang={alternate === russian ? 'ru' : undefined}
              >
                {alternate}
              </Typography>
            )}
            <Chip
              size="small"
              variant="outlined"
              label={[formats[entry.kind], entry.year || m.year].filter(Boolean).join(' · ')}
            />
          </header>
          {m.tagline && (
            <Typography variant="body2" fontStyle="italic" color="text.secondary">
              {m.tagline}
            </Typography>
          )}
          {m.summary && (
            <Typography variant="body2" className="detail-summary">
              {m.summary}
            </Typography>
          )}
          {entry.id && (
            <div className="browse-detail-controls">
              <div className="detail-watch-choice">
                <Typography variant="body2">My status</Typography>
                <WatchStatus item={entry} onSaved={onReload} />
              </div>
              {entry.watched_on && (
                <Typography component="span" variant="body2" color="text.secondary">
                  Last watched <strong>{dateText(entry.watched_on)}</strong>
                </Typography>
              )}
              {entry.episode != null && (
                <Typography variant="body2">
                  Progress <strong>{episodeText(entry.season, entry.episode)}</strong>
                </Typography>
              )}
              {entry.audio && (
                <Typography variant="body2">
                  Audio <strong>{entry.audio}</strong>
                </Typography>
              )}
            </div>
          )}
          <div className="browse-detail-controls detail-actions">
            <Typography variant="body2" component="span" className="detail-imdb">
              <span className="imdb-wordmark">IMDb</span>{' '}
              <strong>
                <ImdbScore item={entry} />
              </strong>
              {entry.imdb?.votes ? (
                <small>{Number(entry.imdb.votes).toLocaleString('en-GB')} votes</small>
              ) : (
                ''
              )}
            </Typography>
            {entry.id && (
              <Button
                size="small"
                startIcon={<StarOutline className="detail-rating-star" />}
                disabled={action.busy}
                onClick={(e) => setRatingAnchor(e.currentTarget)}
                aria-haspopup="menu"
              >
                My rating · {entry.rating ?? 'Rate title'}
              </Button>
            )}
            <Menu anchorEl={ratingAnchor} open={!!ratingAnchor} onClose={() => setRatingAnchor(null)}>
              {Array.from({ length: 10 }, (_, i) => (
                <MenuItem key={i} selected={entry.rating === i + 1} onClick={() => changeRating(i + 1)}>
                  {i + 1} / 10
                </MenuItem>
              ))}
              {entry.rating != null && <MenuItem onClick={() => changeRating(null)}>Clear rating</MenuItem>}
            </Menu>
            {(!entry.id || later) && (
              <QuickActions item={{ ...m, ...entry, title: name, library_id: entry.id }} />
            )}
            <Button
              size="small"
              variant="outlined"
              startIcon={<PlayArrow />}
              href={trailer}
              target="_blank"
              rel="noopener noreferrer"
            >
              {m.trailer === null ? 'Find trailer' : 'Watch trailer'}
            </Button>
            <RezkaLink item={entry} />
            {entry.id && (
              <RemoveTitle
                item={entry}
                onRemoved={() => navigate(later ? '/watch-later/' : '/library/', { replace: true })}
              />
            )}
            <Tooltip title="More actions">
              <IconButton
                size="small"
                aria-label="More actions"
                aria-haspopup="menu"
                onClick={(e) => setAnchor(e.currentTarget)}
              >
                <MoreHoriz />
              </IconButton>
            </Tooltip>
            <Menu anchorEl={anchor} open={!!anchor} onClose={close}>
              {entry.id && (
                <MenuItem
                  onClick={() => {
                    close();
                    setEditor(true);
                  }}
                >
                  Edit title
                </MenuItem>
              )}
              <MenuItem
                disabled={action.busy}
                onClick={() => {
                  close();
                  void action.run(() =>
                    update(() =>
                      entry.id ? request(path + '/refresh', 'POST') : request(path + '?refresh=1')
                    )
                  );
                }}
              >
                {m.provider ? 'Refresh details' : 'Find details'}
              </MenuItem>
              {source && (
                <MenuItem
                  component="a"
                  href={source}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={close}
                >
                  {m.tmdb_source || m.provider === 'tmdb' ? 'TMDB' : 'TVmaze'}
                </MenuItem>
              )}
              {entry.id && (
                <MenuItem component={RouterLink} to={'/research/?title=' + entry.id} onClick={close}>
                  Research releases
                </MenuItem>
              )}
              {entry.id && (
                <MenuItem
                  onClick={() => {
                    close();
                    void action.run(() =>
                      update(() => request(path + '/taste', 'PATCH', { excluded: !entry.taste_excluded }))
                    );
                  }}
                >
                  {entry.taste_excluded ? 'Include in My taste' : 'Remove from My taste'}
                </MenuItem>
              )}
            </Menu>
          </div>
        </div>
      </div>
      {action.error && <Alert severity="error">{action.error}</Alert>}
      <Facts entry={entry} />
      {!!m.rezka_fields?.length && (
        <Typography variant="caption" color="text.secondary">
          Title information from Rezka with additional catalog credits.
        </Typography>
      )}
      {entry.notes && (
        <Typography variant="body2">
          <strong>My note</strong> {entry.notes}
        </Typography>
      )}
      <SeriesProgress entry={entry} />
      <ReleaseUpdates entry={entry} />
      {entry.franchise_ref && <FranchisePreview entry={entry} reference={entry.franchise_ref} />}
      {entry.director_collection && (
        <FranchisePreview entry={entry} reference={entry.director_collection} director />
      )}
      {!!m.cast?.length && <Cast credits={m.cast} />}{' '}
      {!!m.rezka_cast?.length && (
        <Typography variant="caption">Rezka cast · {m.rezka_cast.join(', ')}</Typography>
      )}
      {entry.kind === 'tv' && m.provider && entry.id && <EpisodeGuide entry={entry} path={path} />}
      {editor && <TitleEditor entry={entry} open onClose={() => setEditor(false)} />}
    </article>
  );
}
function DetailRoute({ path }: { path: string }) {
  const data = useApi<MediaItem>(path);
  const { hash } = useLocation();
  const catalog = path.startsWith('catalog/');
  const retry = (
    <Button color="inherit" size="small" onClick={() => void data.refetch()}>
      Retry
    </Button>
  );
  if (data.error && (!catalog || !data.data))
    return (
      <Alert severity="error" action={catalog ? retry : undefined}>
        {message(data.error)}
      </Alert>
    );
  if (!data.data)
    return (
      <div className="detail-skeleton" role="status" aria-label="Loading title">
        <Skeleton width={70} />
        <div className="browse-title-hero">
          <Skeleton variant="rounded" className="browse-hero-art" sx={{ width: '100%', height: 'auto' }} />
          <div>
            <Skeleton variant="text" width="74%" height={48} />
            <Skeleton width="42%" />
            <Skeleton width="93%" />
            <Skeleton width="87%" />
            <Skeleton variant="rounded" width="65%" height={32} sx={{ mt: 2 }} />
          </div>
        </div>
        <Skeleton width="35%" height={34} sx={{ mt: 2 }} />
        <Skeleton width="82%" />
      </div>
    );
  if (data.data.library_id && catalog)
    return <Navigate replace to={{ pathname: '/titles/' + data.data.library_id + '/', hash }} />;
  return (
    <>
      {catalog && data.error && (
        <Alert severity="warning" action={retry} sx={{ mb: 1 }}>
          Showing saved details. {message(data.error)}
        </Alert>
      )}
      <TitleContent key={path} entry={data.data} path={path} onReload={data.refetch} />
    </>
  );
}
export function TitlePage() {
  const { id } = useParams();
  return <DetailRoute path={'titles/' + encodeURIComponent(id || '')} />;
}
export function CatalogPage() {
  const { provider, kind, key } = useParams();
  return (
    <DetailRoute
      path={'catalog/' + [provider, kind, key].map((p) => encodeURIComponent(p || '')).join('/')}
    />
  );
}
