import { useEffect, useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Card,
  Chip,
  LinearProgress,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import LinkOffOutlined from '@mui/icons-material/LinkOffOutlined';
import MovieFilterOutlined from '@mui/icons-material/MovieFilterOutlined';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import TranslateOutlined from '@mui/icons-material/TranslateOutlined';
import ManageSearchOutlined from '@mui/icons-material/ManageSearchOutlined';
import PublicOutlined from '@mui/icons-material/PublicOutlined';
import FileUploadOutlined from '@mui/icons-material/FileUploadOutlined';
import { request, refreshRoom, saveConnection, useRoom, useApi } from './state';
import { message, useTitleAction } from './browseData';
import './settings-page.css';

function Connection({ service }: { service: 'tmdb' | 'openai' }) {
  const room = useRoom(),
    action = useTitleAction();
  const [token, setToken] = useState(''),
    [notice, setNotice] = useState('');
  const tmdb = service === 'tmdb',
    connected = room[service];
  async function save(value: string) {
    setNotice('');
    await saveConnection(service, value);
    setToken('');
    setNotice(value ? 'Connection saved.' : 'Connection removed.');
  }
  return (
    <Accordion defaultExpanded={!connected} className="settings-disclosure">
      <AccordionSummary
        expandIcon={<ExpandMore />}
        id={'service-' + service}
        aria-controls={'service-panel-' + service}
      >
        <span className="settings-service-icon">
          {tmdb ? <MovieFilterOutlined /> : <AutoAwesomeOutlined />}
        </span>
        <strong>{tmdb ? 'The Movie Database' : 'OpenAI'}</strong>
        <Chip
          size="small"
          variant="outlined"
          className={'settings-connection-status' + (connected ? ' connected' : '')}
          icon={connected ? <CheckCircleOutline /> : <LinkOffOutlined />}
          label={connected ? 'Connected' : 'Disconnected'}
        />
      </AccordionSummary>
      <AccordionDetails>
        {!room.local_setup ? (
          <Typography variant="body2" color="text.secondary">
            Open Screening Room at 127.0.0.1 on this PC to change API credentials.
          </Typography>
        ) : (
          <form
            autoComplete="off"
            className="settings-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (token.trim()) void action.run(() => save(token.trim()));
            }}
          >
            <TextField
              fullWidth
              label={tmdb ? 'API Read Access Token' : 'OpenAI API key'}
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <div className="settings-buttons">
              <Button type="submit" variant="outlined" disabled={action.busy || !token.trim()}>
                {connected ? 'Replace' : 'Connect'}
              </Button>
              {connected && (
                <Button disabled={action.busy} onClick={() => void action.run(() => save(''))}>
                  Disconnect
                </Button>
              )}
              <Button
                component="a"
                endIcon={<OpenInNew />}
                href={
                  tmdb ? 'https://www.themoviedb.org/settings/api' : 'https://platform.openai.com/api-keys'
                }
                target="_blank"
                rel="noreferrer"
              >
                Manage keys
              </Button>
            </div>
            {action.busy && <LinearProgress aria-label="Saving connection" />}
            {(action.error || notice) && (
              <Alert severity={action.error ? 'error' : 'success'}>{action.error || notice}</Alert>
            )}
          </form>
        )}
      </AccordionDetails>
    </Accordion>
  );
}

function CatalogSettings() {
  const room = useRoom(),
    lookup = useTitleAction(),
    translate = useTitleAction(),
    [resolved, setResolved] = useState<number | null>(null);
  const enrich = useApi<{ active: boolean; matched?: number }>('enrich');
  const total = room.entries.length,
    linked = room.entries.filter((e) => e.metadata?.key).length;
  const localized = room.entries.filter((e) => e.russian_title || e.metadata?.russian_title).length;
  const [completed, setCompleted] = useState(false);
  useEffect(() => {
    if (!enrich.data?.active) return;
    const timer = setTimeout(async () => {
      const result = await enrich.refetch();
      if (result.data && !result.data.active)
        void lookup.run(async () => {
          await refreshRoom();
          setCompleted(true);
        });
    }, 2200);
    return () => clearTimeout(timer);
  }, [enrich.data, enrich.isFetching, enrich.refetch]);
  async function findDetails() {
    setCompleted(false);
    await request('enrich', 'POST');
    const result = await enrich.refetch();
    if (result.data && !result.data.active) {
      await refreshRoom();
      setCompleted(true);
    }
  }
  async function findNames() {
    setResolved(null);
    const names = await request<Record<string, string>>('titles/russian-titles', 'POST');
    await refreshRoom();
    setResolved(Object.keys(names).length);
  }
  const active = !!enrich.data?.active || lookup.busy;
  return (
    <Card component="section" variant="outlined" className="settings-catalog">
      <div className="settings-maintenance-row">
        <ManageSearchOutlined aria-hidden="true" />
        <div>
          <Typography variant="subtitle2" component="h3">
            Catalog matches
          </Typography>
          {enrich.isLoading ? (
            <Skeleton width={135} aria-label="Loading catalog status" />
          ) : (
            <Typography variant="body2" color="text.secondary">
              {linked} of {total} titles linked
            </Typography>
          )}
        </div>
        <Button
          variant="outlined"
          disabled={active || enrich.isLoading || !total}
          onClick={() => void lookup.run(findDetails)}
        >
          {active ? 'Finding matches…' : 'Find missing details'}
        </Button>
      </div>
      {active && <LinearProgress aria-label="Finding catalog matches" />}
      {(lookup.error || enrich.error || completed) && (
        <Alert severity={lookup.error || enrich.error ? 'error' : 'success'}>
          {lookup.error || (enrich.error ? message(enrich.error) : 'Catalog check complete.')}
        </Alert>
      )}
      <div className="settings-maintenance-row">
        <TranslateOutlined aria-hidden="true" />
        <div>
          <Typography variant="subtitle2" component="h3">
            Russian titles
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {localized} of {total} titles available
          </Typography>
        </div>
        <Button
          variant="outlined"
          disabled={translate.busy || !room.tmdb || localized >= total}
          onClick={() => void translate.run(findNames)}
        >
          {translate.busy ? 'Finding titles…' : 'Find missing Russian titles'}
        </Button>
      </div>
      {translate.busy && <LinearProgress aria-label="Finding Russian titles" />}
      {(translate.error || resolved !== null) && (
        <Alert severity={translate.error ? 'error' : resolved ? 'success' : 'info'}>
          {translate.error ||
            (resolved
              ? 'Found ' + resolved + ' Russian ' + (resolved === 1 ? 'title.' : 'titles.')
              : 'No additional Russian titles found.') +
              (total > localized ? ' ' + (total - localized) + ' still missing.' : '')}
        </Alert>
      )}
      {!room.tmdb && total > localized && (
        <Typography variant="caption" color="text.secondary">
          Connect TMDB to look up missing Russian titles.
        </Typography>
      )}
    </Card>
  );
}

function ImportHistory() {
  const action = useTitleAction(),
    [source, setSource] = useState(''),
    [date, setDate] = useState(new Date().toLocaleDateString('en-CA')),
    [note, setNote] = useState('');
  return (
    <Accordion className="settings-disclosure">
      <AccordionSummary
        expandIcon={<ExpandMore />}
        aria-controls="settings-import-panel"
        id="settings-import"
      >
        <span className="settings-service-icon">
          <FileUploadOutlined />
        </span>
        <strong>Import watch history</strong>
      </AccordionSummary>
      <AccordionDetails>
        <form
          className="settings-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!source.trim()) return;
            void action.run(async () => {
              setNote('');
              const result = await request<{ added: number; existing: number }>('import', 'POST', {
                text: source,
                reference: date,
              });
              await refreshRoom();
              setNote(result.added + ' added · ' + result.existing + ' already saved');
            });
          }}
        >
          <TextField
            multiline
            minRows={4}
            label="Dated viewing list"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <TextField
            type="date"
            label="Reference date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <Button type="submit" variant="outlined" disabled={action.busy || !source.trim()}>
            {action.busy ? 'Importing…' : 'Import history'}
          </Button>
          {(action.error || note) && (
            <Alert severity={action.error ? 'error' : 'success'}>{action.error || note}</Alert>
          )}
        </form>
      </AccordionDetails>
    </Accordion>
  );
}

export function SettingsPage() {
  const room = useRoom(),
    region = useTitleAction();
  return (
    <div className="settings-page">
      <Typography variant="h4" component="h1">
        Settings
      </Typography>
      <div className="settings-layout">
        <section aria-labelledby="settings-connections">
          <Typography id="settings-connections" component="h2" variant="h6">
            Connections
          </Typography>
          <Stack gap={1}>
            <Connection service="tmdb" />
            <Connection service="openai" />
          </Stack>
        </section>
        <section aria-labelledby="settings-library">
          <Typography id="settings-library" component="h2" variant="h6">
            Library and releases
          </Typography>
          <Stack gap={1}>
            <Card variant="outlined" className="settings-market">
              <PublicOutlined aria-hidden="true" />
              <TextField
                select
                fullWidth
                label="Film release market"
                value={room.region}
                disabled={region.busy}
                onChange={(e) => {
                  const value = e.target.value;
                  void region.run(async () => {
                    await request('settings', 'POST', { region: value });
                    await refreshRoom();
                  });
                }}
              >
                {Object.entries(room.regions).map(([value, label]) => (
                  <MenuItem value={value} key={value}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
              {region.error && <Alert severity="error">{region.error}</Alert>}
            </Card>
            <CatalogSettings />
            <ImportHistory />
          </Stack>
        </section>
      </div>
    </div>
  );
}
