import { useState } from 'react';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Card,
  Chip,
  Link,
  Skeleton,
  Stack,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Refresh from '@mui/icons-material/Refresh';
import ArrowBack from '@mui/icons-material/ArrowBack';
import MovieFilterOutlined from '@mui/icons-material/MovieFilterOutlined';
import TheaterComedyOutlined from '@mui/icons-material/TheaterComedyOutlined';
import PersonOutline from '@mui/icons-material/PersonOutline';
import OpenInNew from '@mui/icons-material/OpenInNew';
import { russianTitle } from './titleLanguage';
import './person-page.css';
import './franchise-page.css';
import RouteOutlined from '@mui/icons-material/RouteOutlined';
import CollectionsBookmarkOutlined from '@mui/icons-material/CollectionsBookmarkOutlined';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { Poster, QuickActions } from './Media';
import { request, useApi, useRoom } from './state';
import {
  dateText,
  formats,
  franchiseUrl,
  mediaUrl,
  message,
  safeExternal,
  statuses,
  useTitleAction,
  type Franchise,
  type FranchiseRef,
  type MediaItem,
  type Person,
} from './browseData';

function MediaTitle({ item }: { item: MediaItem }) {
  const path = mediaUrl(item);
  if (path)
    return (
      <Link component={RouterLink} color="inherit" underline="hover" to={path}>
        {item.title}
      </Link>
    );
  const external = safeExternal(item.rezka_source || item.source);
  return external ? (
    <Link color="inherit" href={external} target="_blank" rel="noopener noreferrer">
      {item.title}
    </Link>
  ) : (
    <>{item.title}</>
  );
}
export function ImdbScore({ item }: { item: MediaItem }) {
  const rating = item.imdb;
  if (rating?.score == null) return <>—</>;
  const score = Number(rating.score).toFixed(1),
    source = safeExternal(rating.source);
  return source ? (
    <Link
      href={source}
      target="_blank"
      rel="noopener noreferrer"
      title={Number(rating.votes || 0).toLocaleString('en-GB') + ' votes'}
    >
      {score}
    </Link>
  ) : (
    <>{score}</>
  );
}
function ReleaseNote({ item }: { item: MediaItem }) {
  if (!item.release_update) return null;
  return (
    <Typography variant="caption" component="p" className="browse-release-note">
      {[dateText(item.release_update.date), item.release_update.label].filter(Boolean).join(' · ')}
    </Typography>
  );
}
function CreditCard({
  item,
  step,
  personalOnly = false,
}: {
  item: MediaItem;
  step?: number;
  personalOnly?: boolean;
}) {
  const alias = russianTitle(item, useRoom().entries);
  return (
    <Card component="article" variant="outlined" className="browse-credit-card">
      <div className="browse-credit-art">
        <Poster item={item} zoomable />
        {step && <span className="browse-order-number">{step}</span>}
      </div>
      <div className="browse-credit-copy">
        <Typography component="h3" variant="subtitle2">
          <MediaTitle item={item} />
        </Typography>
        {alias && (
          <Typography
            component="p"
            variant="caption"
            color="text.secondary"
            lang="ru"
            className="credit-localized-title"
          >
            {alias}
          </Typography>
        )}
        <Typography variant="caption" color="text.secondary">
          {[item.year, formats[item.kind], statuses[item.watch_status || '']].filter(Boolean).join(' · ')}
        </Typography>
        {item.role && (
          <Typography variant="body2" className="credit-role">
            {item.role}
          </Typography>
        )}
        {item.note && <Typography variant="body2">{item.note}</Typography>}
        <ReleaseNote item={item} />
      </div>
      <div className="browse-credit-actions">
        {!personalOnly && (
          <Typography variant="caption">
            IMDb <ImdbScore item={item} />
          </Typography>
        )}
        {(!personalOnly || item.my_rating != null) && (
          <Typography variant="caption">
            My rating <strong>{item.my_rating ?? '—'}</strong>
          </Typography>
        )}
        <QuickActions item={item} />
      </div>
    </Card>
  );
}
function creditKey(item: MediaItem) {
  return [
    item.kind,
    item.library_id || item.key || item.tmdb_id || item.source || item.title,
    item.year,
  ].join(':');
}
export function FranchisePreview({
  entry,
  reference,
  director = false,
}: {
  entry: MediaItem;
  reference: FranchiseRef;
  director?: boolean;
}) {
  const apiPath = 'franchises/' + reference.group + '/' + encodeURIComponent(reference.key);
  const result = useApi<Franchise>(apiPath + (!director && entry.id ? '?title_id=' + entry.id : ''));
  const room = useRoom();
  const sameKind = result.data?.parts.filter((part) => part.kind === entry.kind) || [];
  const all = !director && sameKind.length > 1 ? sameKind : result.data?.parts || [];
  const center = director ? 0 : all.findIndex((part) => part.library_id === entry.id);
  const start = Math.max(0, Math.min(center - 2, all.length - 5));
  const url = franchiseUrl(reference);
  return (
    <section className="browse-section franchise-preview">
      <div className="franchise-preview-bar">
        <Typography component="h2" variant="h6">
          <CollectionsBookmarkOutlined aria-hidden="true" />
          {director ? 'Directed by ' : ''}
          {reference.name}
        </Typography>
        <div className="franchise-tools">
          {reference.has_guide && (
            <Button component={RouterLink} to={url + '?view=watch-order'} startIcon={<RouteOutlined />}>
              Watch order
            </Button>
          )}
          <Button component={RouterLink} to={url} endIcon={<ArrowForwardRounded />}>
            {result.data
              ? 'All ' + result.data.parts.length + ' titles'
              : director
                ? 'Director collection'
                : 'Full franchise'}
          </Button>
        </div>
      </div>
      {!director && (entry.franchise_refs || []).length > 1 && (
        <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ my: 1 }}>
          {entry.franchise_refs!.slice(1).map((r) => (
            <Chip
              component={RouterLink}
              size="small"
              clickable
              key={franchiseUrl(r)}
              to={franchiseUrl(r)}
              label={r.name}
            />
          ))}
        </Stack>
      )}
      {result.error ? (
        <Alert severity="warning">{message(result.error)}</Alert>
      ) : !result.data ? (
        <div className="franchise-preview-wait" role="status" aria-label="Loading related titles">
          {[1, 2, 3].map((i) => (
            <Skeleton variant="rounded" key={i} height={35} />
          ))}
        </div>
      ) : (
        <>
          {all.length ? (
            <TableContainer className="franchise-preview-list">
              <Table size="small" aria-label={reference.name}>
                <TableHead>
                  <TableRow>
                    <TableCell>Title</TableCell>
                    <TableCell>Year</TableCell>
                    <TableCell>IMDb</TableCell>
                    <TableCell>My rating</TableCell>
                    <TableCell aria-label="Actions" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {all.slice(start, start + 5).map((item) => {
                    const russian = russianTitle(item, room.entries);
                    return (
                      <TableRow key={creditKey(item)} selected={!!entry.id && item.library_id === entry.id}>
                        <TableCell>
                          <strong>
                            <MediaTitle item={item} />
                          </strong>
                          {russian && (
                            <Typography
                              className="franchise-preview-alias"
                              variant="caption"
                              display="block"
                              lang="ru"
                            >
                              {russian}
                            </Typography>
                          )}
                          <Typography variant="caption" color="text.secondary" display="block">
                            {[formats[item.kind], statuses[item.watch_status || '']]
                              .filter(Boolean)
                              .join(' · ')}
                          </Typography>
                          <ReleaseNote item={item} />
                        </TableCell>
                        <TableCell className="preview-year">{item.year || '—'}</TableCell>
                        <TableCell className="preview-rating">
                          <span>IMDb </span>
                          <ImdbScore item={item} />
                        </TableCell>
                        <TableCell className="preview-rating">
                          <span>My rating </span>
                          {item.my_rating ?? '—'}
                        </TableCell>
                        <TableCell align="right">
                          <QuickActions item={item} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <Typography color="text.secondary" variant="body2">
              No related titles available.
            </Typography>
          )}
          {result.data.partial && (
            <Typography variant="body2" color="text.secondary">
              Some catalog titles are temporarily unavailable.
            </Typography>
          )}
        </>
      )}
    </section>
  );
}
export function FranchisePage() {
  const { group, key } = useParams(),
    [query, setQuery] = useSearchParams(),
    action = useTitleAction();
  const path = 'franchises/' + encodeURIComponent(group || '') + '/' + encodeURIComponent(key || ''),
    result = useApi<Franchise>(path),
    data = result.data;
  if (result.error) return <Alert severity="error">{message(result.error)}</Alert>;
  if (!data)
    return (
      <section className="franchise-page" role="status" aria-label="Loading collection">
        <Skeleton width="min(300px,65%)" height={42} />
        <Skeleton width="min(460px,85%)" height={32} />
        <div className="franchise-poster-grid">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n}>
              <Skeleton variant="rounded" className="franchise-poster-placeholder" />
              <Skeleton width="80%" />
            </div>
          ))}
        </div>
      </section>
    );
  const guide = data.guide,
    order = !!guide && query.get('view') === 'watch-order',
    releaseOrder = query.get('order') === 'release',
    kind = query.get('type') || '';
  const entries = data.parts.filter((p) => !kind || (kind === 'movie' ? p.kind !== 'tv' : p.kind === 'tv'));
  const orderSections =
    order && !releaseOrder
      ? guide!.sections
      : order
        ? [
            {
              label: 'Order by first release',
              items: [...data.parts]
                .sort(
                  (a, b) =>
                    (a.release_date || (a.year ? a.year + '-12-31' : '9999')).localeCompare(
                      b.release_date || (b.year ? b.year + '-12-31' : '9999')
                    ) || a.title.localeCompare(b.title)
                )
                .map((p) => ({
                  ...p,
                  note: dateText(p.release_date) || String(p.year || 'Release date unconfirmed'),
                })),
            },
          ]
        : [];
  return (
    <section className="franchise-page">
      <Button component={RouterLink} to="/library/" startIcon={<ArrowBack />}>
        Library
      </Button>
      <header className="franchise-heading">
        <div>
          <Typography variant="h4" component="h1">
            {data.name}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {data.parts.length} titles
            {data.parts.some((p) => p.library_id && p.watch_status !== 'watchlist') &&
              ' · ' +
                data.parts.filter((p) => p.library_id && p.watch_status !== 'watchlist').length +
                ' in your library'}
          </Typography>
        </div>
        <div className="franchise-tools">
          {safeExternal(data.source) && (
            <Button
              href={safeExternal(data.source)!}
              endIcon={<OpenInNew />}
              target="_blank"
              rel="noopener noreferrer"
            >
              {data.source_label || (group === 'director' ? 'TMDB profile' : 'TMDB collection')}
            </Button>
          )}
          <Button
            disabled={action.busy}
            startIcon={<Refresh />}
            onClick={() =>
              void action.run(async () => {
                await request(path + '?refresh=1');
                await result.refetch();
              })
            }
          >
            {group === 'director' ? 'Refresh collection' : 'Refresh franchise'}
          </Button>
        </div>
      </header>
      {action.error && <Alert severity="error">{action.error}</Alert>}
      {guide && (
        <Tabs
          aria-label="Franchise view"
          value={order ? 'guide' : 'titles'}
          onChange={(_, v) => setQuery(v === 'guide' ? { view: 'watch-order' } : {})}
        >
          <Tab
            value="titles"
            icon={<CollectionsBookmarkOutlined fontSize="small" />}
            iconPosition="start"
            label="Titles"
          />
          <Tab
            value="guide"
            icon={<RouteOutlined fontSize="small" />}
            iconPosition="start"
            label="Watch order"
          />
        </Tabs>
      )}
      {!!data.related_groups?.length && (
        <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ my: 1 }}>
          {data.related_groups.map((g) => (
            <Chip
              size="small"
              variant="outlined"
              component={RouterLink}
              clickable
              key={g.key}
              to={franchiseUrl({ ...g, group: g.group || 'universe' })}
              label={g.name}
            />
          ))}
        </Stack>
      )}
      {order && guide ? (
        <>
          <div className="franchise-guide-controls">
            <Typography variant="body2" color="text.secondary">
              {guide.intro}
            </Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              aria-label="Watch order"
              value={releaseOrder ? 'release' : 'story'}
              onChange={(_, v) =>
                v &&
                setQuery(
                  v === 'release' ? { view: 'watch-order', order: 'release' } : { view: 'watch-order' }
                )
              }
            >
              <ToggleButton value="story">{guide.mode}</ToggleButton>
              <ToggleButton value="release">Release order</ToggleButton>
            </ToggleButtonGroup>
          </div>
          {orderSections.map((s, sectionIndex) => {
            const first =
              1 +
              orderSections.slice(0, sectionIndex).reduce((total, prior) => total + prior.items.length, 0);
            return (
              <section key={s.label}>
                <Typography component="h2" variant="h6" sx={{ my: 1 }}>
                  {s.label}
                </Typography>
                <ol className="franchise-poster-grid browse-order-list" start={first}>
                  {s.items.map((p, i) => (
                    <li key={creditKey(p) + ':' + i}>
                      <CreditCard item={p} step={first + i} />
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
          {guide.source && safeExternal(guide.source[1]) && (
            <Link href={guide.source[1]} target="_blank" rel="noopener noreferrer">
              {guide.source[0]}
            </Link>
          )}
        </>
      ) : (
        <>
          {data.summary && <Typography sx={{ my: 1 }}>{data.summary}</Typography>}
          <div className="franchise-type-filter">
            <ToggleButtonGroup
              size="small"
              exclusive
              value={kind}
              aria-label="Title format"
              onChange={(_, v) => v !== null && setQuery(v ? { type: v } : {})}
            >
              <ToggleButton value="">All titles</ToggleButton>
              <ToggleButton value="tv">TV series</ToggleButton>
              <ToggleButton value="movie">Movies</ToggleButton>
            </ToggleButtonGroup>
            {kind && (
              <Typography variant="caption" color="text.secondary">
                {entries.length} {entries.length === 1 ? 'title' : 'titles'}
              </Typography>
            )}
          </div>
          {entries.length ? (
            <div className="franchise-poster-grid">
              {entries.map((p) => (
                <CreditCard key={creditKey(p)} item={p} />
              ))}
            </div>
          ) : (
            <Alert severity="info">No titles in this selection.</Alert>
          )}
        </>
      )}
      {data.partial && <Alert severity="info">Some catalog titles are temporarily unavailable.</Alert>}
    </section>
  );
}
function CreditSection({ title, items, order }: { title: string; items: MediaItem[]; order?: string }) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const id = title === 'Directed' ? 'directed-credits' : 'acting-credits';
  const Icon = title === 'Directed' ? MovieFilterOutlined : TheaterComedyOutlined;
  return (
    <section className="person-credits" aria-labelledby={id}>
      <div className="person-credits-heading">
        <Typography id={id} variant="h6" component="h2">
          <Icon fontSize="small" aria-hidden="true" />
          {title}
        </Typography>
        <Chip size="small" label={items.length} aria-label={items.length + ' titles'} />
        {order && (
          <Typography variant="caption" color="text.secondary">
            {order}
          </Typography>
        )}
      </div>
      <div className="browse-grid">
        {(expanded ? items : items.slice(0, 8)).map((p) => (
          <CreditCard key={creditKey(p)} item={p} personalOnly />
        ))}
      </div>
      {items.length > 8 && (
        <Button
          size="small"
          aria-expanded={expanded}
          className="person-more"
          endIcon={<ExpandMore sx={{ transform: expanded ? 'rotate(180deg)' : undefined }} />}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer' : 'Show ' + (items.length - 8) + ' more'}
        </Button>
      )}
    </section>
  );
}
export function PersonPage() {
  const { provider, key } = useParams(),
    path = 'people/' + encodeURIComponent(provider || '') + '/' + encodeURIComponent(key || ''),
    result = useApi<Person>(path),
    action = useTitleAction(),
    data = result.data;
  if (result.error) return <Alert severity="error">{message(result.error)}</Alert>;
  if (!data)
    return (
      <div
        role="status"
        aria-label="Loading profile and credits"
        className="person-page person-loading"
        aria-busy="true"
      >
        <div className="person-header">
          <Skeleton variant="rounded" className="person-portrait" />
          <div>
            <Skeleton width="35%" height={20} />
            <Skeleton width="75%" height={48} />
            <Skeleton width="48%" height={24} />
          </div>
        </div>
        <Skeleton width="10rem" height={32} />
        <div className="browse-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} variant="rounded" className="person-poster-skeleton" />
          ))}
        </div>
      </div>
    );
  const cast = data.acting.filter((c) => !c.appearance),
    appearances = data.acting.filter((c) => c.appearance);
  return (
    <article key={path} className="person-page">
      <Button component={RouterLink} to="/library/" startIcon={<ArrowBack />} className="person-back">
        Library
      </Button>
      <header className="person-header">
        <div className="person-portrait">
          {data.photo ? (
            <Poster
              item={{
                title: data.name,
                kind: 'other',
                poster: data.photo,
                poster_original: data.photo_original,
              }}
              zoomable
            />
          ) : (
            <PersonOutline aria-label={'No photo for ' + data.name} />
          )}
        </div>
        <div className="person-heading">
          {data.department && <Chip size="small" label={data.department} className="person-department" />}
          <Typography variant="h4" component="h1">
            {data.name}
          </Typography>
          {(data.birth || data.birthplace || data.death) && (
            <Typography variant="body2" color="text.secondary">
              {[
                data.birth && 'Born ' + dateText(data.birth),
                data.birthplace,
                data.death && 'Died ' + dateText(data.death),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Typography>
          )}
        </div>
        <Stack direction="row" flexWrap="wrap" gap={0.6} className="person-actions">
          {safeExternal(data.source) && (
            <Button
              startIcon={<OpenInNew />}
              href={safeExternal(data.source)!}
              target="_blank"
              rel="noopener noreferrer"
            >
              {provider === 'tmdb' ? 'TMDB' : 'TVmaze'}
            </Button>
          )}
          <Button
            startIcon={<Refresh />}
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await request(path + '?refresh=1');
                await result.refetch();
              })
            }
          >
            {action.busy ? 'Refreshing…' : 'Refresh profile'}
          </Button>
          {provider === 'tmdb' && data.directing.some((c) => c.kind === 'movie') && (
            <Button
              variant="outlined"
              startIcon={<MovieFilterOutlined />}
              component={RouterLink}
              to={'/franchises/director/' + key + '/'}
            >
              Director collection
            </Button>
          )}
        </Stack>
      </header>
      {action.error && <Alert severity="error">{action.error}</Alert>}
      {data.summary &&
        (data.summary.length > 420 ? (
          <Accordion disableGutters className="person-biography">
            <AccordionSummary expandIcon={<ExpandMore />}>Biography</AccordionSummary>
            <AccordionDetails>{data.summary}</AccordionDetails>
          </Accordion>
        ) : (
          <Typography component="p" variant="body2" className="person-bio-text">
            {data.summary}
          </Typography>
        ))}
      <CreditSection key={path + 'director'} title="Directed" items={data.directing} />
      <CreditSection
        key={path + 'actor'}
        title="Acting credits"
        items={cast}
        order={cast.some((c) => Number.isFinite(c.popularity)) ? 'Most popular first' : undefined}
      />
      {!!appearances.length && (
        <Accordion
          slotProps={{ transition: { unmountOnExit: true } }}
          disableGutters
          className="person-appearances"
        >
          <AccordionSummary expandIcon={<ExpandMore />}>Appearances · {appearances.length}</AccordionSummary>
          <AccordionDetails>
            <div className="browse-grid">
              {appearances.map((p) => (
                <CreditCard item={p} personalOnly key={creditKey(p)} />
              ))}
            </div>
          </AccordionDetails>
        </Accordion>
      )}
      {!data.acting.length && !data.directing.length && (
        <Alert severity="info">No titles are listed for this person.</Alert>
      )}
    </article>
  );
}
