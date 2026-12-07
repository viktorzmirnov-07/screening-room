import { useEffect, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  List,
  ListItem,
  ListItemButton,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Search from '@mui/icons-material/Search';
import { Poster, QuickActions, savedEntry, saveQuickTitle, type QuickStatus } from './Media';
import { request, refreshRoom, useApi, useRoom } from './state';
import { display, formats, message, statuses, useTitleAction, type MediaItem } from './browseData';
import { russianTitle } from './titleLanguage';
import './title-editor.css';

interface Props {
  open: boolean;
  onClose: () => void;
  entry?: MediaItem;
  preselect?: MediaItem;
  initialQuery?: string;
  quickStatus?: QuickStatus;
  onChosen?: (id: number) => void;
}
function EditorForm({ onClose, entry, preselect, initialQuery, quickStatus, onChosen }: Props) {
  const navigate = useNavigate(),
    room = useRoom(),
    action = useTitleAction();
  const [selected, setSelected] = useState(preselect),
    [searching, setSearching] = useState(!entry && !preselect);
  const initial = entry || preselect;
  const [query, setQuery] = useState(initialQuery || initial?.title || ''),
    [term, setTerm] = useState('');
  const [form, setForm] = useState({
    title: initial?.title || '',
    original: entry?.original || preselect?.original_title || '',
    kind: initial?.kind || 'movie',
    year: String(initial?.year ?? ''),
    status: entry?.status || quickStatus || 'watchlist',
    watched_on: entry?.watched_on || '',
    season: String(entry?.season ?? ''),
    episode: String(entry?.episode ?? ''),
    audio: entry?.audio || '',
    franchise: entry?.franchise || '',
    rezka_url: entry?.rezka_url || entry?.rezka_link || '',
    notes: entry?.notes || '',
  });
  type Field = keyof typeof form;
  const change = (key: Field, value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);
  const result = useApi<MediaItem[]>(
    searching && term.length >= 2 && term === query.trim()
      ? 'search?' + new URLSearchParams({ q: term, kind: 'all' })
      : null
  );
  const provider = room?.tmdb ? 'TMDB' : 'TVmaze';
  function choose(row: MediaItem, existing?: MediaItem) {
    if (quickStatus) {
      void action.run(async () => {
        const id = await saveQuickTitle(row, quickStatus, room.entries);
        onChosen?.(id);
        onClose();
      });
      return;
    }
    if (existing && existing.id !== entry?.id) {
      onClose();
      navigate('/titles/' + existing.id + '/');
      return;
    }
    setSelected(row);
    setForm((prev) => ({
      ...prev,
      title: row.title,
      original: row.original_title || row.title,
      kind: row.kind,
      year: String(row.year ?? ''),
    }));
    setSearching(false);
  }
  const field = (
    key: Field,
    label: string,
    type = 'text',
    maxLength?: number,
    min?: number,
    max?: number
  ) => (
    <TextField
      fullWidth
      size="small"
      label={label}
      type={type}
      required={key === 'title'}
      value={form[key]}
      onChange={(e) => change(key, e.target.value)}
      slotProps={{
        htmlInput: { maxLength, min, max },
        inputLabel: type === 'date' ? { shrink: true } : undefined,
      }}
    />
  );
  const matches = term === query.trim() ? result.data || [] : [];
  const loadingMatches =
    query.trim().length >= 2 && (term !== query.trim() || (result.isFetching && !result.data));
  const matched = selected || (entry?.metadata?.provider ? entry : undefined);
  const matchedRussian = matched && russianTitle(matched, room.entries);
  return (
    <Dialog
      open
      className="title-editor"
      onClose={() => !action.busy && onClose()}
      fullWidth
      maxWidth="sm"
      aria-labelledby="title-editor-heading"
    >
      <DialogTitle id="title-editor-heading">
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          {entry
            ? 'Edit title'
            : quickStatus === 'watched'
              ? 'Choose a title to mark watched'
              : quickStatus === 'watchlist'
                ? 'Choose a title for Watch Later'
                : 'Add a title'}
          <IconButton onClick={onClose} disabled={action.busy} aria-label="Close">
            <Close />
          </IconButton>
        </Stack>
      </DialogTitle>
      {searching ? (
        <>
          <DialogContent dividers>
            <Stack gap={1}>
              <TextField
                label={'Search ' + provider}
                value={query}
                autoFocus
                placeholder="Movie or TV series title"
                onChange={(e) => setQuery(e.target.value)}
                type="search"
                slotProps={{
                  htmlInput: {
                    maxLength: 150,
                    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
                      if (e.key !== 'ArrowDown') return;
                      const first = e.currentTarget
                        .closest('[role="dialog"]')
                        ?.querySelector<HTMLButtonElement>('.editor-match');
                      if (first) {
                        e.preventDefault();
                        first.focus();
                      }
                    },
                  },
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <Search fontSize="small" />
                      </InputAdornment>
                    ),
                  },
                }}
              />
              {result.error && <Alert severity="error">{message(result.error)}</Alert>}
              {action.error && <Alert severity="error">{action.error}</Alert>}
              {loadingMatches && (
                <div className="editor-loading" role="status" aria-label={'Searching ' + provider}>
                  {[0, 1, 2].map((n) => (
                    <div key={n}>
                      <Skeleton variant="rounded" width={36} height={51} />
                      <span>
                        <Skeleton width="65%" />
                        <Skeleton width="38%" />
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {term.length >= 2 &&
                term === query.trim() &&
                !matches.length &&
                !loadingMatches &&
                !result.error && (
                  <Typography color="text.secondary" role="status" variant="body2">
                    No matches. Try another title or enter it manually.
                  </Typography>
                )}
              {!!matches.length && (
                <List
                  dense
                  disablePadding
                  className="editor-matches"
                  aria-label="Matching titles"
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.editor-match')];
                    const index = buttons.indexOf(e.target as HTMLButtonElement);
                    if (index < 0) return;
                    e.preventDefault();
                    buttons[
                      Math.max(0, Math.min(buttons.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))
                    ]?.focus();
                  }}
                >
                  {matches.map((row) => {
                    const existing = savedEntry(row, room.entries);
                    const localized = russianTitle(row, existing ? [existing] : []);
                    return (
                      <ListItem disablePadding key={[row.provider, row.kind, row.key].join(':')}>
                        <ListItemButton
                          component="button"
                          type="button"
                          className="editor-match"
                          disabled={action.busy}
                          onClick={() => choose(row, existing)}
                        >
                          <span className="editor-art" aria-hidden="true">
                            <Poster item={row} />
                          </span>
                          <span className="editor-match-copy">
                            <strong>{row.title}</strong>
                            {localized && <span lang="ru">{localized}</span>}
                            <small>
                              {[formats[row.kind], row.year].filter(Boolean).join(' · ')}
                              {existing && (
                                <span className="editor-membership">
                                  {' '}
                                  · {existing.status === 'watchlist' ? 'Watch Later' : 'In library'}
                                </span>
                              )}
                            </small>
                          </span>
                        </ListItemButton>
                        {!entry && !quickStatus && <QuickActions item={row} />}
                      </ListItem>
                    );
                  })}
                </List>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              disabled={action.busy}
              onClick={() => {
                if (!form.title) change('title', query.trim());
                setSearching(false);
              }}
            >
              {entry || preselect ? 'Back to details' : 'Enter title manually'}
            </Button>
          </DialogActions>
        </>
      ) : (
        <Box
          component="form"
          className="editor-form"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              const payload = {
                ...form,
                season: form.kind === 'tv' ? form.season : '',
                episode: form.kind === 'tv' ? form.episode : '',
                ...(selected?.provider && selected?.key
                  ? { match: { provider: selected.provider, key: selected.key } }
                  : {}),
              };
              const saved = await request<MediaItem>(
                entry ? 'titles/' + entry.id : 'titles',
                entry ? 'PATCH' : 'POST',
                payload
              );
              await refreshRoom();
              if (saved.id) onChosen?.(saved.id);
              onClose();
              if (!quickStatus) navigate('/titles/' + saved.id + '/');
            });
          }}
        >
          <DialogContent dividers>
            <Stack gap={1.5}>
              <Stack direction="row" alignItems="center" justifyContent="space-between">
                <div className="editor-match-summary">
                  {matched && (
                    <span className="editor-art" aria-hidden="true">
                      <Poster item={matched} />
                    </span>
                  )}
                  <div className="editor-match-copy">
                    {matched ? (
                      <>
                        <strong>{display(matched)}</strong>
                        {matchedRussian && <span lang="ru">{matchedRussian}</span>}
                        <small>
                          {(matched.provider || matched.metadata?.provider || provider).toUpperCase()}
                        </small>
                      </>
                    ) : (
                      <span>Manual entry</span>
                    )}
                  </div>
                </div>
                <Button
                  size="small"
                  startIcon={<Search />}
                  onClick={() => {
                    setQuery(form.title);
                    setSearching(true);
                  }}
                >
                  Search {provider}
                </Button>
              </Stack>
              {field('title', 'Title', 'text', 250)}
              <div className="browse-form-grid">
                <TextField
                  select
                  label="Format"
                  size="small"
                  value={form.kind}
                  onChange={(e) => {
                    change('kind', e.target.value);
                    if (e.target.value !== selected?.kind) setSelected(undefined);
                  }}
                >
                  {Object.entries(formats).map(([k, v]) => (
                    <MenuItem key={k} value={k}>
                      {v}
                    </MenuItem>
                  ))}
                </TextField>
                {field('year', 'Year', 'number', undefined, 1870, 2200)}
                <TextField
                  select
                  label="Watch status"
                  size="small"
                  value={form.status}
                  onChange={(e) => change('status', e.target.value)}
                >
                  {Object.entries(statuses).map(([k, v]) => (
                    <MenuItem key={k} value={k}>
                      {v}
                    </MenuItem>
                  ))}
                </TextField>
                {field('watched_on', 'Last watched', 'date')}
                {form.kind === 'tv' && (
                  <>
                    {field('season', 'Season', 'number', undefined, 0, 999)}
                    {field('episode', 'Episode', 'number', undefined, 1, 9999)}
                  </>
                )}
              </div>
              <Accordion disableGutters elevation={0}>
                <AccordionSummary expandIcon={<ExpandMore />}>Additional details</AccordionSummary>
                <AccordionDetails>
                  <div className="browse-form-grid">
                    {field('original', 'Original or alternate title', 'text', 250)}
                    {field('audio', 'Audio or subtitles', 'text', 120)}
                    {field('franchise', 'Franchise', 'text', 120)}
                    {field('rezka_url', 'Rezka title URL', 'url', 400)}
                  </div>
                  <TextField
                    fullWidth
                    multiline
                    minRows={2}
                    size="small"
                    label="Notes"
                    value={form.notes}
                    sx={{ mt: 1 }}
                    onChange={(e) => change('notes', e.target.value)}
                    inputProps={{ maxLength: 5000 }}
                  />
                </AccordionDetails>
              </Accordion>
              {action.error && <Alert severity="error">{action.error}</Alert>}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={action.busy}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={action.busy}>
              {action.busy
                ? 'Saving…'
                : entry
                  ? 'Save changes'
                  : form.status === 'watchlist'
                    ? 'Save to Watch Later'
                    : 'Add to library'}
            </Button>
          </DialogActions>
        </Box>
      )}
    </Dialog>
  );
}
export function TitleEditor(props: Props) {
  return props.open ? (
    <EditorForm
      key={props.entry?.id || (props.preselect?.kind || '') + ':' + (props.preselect?.key || 'new')}
      {...props}
    />
  ) : null;
}
