import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import LocalMoviesOutlined from '@mui/icons-material/LocalMoviesOutlined';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Autocomplete,
  Button,
  Card,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  createFilterOptions,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import LinkOutlined from '@mui/icons-material/LinkOutlined';
import ScheduleOutlined from '@mui/icons-material/ScheduleOutlined';
import TaskAltOutlined from '@mui/icons-material/TaskAltOutlined';

import BookmarkAddOutlined from '@mui/icons-material/BookmarkAddOutlined';
import PlaylistAddCheck from '@mui/icons-material/PlaylistAddCheck';
import { useApi, useRoom, request, refreshRoom } from './state';
import {
  dateText,
  display,
  message,
  researchStatuses as labels,
  safeExternal,
  useTitleAction,
  type MediaItem,
} from './browseData';
import { artwork, QuickActions, type QuickStatus } from './Media';
import { russianTitle } from './titleLanguage';
import './research.css';
import { TitleEditor } from './TitleEditor';

interface Finding extends Partial<MediaItem> {
  title: string;
  status: string;
  summary?: string;
  releases?: {
    date?: string;
    event?: string;
    label?: string;
    date_precision?: string;
    market?: string;
    platform?: string;
    sources?: { url: string; title?: string; publisher?: string }[];
  }[];
  sources?: { url: string; title?: string; publisher?: string }[];
}
interface Check {
  url?: string;
  title: string;
  search?: string;
  status: string;
  cached?: boolean;
  data?: { status?: string; title?: string };
}
interface Report {
  items: Finding[];
  checks?: Check[];
  updated?: number;
}
const checks: Record<string, string> = {
  ok: 'Listing reached',
  blocked: 'Rezka blocked the browser',
  not_found: 'Page not found',
  title_mismatch: 'Page title did not match',
  unrecognized: 'Page details unavailable',
  unreachable: 'Browser could not reach Rezka',
  unavailable: 'Page unavailable',
  no_link: 'No verified Rezka link',
  not_checked: 'Not checked',
};

const reportDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function findReportEntry(item: Finding, entries: MediaItem[]) {
  if (item.library_id) return entries.find((entry) => entry.id === item.library_id);
  const title = item.title
    .replace(/\s+\(\d{4}\)$/, '')
    .trim()
    .toLocaleLowerCase();
  const year = item.year ?? /\((\d{4})\)$/.exec(item.title)?.[1];
  const matches = entries.filter(
    (entry) =>
      (!year || Number(year) === entry.year) &&
      (!item.kind || item.kind === entry.kind) &&
      [entry.title, entry.original, display(entry)].some((name) => name?.trim().toLocaleLowerCase() === title)
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function Status({ status }: { status: string }) {
  return (
    <Chip
      className="research-status"
      data-status={status}
      label={labels[status] || labels.update}
      size="small"
      variant="outlined"
    />
  );
}

function ReportTitle({
  item,
  entry,
  poster = false,
}: {
  item: Finding;
  entry?: MediaItem;
  poster?: boolean;
}) {
  const translated = entry && russianTitle(entry);
  const art = poster && entry && artwork(entry.metadata?.poster || entry.poster);
  return (
    <div className="research-title">
      {art ? (
        <img
          src={art}
          alt=""
          width={36}
          height={50}
          loading="lazy"
          onError={(e) => {
            e.currentTarget.style.visibility = 'hidden';
          }}
        />
      ) : poster ? (
        <span className="research-poster-placeholder" aria-hidden="true">
          <LocalMoviesOutlined fontSize="small" />
        </span>
      ) : null}
      <div>
        {entry ? (
          <Link to={'/titles/' + entry.id + '/#release-updates'}>{item.title}</Link>
        ) : (
          <strong>{item.title}</strong>
        )}
        {translated && translated !== item.title && <span lang="ru">{translated}</span>}
      </div>
    </div>
  );
}

function FindingBody({
  item,
  entry,
  onChosen,
}: {
  item: Finding;
  entry?: MediaItem;
  onChosen?: (id: number) => void;
}) {
  const [lookup, setLookup] = useState<QuickStatus | null>(null),
    query = item.title.replace(/\s+\(\d{4}\)$/, '');
  return (
    <div className="research-finding-body">
      {' '}
      {item.summary && (
        <Typography variant="body2" className="research-summary">
          {item.summary}
        </Typography>
      )}
      {item.releases?.map((e, i) => (
        <Typography variant="body2" className="research-event" key={i}>
          {[e.date ? dateText(e.date) : '', e.event || e.label, e.market, e.platform]
            .filter(Boolean)
            .join(' · ')}{' '}
          {e.sources
            ?.filter((s) => safeExternal(s.url))
            .map((s, j) => (
              <a key={j} href={s.url} target="_blank" rel="noreferrer">
                {s.publisher || s.title || new URL(s.url).hostname}
              </a>
            ))}
        </Typography>
      ))}
      <Stack
        direction="row"
        alignItems="center"
        flexWrap="wrap"
        gap={0.5}
        className="research-source-actions"
      >
        {item.sources
          ?.filter((s) => safeExternal(s.url))
          .map((s, i) => (
            <Chip
              key={i}
              component="a"
              size="small"
              label={s.publisher || new URL(s.url).hostname.replace(/^www\./, '')}
              title={s.title}
              href={s.url}
              target="_blank"
              rel="noreferrer"
              clickable
              variant="outlined"
            />
          ))}
        {entry || item.kind ? (
          <QuickActions item={entry || (item as MediaItem)} />
        ) : (
          query &&
          query !== 'Release update' && (
            <>
              <Tooltip title="Choose a title to mark watched">
                <IconButton
                  size="small"
                  aria-label={'Choose a title to mark watched · ' + query}
                  onClick={() => setLookup('watched')}
                >
                  <PlaylistAddCheck fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="Choose a title for Watch Later">
                <IconButton
                  size="small"
                  aria-label={'Choose a title for Watch Later · ' + query}
                  onClick={() => setLookup('watchlist')}
                >
                  <BookmarkAddOutlined fontSize="small" />
                </IconButton>
              </Tooltip>
            </>
          )
        )}
      </Stack>
      {lookup && (
        <TitleEditor
          open
          onClose={() => setLookup(null)}
          initialQuery={query}
          quickStatus={lookup}
          onChosen={onChosen}
        />
      )}
    </div>
  );
}
function FindingCard({ item }: { item: Finding }) {
  const room = useRoom(),
    [chosenId, setChosenId] = useState<number>();
  const entry = chosenId ? room.entries.find((e) => e.id === chosenId) : findReportEntry(item, room.entries);
  return (
    <Card component="article" variant="outlined" className="research-finding">
      <div className="research-finding-head">
        <ReportTitle item={item} entry={entry} poster />
        <Status status={item.status} />
      </div>
      <FindingBody item={item} entry={entry} onChosen={setChosenId} />
    </Card>
  );
}

interface CheckRow {
  item: Finding;
  entry?: MediaItem;
  date: string;
  event: string;
  group: number;
}
function ReportRow({ row }: { row: CheckRow }) {
  const [open, setOpen] = useState(false),
    region = useId();
  return (
    <>
      <TableRow className="research-data-row" data-open={open}>
        <TableCell component="th" scope="row" className="research-name-cell">
          <ReportTitle item={row.item} entry={row.entry} poster />
        </TableCell>
        <TableCell className="research-date-cell">
          {row.date ? (
            <time dateTime={row.date}>{dateText(row.date)}</time>
          ) : (
            <span className="research-undated">Unconfirmed</span>
          )}
          {row.event && <span className="research-row-event">{row.event}</span>}
        </TableCell>
        <TableCell className="research-status-cell">
          <Status status={row.item.status} />
        </TableCell>
        <TableCell className="research-toggle-cell">
          <Tooltip title={open ? 'Hide report' : 'Show report'}>
            <IconButton
              size="small"
              aria-label={(open ? 'Hide report for ' : 'Show report for ') + row.item.title}
              aria-expanded={open}
              aria-controls={open ? region : undefined}
              onClick={() => setOpen((v) => !v)}
            >
              <ExpandMore className="research-chevron" fontSize="small" />
            </IconButton>
          </Tooltip>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="research-detail-row">
          <TableCell colSpan={4}>
            <div id={region}>
              <FindingBody item={row.item} entry={row.entry} />
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function ReportSkeleton({ rows = false }: { rows?: boolean }) {
  return (
    <div
      role="status"
      aria-label={rows ? 'Loading library check' : 'Loading release results'}
      className={rows ? 'research-loading-table' : 'research-finding-grid'}
    >
      {Array.from({ length: rows ? 5 : 2 }, (_, i) => (
        <Card aria-hidden key={i} variant="outlined" className="research-loading-item">
          <Skeleton variant="rounded" width={36} height={50} />
          <div>
            <Skeleton width="54%" />
            <Skeleton width="84%" />
            {!rows && <Skeleton width="66%" />}
          </div>
        </Card>
      ))}
    </div>
  );
}

function LibraryCheck() {
  const api = useApi<Report>('research?view=library'),
    room = useRoom(),
    [filter, setFilter] = useState(''),
    [status, setStatus] = useState('');
  if (api.error) return <Alert severity="error">{message(api.error)}</Alert>;
  if (api.isLoading) return <ReportSkeleton rows />;
  const items = api.data?.items || [];
  if (!items.length) return <Typography color="text.secondary">No saved library check yet.</Typography>;
  const today = new Date().toLocaleDateString('en-CA'),
    query = filter.trim().toLocaleLowerCase();
  const ordered = items
    .filter((item) => !status || item.status === status)
    .map((item) => {
      const entry = findReportEntry(item, room.entries);
      const dated = (item.releases || [])
        .filter((event) => /^\d{4}-\d\d-\d\d$/.test(event.date || ''))
        .sort((a, b) => a.date!.localeCompare(b.date!));
      const next = dated.find((event) => event.date! >= today),
        release = next || dated.at(-1);
      return {
        item,
        entry,
        date: release?.date || '',
        event: release?.event || release?.label || '',
        group: next ? 0 : release ? 1 : 2,
      };
    })
    .filter(
      ({ item, entry }) =>
        !query ||
        [item.title, entry && russianTitle(entry), entry?.title].some((n) =>
          n?.toLocaleLowerCase().includes(query)
        )
    )
    .sort(
      (a, b) =>
        a.group - b.group ||
        (a.group === 1 ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) ||
        a.item.title.localeCompare(b.item.title)
    );
  return (
    <>
      <div className="research-report-tools">
        <div className="research-report-count">
          <TaskAltOutlined fontSize="small" />
          <div>
            <strong>{items.length} titles checked</strong>
            {api.data?.updated && <small>{reportDate.format(api.data.updated * 1000)}</small>}
          </div>
        </div>
        <div className="research-filters">
          <TextField
            type="search"
            label="Find a title"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <Select
            size="small"
            inputProps={{ 'aria-label': 'Release status' }}
            displayEmpty
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <MenuItem value="">All results</MenuItem>
            {[...new Set(items.map((i) => i.status))].map((key) => (
              <MenuItem key={key} value={key}>
                {labels[key] || key}
              </MenuItem>
            ))}
          </Select>
        </div>
      </div>
      {['Upcoming releases', 'Past releases', 'No confirmed date'].map((label, i) => {
        const group = ordered.filter((row) => row.group === i);
        if (!group.length) return null;
        return (
          <Accordion
            key={label + (filter || status ? 'filtered' : 'unfiltered')}
            className="research-report-group"
            defaultExpanded={i !== 2 || !!query || !!status}
            slotProps={{ transition: { unmountOnExit: true } }}
          >
            <AccordionSummary expandIcon={<ExpandMore />}>
              <Typography component="span" variant="h6">
                {label}
              </Typography>
              <Chip label={group.length} size="small" />
            </AccordionSummary>
            <AccordionDetails>
              <TableContainer>
                <Table size="small" className="research-table" aria-label={label}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Title</TableCell>
                      <TableCell>Release date</TableCell>
                      <TableCell>Research status</TableCell>
                      <TableCell align="right">Report</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {group.map((row) => (
                      <ReportRow key={row.item.library_id || row.item.title} row={row} />
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </AccordionDetails>
          </Accordion>
        );
      })}
      {!ordered.length && <Typography color="text.secondary">No matching results.</Typography>}
    </>
  );
}

function Custom({ titleId }: { titleId: number }) {
  const room = useRoom(),
    saved = useApi<Report>('research'),
    action = useTitleAction(),
    [ids, setIds] = useState<MediaItem[]>(() => room.entries.filter((e) => e.id === titleId));
  const [region, setRegion] = useState(room.regions[room.region] || 'International dates'),
    [rezka, setRezka] = useState(''),
    [prompt, setPrompt] = useState(''),
    [copied, setCopied] = useState(false);
  const [override, setOverride] = useState<Check[] | undefined>();
  const run = (mode: string) =>
    void action.run(async () => {
      const response = await request('research', 'POST', { mode, ids: ids.map((i) => i.id), region, rezka });
      if (mode === 'prompt') {
        setPrompt(response.prompt);
        setCopied(false);
      } else if (mode === 'rezka') setOverride(response.checks);
      else {
        setOverride(undefined);
        await saved.refetch();
        await refreshRoom();
      }
    });
  const list = override || saved.data?.checks || [];
  return (
    <div className="research-workbench">
      <section className="research-setup">
        <div className="research-section-heading">
          <Typography variant="h6" component="h2">
            New release check
          </Typography>
        </div>
        <Card variant="outlined" className="research-inputs">
          <Autocomplete
            multiple
            disableCloseOnSelect
            options={room.entries}
            value={ids}
            getOptionLabel={(e) => display(e) + (e.year ? ' (' + e.year + ')' : '')}
            getOptionKey={(e) => e.id!}
            filterOptions={createFilterOptions({
              stringify: (entry: MediaItem) =>
                [display(entry), russianTitle(entry), entry.year].filter(Boolean).join(' '),
            })}
            renderOption={(props, item) => {
              const { key, ...option } = props;
              const translated = russianTitle(item);
              return (
                <li key={key} {...option}>
                  <div className="research-option">
                    {display(item)}
                    {item.year ? ' (' + item.year + ')' : ''}
                    {translated && translated !== display(item) && <small lang="ru">{translated}</small>}
                  </div>
                </li>
              );
            }}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            getOptionDisabled={(e) => ids.length >= 25 && !ids.some((i) => i.id === e.id)}
            onChange={(_, v) => setIds(v.slice(0, 25))}
            renderInput={(p) => (
              <TextField
                {...p}
                label="Library titles"
                placeholder={ids.length ? '' : 'Search up to 25 titles'}
              />
            )}
            size="small"
          />
          <Typography variant="caption" color="text.secondary">
            Leave titles empty to research general release news.
          </Typography>
          <TextField
            label="Release market"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            inputProps={{ maxLength: 100 }}
          />
          <Accordion>
            <AccordionSummary expandIcon={<ExpandMore />}>Rezka page link</AccordionSummary>
            <AccordionDetails>
              <TextField
                fullWidth
                label="Rezka title URL"
                value={rezka}
                onChange={(e) => setRezka(e.target.value)}
              />
            </AccordionDetails>
          </Accordion>
          <Button
            variant="contained"
            disabled={action.busy || !room.openai}
            startIcon={<AutoAwesomeOutlined />}
            onClick={() => run('research')}
          >
            Search with ChatGPT
          </Button>
          <Stack direction="row" flexWrap="wrap" gap={1}>
            <Button startIcon={<OpenInNew />} disabled={action.busy} onClick={() => run('prompt')}>
              Open in ChatGPT
            </Button>
            <Button
              startIcon={<LinkOutlined />}
              disabled={action.busy || (!ids.length && !rezka)}
              onClick={() => run('rezka')}
            >
              Check Rezka
            </Button>
          </Stack>
          {action.busy && <LinearProgress aria-label="Processing release check" />}
          {action.error && <Alert severity="error">{action.error}</Alert>}
        </Card>
      </section>
      <section className="research-output">
        <div className="research-section-heading">
          <Typography variant="h6" component="h2">
            Release results
          </Typography>
          {saved.data?.updated && (
            <Typography className="research-stamp" variant="caption" color="text.secondary">
              <ScheduleOutlined fontSize="inherit" />
              {reportDate.format(saved.data.updated * 1000)}
            </Typography>
          )}
        </div>
        {saved.error && <Alert severity="error">{message(saved.error)}</Alert>}
        {saved.isLoading && <ReportSkeleton />}
        <div className="research-finding-grid">
          {saved.data?.items?.map((i, k) => (
            <FindingCard key={(i.library_id || i.title) + ':' + k} item={i} />
          ))}
        </div>
        {!saved.isLoading && !saved.data?.items?.length && (
          <Typography color="text.secondary">Run a check to see release news here.</Typography>
        )}
        {!!list.length && (
          <Card variant="outlined" className="research-availability">
            <Typography component="h3" variant="h6">
              Rezka availability
            </Typography>
            {list.map((c, k) => {
              const entry = room.entries.find(
                  (e) => display(e) === c.title && (!c.search || e.title === c.search)
                ),
                url = safeExternal(c.url || entry?.rezka_link);
              return (
                <div className="research-rezka-row" key={k}>
                  <div>
                    <strong>{c.title || 'Rezka page'}</strong>
                    <Typography variant="body2" color="text.secondary">
                      {!c.url && url ? 'Title link added since this check' : checks[c.status] || c.status}
                      {c.cached ? ' · Saved check' : ''}
                      {c.data?.status ? ' · ' + c.data.status : ''}
                    </Typography>
                  </div>
                  {url && (
                    <Button
                      component="a"
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={'Open on Rezka · ' + c.title}
                    >
                      Rezka <OpenInNew sx={{ fontSize: 14, ml: 0.5 }} />
                    </Button>
                  )}
                </div>
              );
            })}
          </Card>
        )}
      </section>
      <Dialog open={!!prompt} onClose={() => setPrompt('')} fullWidth maxWidth="md">
        <DialogTitle>Open in ChatGPT</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            multiline
            minRows={5}
            maxRows={14}
            label="Release research prompt"
            value={prompt}
            slotProps={{ input: { readOnly: true } }}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPrompt('')}>Close</Button>
          <Button
            onClick={() =>
              void action.run(async () => {
                await navigator.clipboard.writeText(prompt);
                setCopied(true);
              })
            }
          >
            {copied ? 'Copied' : 'Copy prompt'}
          </Button>
          <Button component="a" href="https://chatgpt.com/" target="_blank" rel="noreferrer">
            Open ChatGPT
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
export function ResearchPage() {
  const [q, set] = useSearchParams(),
    library = q.get('view') === 'library',
    title = Number(q.get('title') || q.get('id'));
  return (
    <div className="research-page">
      <div className="page-heading">
        <Typography variant="h4" component="h1">
          Release research
        </Typography>
        <Tabs
          aria-label="Release research views"
          value={library ? 'library' : 'custom'}
          onChange={(_, v) => set(v === 'library' ? { view: 'library' } : {})}
        >
          <Tab value="custom" label="Custom research" />
          <Tab value="library" label="Library check" />
        </Tabs>
      </div>
      {library ? <LibraryCheck /> : <Custom key={title} titleId={title} />}
    </div>
  );
}
