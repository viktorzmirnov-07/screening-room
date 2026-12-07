import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  IconButton,
  LinearProgress,
  MenuItem,
  Select,
  Skeleton,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from '@mui/material';
import Refresh from '@mui/icons-material/Refresh';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import LiveTvOutlined from '@mui/icons-material/LiveTvOutlined';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import PlaylistPlayRounded from '@mui/icons-material/PlaylistPlayRounded';
import { QuickActions, Poster, RezkaLink, savedEntry } from './Media';
import { useRoom, useApi, request } from './state';
import {
  dateText,
  mediaUrl,
  message,
  safeExternal,
  useTitleAction,
  type Episode,
  type MediaItem,
} from './browseData';
import { releaseEpisodes } from './releaseEpisodes';
import { russianTitle } from './titleLanguage';
import './upcoming.css';

interface Release extends MediaItem {
  date: string;
  type: string;
  types?: string[];
  detail?: string;
  feed?: string;
  episodes?: Episode[];
}
interface Calendar {
  active: boolean;
  through: string;
  data?: { releases: Release[]; through: string; errors?: number | boolean; updated: number };
}
const premiere = (r: Release) => r.type === 'Film' || (r.types || [r.type]).includes('Season premiere');

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function releaseMonths(rows: Release[]) {
  const months = new Map<string, Release[]>();
  for (const row of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const month = row.date.slice(0, 7);
    const group = months.get(month);
    if (group) group.push(row);
    else months.set(month, [row]);
  }
  return [...months];
}
function ReleaseCard({ row }: { row: Release }) {
  const room = useRoom();
  const existing = savedEntry(row, room.entries);
  const media = {
    ...row,
    kind: row.kind || (row.type === 'Film' ? 'movie' : 'tv'),
    library_id: existing?.id || row.id,
    poster: row.poster || existing?.metadata?.poster,
  };
  const path = mediaUrl(media),
    source = safeExternal(row.source);
  const episodes = row.episodes || [],
    numbers = releaseEpisodes(episodes, row);
  const episodeName =
    episodes.length > 1 ? episodes.length + ' episodes' : episodes[0]?.name || row.detail || '';
  const sub = russianTitle(media, existing ? [existing] : []);
  const film = row.type === 'Film',
    season = !film && premiere(row);
  const title = (
    <div className="up-name">
      <strong title={row.title}>{path ? <Link to={path}>{row.title}</Link> : row.title}</strong>
      {sub && (
        <span lang="ru" title={sub}>
          {sub}
        </span>
      )}
    </div>
  );
  const actions = (
    <div className="up-actions">
      <QuickActions item={media} />
      <RezkaLink item={existing || media} />
      {source && (
        <Tooltip title={'Release source · ' + (row.feed || new URL(source).hostname)}>
          <IconButton
            size="small"
            component="a"
            href={source}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={'Open release source · ' + (row.feed || row.title)}
            className="up-source"
          >
            <OpenInNew fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </div>
  );
  return (
    <Card variant="outlined" component="article" className="up-tile">
      <div className="up-cover">
        {path ? (
          <Link to={path} aria-label={'View ' + row.title}>
            <Poster item={media} />
          </Link>
        ) : (
          <Poster item={media} zoomable />
        )}
        <time dateTime={row.date}>
          <CalendarMonthOutlined />
          {dateText(row.date)}
        </time>
      </div>
      <div className="up-tile-copy">
        <span className={'up-type ' + (film ? 'film' : season ? 'season' : 'episode')}>
          {film ? <MovieOutlined /> : season ? <LiveTvOutlined /> : <PlaylistPlayRounded />}
          {film ? 'Movie' : season ? 'Season premiere' : 'Episode'}
        </span>
        {title}
        {!film && (numbers || episodeName) && (
          <div className="up-episode">
            <span>{numbers}</span>
            {episodeName && <small title={episodeName}>{episodeName}</small>}
          </div>
        )}
      </div>
      <div className="up-tile-foot">{actions}</div>
    </Card>
  );
}

function CalendarSkeleton() {
  return (
    <div className="up-placeholders" role="status" aria-label="Loading release calendar">
      <Skeleton width={155} height={28} />
      <div className="up-grid">
        {Array.from({ length: 8 }, (_, i) => (
          <div className="up-placeholder-card" key={i}>
            <Skeleton variant="rounded" className="up-placeholder-cover" />
            <Skeleton width="82%" height={24} />
            <Skeleton width="57%" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function UpcomingPage() {
  const [params, setParams] = useSearchParams();
  const scope = params.get('view') === 'all' ? 'all' : 'library';
  const [typeByScope, setTypeByScope] = useState({ library: '', all: '' });
  const type = typeByScope[scope];
  const api = useApi<Calendar>('calendar?scope=' + scope);
  const action = useTitleAction(),
    result = api.data;
  useEffect(() => {
    if (result?.active) {
      const timer = setTimeout(() => void api.refetch(), 2500);
      return () => clearTimeout(timer);
    }
  }, [result, api.isFetching, api.refetch]);
  const refreshing = !!result?.active || action.busy;
  const initial = !api.error && !result?.data && (api.isFetching || api.isLoading || refreshing);
  const rows = (result?.data?.releases || []).filter((r) => !type || (r.types || [r.type]).includes(type));
  const updated = result?.data?.updated,
    through = result?.data?.through || result?.through;
  return (
    <div className="upcoming-page">
      <div className="page-heading">
        <Typography component="h1" variant="h4">
          Upcoming releases
        </Typography>
        <Button
          variant="outlined"
          startIcon={<Refresh className={refreshing ? 'up-spinning' : ''} />}
          disabled={refreshing}
          onClick={() =>
            void action.run(async () => {
              await request('calendar?scope=' + scope, 'POST');
              await api.refetch();
            })
          }
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>
      <div className="up-toolbar">
        <Tabs
          aria-label="Release feeds"
          value={scope}
          onChange={(_, s) => setParams(s === 'all' ? { view: 'all' } : {})}
        >
          <Tab value="library" label="My Watchlist" />
          <Tab value="all" label="All releases" />
        </Tabs>
        <Select
          size="small"
          displayEmpty
          inputProps={{ 'aria-label': 'Release type' }}
          value={type}
          onChange={(e) => setTypeByScope((prev) => ({ ...prev, [scope]: e.target.value }))}
        >
          {Object.entries({
            '': 'All types',
            Film: 'Films',
            'Season premiere': 'Season premieres',
            Episode: 'Episodes',
          }).map(([k, v]) => (
            <MenuItem value={k} key={k}>
              {v}
            </MenuItem>
          ))}
        </Select>
      </div>
      <div className="up-coverage">
        <span>
          <CalendarMonthOutlined />
          {scope === 'library' ? 'From your library' : 'All releases'} ·{' '}
          {through ? 'Through ' + dateText(through) : 'Next 12 months'}
        </span>
        {!!updated && (
          <small>
            Updated {new Date(updated * 1000).toLocaleDateString('en-GB', { dateStyle: 'medium' })}
          </small>
        )}
      </div>
      {refreshing && !initial && <LinearProgress aria-label="Refreshing release dates" />}
      {(api.error || action.error) && <Alert severity="error">{action.error || message(api.error)}</Alert>}
      {!!result?.data?.errors && (
        <Alert severity="info">Some release providers are unavailable. Saved dates appear below.</Alert>
      )}
      {initial && <CalendarSkeleton />}
      {releaseMonths(rows).map(([month, releases]) => (
        <section key={month} className="up-month">
          <Typography variant="h6" component="h2">
            {monthName.format(new Date(month + '-01T00:00:00Z'))}
          </Typography>
          <div className="up-grid">
            {releases.map((r) => (
              <ReleaseCard key={[r.date, r.id || r.provider, r.key || r.title, r.kind].join('/')} row={r} />
            ))}
          </div>
        </section>
      ))}
      {!rows.length && !initial && !api.error && (
        <Typography className="up-empty" color="text.secondary">
          {refreshing ? 'Checking release dates…' : 'No dated releases in this selection.'}
        </Typography>
      )}
    </div>
  );
}
