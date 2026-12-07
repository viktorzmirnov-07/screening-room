import { useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  CardActionArea,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  LinearProgress,
  Stack,
  Tab,
  Tabs,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import AutoAwesome from '@mui/icons-material/AutoAwesome';
import ArrowForward from '@mui/icons-material/ArrowForward';
import EmojiEventsOutlined from '@mui/icons-material/EmojiEventsOutlined';
import { Poster, QuickActions, RezkaLink } from './Media';
import {
  display,
  formats,
  dateText,
  episodeText,
  mediaUrl,
  message,
  useTitleAction,
  type MediaItem,
} from './browseData';
import { request, refreshRoom, useApi, useRoom } from './state';
import Skeleton from '@mui/material/Skeleton';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import LiveTvOutlined from '@mui/icons-material/LiveTvOutlined';
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined';
import { russianTitle } from './titleLanguage';
import './picks.css';
import './rating-page.css';
import './tournament-page.css';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import RestartAlt from '@mui/icons-material/RestartAlt';

const modes = { rate: 'Rate titles', tournament: 'Tournament', recommendations: 'AI picks' } as const;
type Mode = keyof typeof modes;
function Heading({ mode }: { mode: Mode }) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1}
      alignItems={{ sm: 'center' }}
      justifyContent="space-between"
      mb={2}
    >
      <Typography variant="h4" component="h1">
        {modes[mode]}
      </Typography>
      <Tabs
        value={mode}
        aria-label="My taste modes"
        variant="scrollable"
        sx={{ minHeight: 38, '& .MuiTab-root': { minHeight: 38, py: 0.75 } }}
      >
        {(Object.keys(modes) as Mode[]).map((key) => (
          <Tab key={key} value={key} component={Link} to={'/taste/' + key + '/'} label={modes[key]} />
        ))}
      </Tabs>
    </Stack>
  );
}
type Pool = 'all' | 'movie' | 'tv';
const pools: Record<Pool, string> = { all: 'All titles', movie: 'Movies', tv: 'TV series' };
function PoolSelect({
  scope,
  change,
  disabled = false,
}: {
  scope: Pool;
  change: (value: Pool) => void;
  disabled?: boolean;
}) {
  return (
    <ToggleButtonGroup
      size="small"
      aria-label="Title format"
      value={scope}
      exclusive
      disabled={disabled}
      onChange={(_, v: Pool | null) => v && change(v)}
    >
      {(Object.entries(pools) as [Pool, string][]).map(([key, label]) => (
        <ToggleButton key={key} value={key}>
          {label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
function Tools({ item, onRemove }: { item: MediaItem; onRemove: (item: MediaItem) => void }) {
  return (
    <Stack component="span" direction="row" alignItems="center">
      <RezkaLink item={item} />
      <Tooltip title="Remove title">
        <IconButton size="small" aria-label={'Remove ' + display(item)} onClick={() => onRemove(item)}>
          <DeleteOutline fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}
function TasteRemoval({ item, close }: { item: MediaItem | null; close: () => void }) {
  const action = useTitleAction();
  const remove = (fromLibrary: boolean) =>
    void action.run(async () => {
      if (!item?.id) return;
      if (fromLibrary) await request('titles/' + item.id, 'DELETE');
      else await request('titles/' + item.id + '/taste', 'PATCH', { excluded: true });
      await refreshRoom();
      close();
    });
  return (
    <Dialog open={!!item} onClose={() => !action.busy && close()}>
      <DialogTitle>Remove {item && display(item)}?</DialogTitle>
      <DialogContent>
        <DialogContentText>
          Remove from My taste to exclude this title from your ratings queue, tournaments and recommendations.
          Delete from Library also removes its viewing history.
        </DialogContentText>
        {action.error && <Alert severity="error">{action.error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        <Button onClick={close} disabled={action.busy}>
          Cancel
        </Button>
        <Button color="error" onClick={() => remove(true)} disabled={action.busy}>
          Delete from Library
        </Button>
        <Button variant="contained" onClick={() => remove(false)} disabled={action.busy}>
          Remove from My taste
        </Button>
      </DialogActions>
    </Dialog>
  );
}
const queueKey = 'screening.ratingQueue.v1';
function readQueue(): { scope: Pool; skipped: number[] } {
  try {
    const data = JSON.parse(localStorage.getItem(queueKey) || '{}');
    return {
      scope: Object.hasOwn(pools, data.scope) ? data.scope : 'all',
      skipped: Array.isArray(data.skipped) ? data.skipped.filter(Number.isInteger) : [],
    };
  } catch {
    return { scope: 'all', skipped: [] };
  }
}
export function TastePage() {
  return <Navigate to="/taste/rate/" replace />;
}
const ratingLevels = [
  { through: 6, label: 'Steer away', tone: 'lower' },
  { through: 7, label: 'Neutral', tone: 'neutral' },
  { through: 8, label: 'Positive', tone: 'positive' },
  { through: 9, label: 'Strong favorite', tone: 'favorite' },
  { through: 10, label: 'Standout', tone: 'standout' },
] as const;

function ScorePicker({ busy, rate }: { busy: boolean; rate: (score: number) => void }) {
  const [tabScore, setTabScore] = useState(7);
  const controls = useRef<(HTMLButtonElement | null)[]>([]);
  function moveFocus(key: string, current: number) {
    switch (key) {
      case 'Home':
        return 1;
      case 'End':
        return 10;
      case 'ArrowLeft':
        return Math.max(1, current - 1);
      case 'ArrowRight':
        return Math.min(10, current + 1);
      default:
        return null;
    }
  }
  return (
    <div className="rate-score-row" role="toolbar" aria-label="Rate this title out of ten">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((score) => {
        const level = ratingLevels.find((level) => score <= level.through)!;
        return (
          <Tooltip key={score} title={level.label}>
            <Button
              className={'rate-score score-' + level.tone}
              variant="outlined"
              tabIndex={score === tabScore ? 0 : -1}
              ref={(node) => {
                controls.current[score] = node;
              }}
              aria-label={'Rate ' + score + ' out of 10'}
              aria-description={level.label}
              aria-disabled={busy}
              onFocus={() => setTabScore(score)}
              onKeyDown={(e) => {
                const target = moveFocus(e.key, score);
                if (target !== null) {
                  e.preventDefault();
                  controls.current[target]?.focus();
                }
              }}
              onClick={() => {
                if (!busy) rate(score);
              }}
            >
              {score}
            </Button>
          </Tooltip>
        );
      })}
    </div>
  );
}

export function RatePage() {
  const room = useRoom(),
    action = useTitleAction();
  const [prefs, setPrefs] = useState(readQueue);
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<MediaItem | null>(null);
  const update = (next: typeof prefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(queueKey, JSON.stringify(next));
    } catch {
      /* Browser storage is optional. */
    }
  };
  const eligible = room.entries.filter(
    (e) =>
      (e.kind === 'tv' || e.kind === 'movie') &&
      e.status !== 'watchlist' &&
      !e.taste_excluded &&
      (prefs.scope === 'all' || e.kind === prefs.scope)
  );
  const unrated = eligible.filter((e) => e.rating == null);
  const remaining = unrated.filter((e) => !prefs.skipped.includes(e.id!));
  const deferred = unrated.length - remaining.length,
    rated = eligible.length - unrated.length;
  const item = remaining[0],
    alias = item && russianTitle(item);
  const FormatIcon = item?.kind === 'tv' ? LiveTvOutlined : MovieOutlined;
  function skip() {
    if (action.busy || !item) return;
    update({ ...prefs, skipped: [...prefs.skipped, item.id!] });
    setNotice(display(item) + ' skipped.');
  }
  function rate(score: number) {
    if (!item) return;
    void action.run(async () => {
      await request('titles/' + item.id, 'PATCH', { rating: score });
      await refreshRoom();
      setNotice(display(item) + ' rated ' + score + '/10.');
    });
  }
  return (
    <>
      <Heading mode="rate" />
      <section className="rating-queue" aria-label="Rating queue">
        <div className="rate-overview">
          <PoolSelect
            scope={prefs.scope}
            disabled={action.busy}
            change={(scope) => {
              update({ ...prefs, scope });
              setNotice('');
            }}
          />
          <div className="rate-progress">
            <Typography variant="caption">
              <strong>{rated}</strong> of {eligible.length} rated
              {deferred > 0 && ' · ' + deferred + ' skipped'}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={eligible.length ? (100 * rated) / eligible.length : 0}
              aria-label="Rating progress"
              aria-valuetext={rated + ' of ' + eligible.length + ' rated'}
            />
          </div>
        </div>
        {item ? (
          <Card className="rate-title-card" component="article" variant="outlined" aria-busy={action.busy}>
            <Link
              className="rate-poster"
              to={'/titles/' + item.id + '/'}
              aria-label={'View ' + display(item)}
            >
              <Poster item={item} />
            </Link>
            <div key={item.id} className="rate-description">
              <div className="rate-topline">
                <span className="rate-format">
                  <FormatIcon fontSize="inherit" />
                  {formats[item.kind]}
                  {item.year && ' · ' + item.year}
                </span>
                <Tools item={item} onRemove={setRemoving} />
              </div>
              <Typography component="h2" variant="h5">
                <Link to={'/titles/' + item.id + '/'}>{display(item)}</Link>
              </Typography>
              {alias && (
                <Typography lang="ru" variant="body2" color="text.secondary">
                  {alias}
                </Typography>
              )}
              {!!item.metadata?.genres?.length && (
                <Typography variant="body2">{item.metadata.genres.join(' · ')}</Typography>
              )}
              <div className="rate-history">
                {item.watched_on && (
                  <span>
                    <CalendarTodayOutlined />
                    {dateText(item.watched_on)}
                    <span className="rate-sr-only"> last watched</span>
                  </span>
                )}
                {item.kind === 'tv' && item.episode != null && (
                  <span>{episodeText(item.season, item.episode)}</span>
                )}
              </div>
            </div>
            <div className="rate-vote">
              <div className="rate-vote-head">
                <Typography component="h3" variant="subtitle2">
                  My rating
                </Typography>
                <Button size="small" endIcon={<ArrowForward />} aria-disabled={action.busy} onClick={skip}>
                  Skip
                </Button>
              </div>
              <ScorePicker rate={rate} busy={action.busy || !!removing} />
            </div>
            {action.busy && <LinearProgress className="rate-saving" aria-label="Saving rating" />}
          </Card>
        ) : (
          <Card variant="outlined" className="rate-complete">
            <Typography variant="h6" component="h2">
              {!eligible.length
                ? 'No viewed titles in this selection.'
                : deferred
                  ? 'Only skipped titles are left.'
                  : 'Every title in this selection has a rating.'}
            </Typography>
            {deferred > 0 && (
              <Button
                variant="outlined"
                onClick={() => {
                  const ids = new Set(eligible.map((e) => e.id));
                  update({ ...prefs, skipped: prefs.skipped.filter((id) => !ids.has(id)) });
                  setNotice('');
                }}
              >
                Revisit skipped titles
              </Button>
            )}
          </Card>
        )}
        {action.error && <Alert severity="error">{action.error}</Alert>}
        <Typography className="rate-notice" role="status" variant="body2" color="text.secondary">
          {notice}
        </Typography>
        {removing && <TasteRemoval item={removing} close={() => setRemoving(null)} />}
      </section>
    </>
  );
}

interface Match {
  key: string;
  pair: (number | null)[];
  winner: number | null;
  vacant: boolean[];
  bye: boolean;
}
interface Game {
  id: string;
  entrants: MediaItem[];
  rounds: Match[][];
  revision: number;
  picked: number;
  champion: number | null;
}
interface Bracket {
  scope: Pool;
  eligible?: number;
  game: Game | null;
}
const roundName = (count: number, n: number) =>
  ({ 1: 'Final', 2: 'Semifinals', 4: 'Quarterfinals' })[count] || 'Round ' + (n + 1);
function TournamentSkeleton() {
  return (
    <div className="tourney-skeleton" role="status" aria-label="Loading tournament">
      <Skeleton width={210} height={30} />
      <div className="tourney-duel">
        {[0, 1].map((n) => (
          <Card key={n} variant="outlined" className="tourney-loading-card">
            <Skeleton variant="rounded" width={74} height={100} />
            <div>
              <Skeleton width="47%" />
              <Skeleton width="84%" height={32} />
              <Skeleton width="62%" />
            </div>
          </Card>
        ))}
      </div>
      <Skeleton width={150} height={32} />
      <Skeleton variant="rounded" height={62} />
    </div>
  );
}

export function TournamentPage() {
  const room = useRoom();
  const [params, setParams] = useSearchParams();
  const raw = params.get('scope');
  const scope: Pool = raw === 'all' || raw === 'movie' ? raw : 'tv';
  const query = useApi<Bracket>('tournament?scope=' + scope);
  const action = useTitleAction();
  const [chosen, setChosen] = useState('');
  const [reviewRound, setReviewRound] = useState<number | null>(null);
  const [voting, setVoting] = useState<number | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [removing, setRemoving] = useState<MediaItem | null>(null);
  const duelRef = useRef<HTMLHeadingElement>(null);
  const game = query.data?.game;
  const eligible = query.data?.eligible ?? 0;
  const available =
    game?.rounds.flat().filter((m) => m.winner === null && m.pair.every((id) => id !== null)) || [];
  const match = available.find((m) => m.key === chosen) || available[0];
  const liveRound = match ? Number(match.key.split('-')[0]) : Math.max(0, (game?.rounds.length ?? 1) - 1);
  const selectedRound = game?.rounds[reviewRound ?? liveRound] ? (reviewRound ?? liveRound) : liveRound;
  const lookup = new Map(room.entries.map((e) => [e.id, e]));
  const entrants = new Map(game?.entrants.map((e) => [e.id, lookup.get(e.id) || e]));
  const rounds = game?.rounds ?? [];
  const possible = game ? Math.max(0, game.entrants.length - 1) : 0;
  const focusDuel = () => requestAnimationFrame(() => duelRef.current?.focus({ preventScroll: true }));
  function selectMatch(item: Match) {
    setChosen(item.key);
    setReviewRound(null);
    duelRef.current?.scrollIntoView({ block: 'nearest' });
    focusDuel();
  }
  function update(start: boolean, winner?: number) {
    void action.run(async () => {
      setRestarting(false);
      setVoting(winner ?? null);
      const body = start
        ? {
            scope,
            game: crypto.randomUUID().replaceAll('-', ''),
            previous: game?.id ?? null,
            revision: game?.revision ?? null,
          }
        : { scope, game: game?.id, match: match.key, pair: match.pair, winner };
      try {
        await request('tournament/' + (start ? 'start' : 'pick'), 'POST', body);
        setChosen('');
        setReviewRound(null);
      } finally {
        await query.refetch();
        setVoting(null);
        focusDuel();
      }
    });
  }
  function contender(id: number, champion = false) {
    const entry = entrants.get(id);
    if (!entry) return null;
    const localized = russianTitle(entry);
    const KindIcon = entry.kind === 'tv' ? LiveTvOutlined : MovieOutlined;
    const content = (
      <>
        <span className="tourney-poster">
          <Poster item={entry} />
        </span>
        <span className="tourney-contender-copy">
          <span className="tourney-format">
            <KindIcon />
            {[formats[entry.kind], entry.year].filter(Boolean).join(' · ')}
          </span>
          <strong>{display(entry)}</strong>
          {localized && <small lang="ru">{localized}</small>}
          {!champion && (
            <span className="tourney-vote-hint">
              {voting === id ? (
                <>
                  <CheckCircleOutline />
                  Saving pick
                </>
              ) : (
                <>
                  Choose <ArrowForward />
                </>
              )}
            </span>
          )}
        </span>
      </>
    );
    return (
      <Card
        key={id}
        variant="outlined"
        className={
          'tourney-contender' + (champion ? ' is-champion' : '') + (voting === id ? ' is-picked' : '')
        }
      >
        {champion ? (
          <div className="tourney-competitor">{content}</div>
        ) : (
          <CardActionArea
            className="tourney-competitor"
            aria-label={'Choose ' + display(entry)}
            disabled={action.busy}
            onClick={() => update(false, id)}
          >
            {content}
          </CardActionArea>
        )}
        <div className="tourney-tools">
          <Button
            component={Link}
            to={'/titles/' + id + '/'}
            aria-label={'Title details for ' + display(entry)}
          >
            Title details
          </Button>
          <Tools item={entry} onRemove={setRemoving} />
        </div>
      </Card>
    );
  }
  return (
    <section className="tourney-page">
      <Heading mode="tournament" />
      <div className="tourney-toolbar">
        <PoolSelect
          scope={scope}
          disabled={action.busy}
          change={(v) => {
            setParams(v === 'tv' ? {} : { scope: v });
            setChosen('');
            setReviewRound(null);
          }}
        />
        {game && (
          <div className="tourney-progress">
            <div>
              <span>{game.entrants.length} titles</span>
              <span>
                {game.picked} of {possible} picks
              </span>
              <LinearProgress
                variant="determinate"
                value={possible ? Math.min(100, (game.picked * 100) / possible) : 100}
                aria-label="Tournament progress"
                aria-valuetext={game.picked + ' of ' + possible + ' picks'}
              />
            </div>
            <Button startIcon={<RestartAlt />} disabled={action.busy} onClick={() => setRestarting(true)}>
              New bracket
            </Button>
          </div>
        )}
      </div>
      {!query.data && !query.error && <TournamentSkeleton />}
      {(action.error || query.error) && (
        <Alert severity="error">{action.error || message(query.error)}</Alert>
      )}
      {query.data &&
        (!game ? (
          <Card variant="outlined" className="tourney-start">
            <EmojiEventsOutlined />
            <div>
              <Typography variant="h6">{eligible} eligible titles</Typography>
              <Typography variant="body2" color="text.secondary">
                {eligible < 2
                  ? 'Log at least two titles in this pool to start.'
                  : 'Choose a favorite in each matchup until one champion remains.'}
              </Typography>
            </div>
            <Button variant="contained" disabled={eligible < 2 || action.busy} onClick={() => update(true)}>
              Start tournament
            </Button>
          </Card>
        ) : (
          <>
            <div className="tourney-duel-heading" aria-live="polite" aria-atomic="true">
              <Typography variant="h6" component="h2" ref={duelRef} tabIndex={-1}>
                {game.champion ? (
                  <>
                    <EmojiEventsOutlined />
                    Tournament champion
                  </>
                ) : (
                  'Pick your favorite'
                )}
              </Typography>
              {match && (
                <span>
                  {roundName(rounds[liveRound].length, liveRound)} · Match{' '}
                  {Number(match.key.split('-')[1]) + 1}
                </span>
              )}
            </div>
            <div className={'tourney-duel' + (game.champion ? ' is-settled' : '')} aria-busy={action.busy}>
              {game.champion ? contender(game.champion, true) : match?.pair.map((id) => contender(id!))}
            </div>
            <section className="tourney-bracket" aria-label="Tournament bracket">
              <div className="tourney-bracket-heading">
                <Typography variant="h6" component="h2">
                  Bracket
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {rounds.length} rounds
                </Typography>
              </div>
              <Tabs
                value={selectedRound}
                variant="scrollable"
                scrollButtons="auto"
                allowScrollButtonsMobile
                aria-label="Bracket rounds"
                onChange={(_, v: number) => setReviewRound(v)}
              >
                {rounds.map((r, i) => (
                  <Tab
                    key={i}
                    id={'tourney-tab-' + i}
                    aria-controls="tourney-round"
                    value={i}
                    label={roundName(r.length, i)}
                  />
                ))}
              </Tabs>
              <div
                id="tourney-round"
                role="tabpanel"
                aria-labelledby={'tourney-tab-' + selectedRound}
                className="tourney-round"
              >
                {rounds[selectedRound]?.map((m, i) => {
                  const ready = m.winner === null && m.pair.every((id) => id !== null),
                    current = m.key === match?.key;
                  return (
                    <Card
                      variant="outlined"
                      key={m.key}
                      className={'tourney-match' + (current ? ' is-current' : '')}
                    >
                      <div className="tourney-match-head">
                        <strong>Match {i + 1}</strong>
                        {current ? (
                          <span>Current matchup</span>
                        ) : ready ? (
                          <Button
                            size="small"
                            disabled={action.busy}
                            aria-label={'Choose a winner for match ' + (i + 1)}
                            onClick={() => selectMatch(m)}
                          >
                            Choose winner
                          </Button>
                        ) : null}
                      </div>
                      {m.pair.map((id, j) => {
                        const entry = id != null ? entrants.get(id) : null;
                        const won = m.winner !== null && m.winner === id;
                        return (
                          <div key={j} className={'tourney-seed' + (won ? ' has-won' : '')}>
                            <div className="tourney-seed-name">
                              {won && (
                                <Tooltip title={m.bye ? 'Advanced by bye' : 'Round winner'}>
                                  <CheckCircleOutline
                                    fontSize="small"
                                    aria-label={m.bye ? 'Advanced by bye' : 'Round winner'}
                                  />
                                </Tooltip>
                              )}
                              {entry ? (
                                <Link to={'/titles/' + id + '/'}>{display(entry)}</Link>
                              ) : (
                                <span>{m.vacant[j] ? 'Bye' : 'To be decided'}</span>
                              )}
                            </div>
                            {entry && <Tools item={entry} onRemove={setRemoving} />}
                          </div>
                        );
                      })}
                    </Card>
                  );
                })}
              </div>
            </section>
          </>
        ))}
      <Dialog open={restarting} onClose={() => setRestarting(false)} aria-labelledby="restart-tournament">
        <DialogTitle id="restart-tournament">Start a new bracket?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This replaces the current {pools[scope].toLowerCase()} bracket and its picks.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => setRestarting(false)}>
            Cancel
          </Button>
          <Button onClick={() => update(true)} variant="contained">
            Start new bracket
          </Button>
        </DialogActions>
      </Dialog>
      {removing && <TasteRemoval item={removing} close={() => setRemoving(null)} />}
    </section>
  );
}
interface Pick extends MediaItem {
  reason?: string;
  basis: { id: number; title: string }[];
  dismiss_key: string;
  picked_at: number | null;
}
interface Recommendations {
  items: Pick[];
  history_count: number;
  updated: number | null;
}
const pendingKey = 'screening.recommendation-request';
const pickDateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });
function pickKey(item: Pick) {
  const key = item.tmdb_id || (item.provider === 'tmdb' && item.key);
  return key ? item.kind + ':' + key : '';
}

// The server limits this lookup to the user's archive. Key the RTK cache by its visible catalog IDs.
function archiveVersion(picks: Pick[]) {
  let hash = 2166136261;
  const keys = [...new Set(picks.map(pickKey).filter(Boolean))].sort();
  for (const c of keys.join('|')) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return keys.length ? (hash >>> 0).toString(36) : '';
}
function PickSkeletons() {
  return (
    <div role="status" aria-label="Loading recommendations" className="pick-grid">
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} variant="outlined" className="pick-card pick-skeleton">
          <Skeleton variant="rounded" className="pick-cover" />
          <div className="pick-info">
            <Skeleton width="38%" />
            <Skeleton width="86%" height={32} />
            <Skeleton width="62%" />
          </div>
          <div className="pick-summary">
            <Skeleton />
            <Skeleton width="74%" />
          </div>
        </Card>
      ))}
    </div>
  );
}
export function PicksPage() {
  const query = useApi<Recommendations>('recommendations'),
    room = useRoom(),
    action = useTitleAction();
  const [notice, setNotice] = useState(''),
    [removing, setRemoving] = useState<MediaItem | null>(null);
  const [dismissTarget, setDismissTarget] = useState<Pick | null>(null);
  const requestId = useRef('');
  const version = archiveVersion(query.data?.items || []);
  const translations = useApi<Record<string, string>>(
    version ? 'recommendations/russian-titles?archive=' + version : null
  );
  const groups = new Map<string, Pick[]>();
  for (const pick of query.data?.items ?? []) {
    const day = pick.picked_at == null ? 'Earlier picks' : pickDateFormat.format(pick.picked_at * 1000);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(pick);
  }
  const generate = () =>
    void action.run(async () => {
      if (!requestId.current) {
        try {
          requestId.current = sessionStorage.getItem(pendingKey) || '';
        } catch {}
      }
      requestId.current ||= crypto.randomUUID();
      try {
        sessionStorage.setItem(pendingKey, requestId.current);
      } catch {}
      setNotice('Finding titles and checking your library…');
      try {
        const updated = await request<Recommendations>('recommendations', 'POST', {
          request_id: requestId.current,
        });
        requestId.current = '';
        try {
          sessionStorage.removeItem(pendingKey);
        } catch {}
        const known = new Set(query.data?.items.map((p) => p.dismiss_key));
        const added = updated.items.filter((p) => !known.has(p.dismiss_key)).length;
        await query.refetch();
        setNotice(added ? added + ' new picks added.' : 'Your picks are up to date.');
      } catch (err) {
        setNotice('');
        throw err;
      }
    });
  const dismiss = (pick: Pick) =>
    void action.run(async () => {
      await request('recommendations/dismiss', 'POST', pick);
      setDismissTarget(null);
      await query.refetch();
      setNotice(pick.title + ' removed from recommendations.');
    });
  return (
    <section className="picks-page">
      <Heading mode="recommendations" />
      <div className="picks-toolbar">
        <Typography variant="body2" color="text.secondary">
          Recommendations use your watch history and personal ratings. Your 10s carry the most weight.
        </Typography>
        {room.openai ? (
          <Button
            variant="contained"
            startIcon={<AutoAwesome />}
            disabled={action.busy || !query.data?.history_count}
            onClick={generate}
          >
            {query.data?.updated ? 'Find more picks' : 'Generate picks'}
          </Button>
        ) : (
          <Button variant="outlined" component={Link} to="/settings/">
            Connect OpenAI
          </Button>
        )}
      </div>
      {(query.error || action.error) && (
        <Alert severity="error" sx={{ mb: 1 }}>
          {action.error || message(query.error)}
        </Alert>
      )}
      <Typography variant="body2" role="status" className="picks-notice">
        {notice}
      </Typography>
      {action.busy && <LinearProgress aria-label="Updating recommendations" />}
      {query.isLoading && <PickSkeletons />}
      {[...groups].map(([day, items]) => (
        <section className="pick-group" key={day}>
          <div className="pick-group-heading">
            <CalendarTodayOutlined aria-hidden="true" fontSize="small" />
            <Typography component="h2" variant="h6">
              {day}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {items.length} {items.length === 1 ? 'pick' : 'picks'}
            </Typography>
          </div>
          <div className="pick-grid">
            {items.map((p) => {
              const url = mediaUrl(p);
              const alias = russianTitle(
                { ...p, russian_title: translations.data?.[pickKey(p)] || p.russian_title },
                room.entries
              );
              const art = <Poster item={p} />;
              const FormatIcon = p.kind === 'tv' ? LiveTvOutlined : MovieOutlined;
              return (
                <Card key={p.dismiss_key} component="article" className="pick-card" variant="outlined">
                  <div className="pick-cover">
                    {url ? (
                      <Link to={url} aria-label={p.title}>
                        {art}
                      </Link>
                    ) : (
                      art
                    )}
                  </div>
                  <div className="pick-info">
                    <div className="pick-meta">
                      <FormatIcon aria-hidden="true" fontSize="inherit" />
                      {formats[p.kind]}
                      {p.year && <span>· {p.year}</span>}
                    </div>
                    <Typography component="h3" variant="h6">
                      {url ? <Link to={url}>{p.title}</Link> : p.title}
                    </Typography>
                    {alias && (
                      <Typography variant="body2" lang="ru" className="pick-alias">
                        {alias}
                      </Typography>
                    )}
                  </div>
                  {p.reason && (
                    <Typography variant="body2" className="pick-summary">
                      {p.reason}
                    </Typography>
                  )}
                  {!!p.basis?.length && (
                    <div className="pick-basis">
                      <Typography variant="caption" color="text.secondary">
                        From your history
                      </Typography>
                      <ul>
                        {p.basis.map((b) => {
                          const entry = room.entries.find((e) => e.id === b.id),
                            localized = entry ? russianTitle(entry) : '';
                          return (
                            <li key={b.id}>
                              <Link to={'/titles/' + b.id + '/'}>
                                {b.title}
                                {localized && <small lang="ru">{localized}</small>}
                              </Link>
                              {entry && <Tools item={entry} onRemove={setRemoving} />}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                  <div className="pick-actions" role="group" aria-label={'Actions for ' + p.title}>
                    <QuickActions item={p} />
                    <RezkaLink item={p} />
                    <Tooltip title="Dismiss pick">
                      <IconButton
                        size="small"
                        disabled={action.busy}
                        aria-label={'Dismiss ' + p.title}
                        onClick={() => setDismissTarget(p)}
                      >
                        <DeleteOutline fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      ))}
      {query.data && !groups.size && (
        <Typography color="text.secondary" mt={2}>
          {query.data.history_count
            ? 'Generate picks to find movies and TV shows beyond your library.'
            : 'Log a movie or TV show to get started.'}
        </Typography>
      )}
      <Dialog open={!!dismissTarget} onClose={() => !action.busy && setDismissTarget(null)}>
        <DialogTitle>Dismiss {dismissTarget?.title}?</DialogTitle>
        <DialogContent>
          <DialogContentText>This title will be excluded from future recommendations.</DialogContentText>
          {action.error && <Alert severity="error">{action.error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button autoFocus disabled={action.busy} onClick={() => setDismissTarget(null)}>
            Cancel
          </Button>
          <Button
            color="error"
            disabled={action.busy}
            onClick={() => dismissTarget && dismiss(dismissTarget)}
          >
            Dismiss
          </Button>
        </DialogActions>
      </Dialog>
      {removing && <TasteRemoval item={removing} close={() => setRemoving(null)} />}
    </section>
  );
}
