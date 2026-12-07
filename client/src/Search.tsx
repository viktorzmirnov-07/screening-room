import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Autocomplete,
  Avatar,
  CircularProgress,
  InputAdornment,
  List,
  ListItemButton,
  Skeleton,
  TextField,
  Typography,
} from '@mui/material';
import Search from '@mui/icons-material/Search';
import VideoLibraryOutlined from '@mui/icons-material/VideoLibraryOutlined';
import BookmarkBorder from '@mui/icons-material/BookmarkBorder';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import PersonOutline from '@mui/icons-material/PersonOutline';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import ArrowForward from '@mui/icons-material/ArrowForward';
import { useRoom, useApi } from './state';
import { artwork } from './Media';
import { display, formats } from './browseData';
import { russianTitle } from './titleLanguage';
import './search-page.css';

const groups = { Library: VideoLibraryOutlined, 'Watch Later': BookmarkBorder, People: GroupsOutlined };
type Group = keyof typeof groups;
interface Result {
  label: string;
  subtitle?: string;
  detail: string;
  group: Group | 'Search';
  path: string;
  image?: string;
}
interface Credit {
  key: string;
  provider: string;
  name: string;
  photo?: string;
  department?: string;
  roles?: string[];
  known_for?: string[];
}
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ё', 'е');
function useResults(query: string) {
  const room = useRoom();
  const term = query.trim();
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 350);
    return () => clearTimeout(timer);
  }, [term]);
  const active = debounced === term && term.length >= 2;
  const path = 'people-search?q=' + encodeURIComponent(debounced);
  const local = useApi<Credit[]>(active ? path : null);
  const remote = useApi<Credit[]>(active && room.tmdb && term.length >= 3 ? path + '&source=tmdb' : null);
  const results = useMemo(() => {
    const q = fold(term);
    if (!q) return [];
    const titles = room.entries.flatMap((entry): Result[] => {
      const label = display(entry);
      const subtitle = russianTitle(entry);
      if (
        ![label, subtitle, entry.title, entry.original, entry.metadata?.original_title].some(
          (name) => name && fold(name).includes(q)
        )
      )
        return [];
      return [
        {
          label,
          subtitle,
          detail: [entry.year, formats[entry.kind]].filter(Boolean).join(' · '),
          path: '/titles/' + entry.id + '/',
          group: entry.status === 'watchlist' ? 'Watch Later' : 'Library',
          image: artwork(entry.metadata?.poster),
        },
      ];
    });
    const people = new Map<string, Result>();
    for (const p of [...(local.data || []), ...(remote.data || [])]) {
      const path = '/people/' + p.provider + '/' + p.key + '/';
      const previous = people.get(path);
      const role = p.roles?.join(', ') || p.department;
      const detail = [role, ...(p.known_for || []).slice(0, 2)].filter(Boolean).join(' · ');
      if (!previous)
        people.set(path, { label: p.name, path, group: 'People', detail, image: artwork(p.photo) });
      else if (!previous.image) previous.image = artwork(p.photo);
    }
    return [...titles, ...people.values()];
  }, [room.entries, term, local.data, remote.data]);
  return {
    results,
    loading: term.length >= 2 && (!active || local.isFetching || remote.isFetching),
    error: local.error || remote.error,
  };
}
function ResultContent({ result }: { result: Result }) {
  return (
    <>
      <Avatar
        className="search-thumb"
        src={result.image}
        variant="rounded"
        aria-hidden="true"
        imgProps={{ loading: 'lazy', alt: '' }}
      >
        {result.group === 'People' ? <PersonOutline fontSize="small" /> : <MovieOutlined fontSize="small" />}
      </Avatar>
      <span className="search-copy">
        <strong>{result.label}</strong>
        {result.subtitle && (
          <span lang="ru" className="search-alternate">
            {result.subtitle}
          </span>
        )}
        {result.detail && <small>{result.detail}</small>}
      </span>
    </>
  );
}
export function GlobalSearch() {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { results, loading } = useResults(query);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focus(e: KeyboardEvent) {
      if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(
          e.target instanceof Element &&
          e.target.closest('input,textarea,[contenteditable=true],[role=dialog]')
        )
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  const options: Result[] = [];
  if (query.trim()) {
    for (const group of Object.keys(groups) as Group[])
      options.push(...results.filter((r) => r.group === group).slice(0, 3));
    options.push({
      group: 'Search',
      label: 'See all results',
      path: '/search/?q=' + encodeURIComponent(query.trim()),
      detail: '',
    });
  }
  return (
    <Autocomplete<Result, false, false, true>
      freeSolo
      size="small"
      className="global-search"
      value={null}
      inputValue={query}
      loading={loading}
      onInputChange={(_, value, reason) => {
        if (reason !== 'reset') setQuery(value);
      }}
      onChange={(_, value) => {
        if (!value || (typeof value === 'string' && !value.trim())) return;
        setQuery('');
        navigate(typeof value === 'string' ? '/search/?q=' + encodeURIComponent(value.trim()) : value.path);
      }}
      options={options}
      filterOptions={(x) => x}
      groupBy={(o) => o.group}
      getOptionLabel={(o) => (typeof o === 'string' ? o : o.label)}
      getOptionKey={(o) => (typeof o === 'string' ? o : o.path)}
      slotProps={{ paper: { className: 'search-menu' } }}
      renderGroup={({ key, group, children }) => (
        <li key={key}>
          {group !== 'Search' && <div className="search-menu-group">{group}</div>}
          <ul className="search-menu-items">{children}</ul>
        </li>
      )}
      renderOption={(props, result) => {
        const { key, ...rest } = props;
        return (
          <li key={key} {...rest}>
            {result.group === 'Search' ? (
              <span className="see-results">
                {result.label}
                <ArrowForward fontSize="small" />
              </span>
            ) : (
              <ResultContent result={result} />
            )}
          </li>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          inputRef={input}
          placeholder="Search titles and people"
          inputProps={{ ...params.inputProps, maxLength: 150, 'aria-label': 'Search titles and people' }}
          InputProps={{
            ...params.InputProps,
            startAdornment: (
              <InputAdornment position="start">
                {loading ? (
                  <CircularProgress size={17} aria-label="Searching people" />
                ) : (
                  <Search fontSize="small" />
                )}
              </InputAdornment>
            ),
          }}
        />
      )}
    />
  );
}
export function SearchPage() {
  const [params] = useSearchParams();
  const query = (params.get('q') || '').trim().slice(0, 150);
  const { results, error, loading } = useResults(query);
  return (
    <div className="search-page">
      <Typography variant="h4" component="h1">
        Search{query && ' · ' + query}
      </Typography>
      {!!error && <Alert severity="warning">Some people results are unavailable.</Alert>}
      {(Object.keys(groups) as Group[]).map((group) => {
        const items = results.filter((r) => r.group === group);
        const pending = group === 'People' && loading;
        const Icon = groups[group];
        if (!items.length && !pending) return null;
        return (
          <section key={group} className="search-group" data-group={group} aria-label={group}>
            <div className="search-group-heading">
              <Icon fontSize="small" aria-hidden="true" />
              <Typography variant="h6" component="h2">
                {group}
              </Typography>
              {items.length > 0 && <span className="search-count">{items.length}</span>}
              {pending && items.length > 0 && <CircularProgress size={15} aria-label="Searching people" />}
            </div>
            {items.length > 0 && (
              <List className="search-grid" disablePadding>
                {items.map((r) => (
                  <li key={r.path}>
                    <ListItemButton component={Link} to={r.path} className="search-row">
                      <ResultContent result={r} />
                    </ListItemButton>
                  </li>
                ))}
              </List>
            )}
            {pending && !items.length && (
              <div className="search-grid" role="status" aria-label="Searching people">
                {[0, 1, 2].map((n) => (
                  <div key={n} className="search-row search-placeholder">
                    <Skeleton variant="rounded" width={40} height={46} />
                    <div>
                      <Skeleton width="65%" />
                      <Skeleton width="84%" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
      {!results.length && !loading && (
        <Typography className="search-empty" color="text.secondary">
          {query ? 'No matching titles or people.' : 'Enter a title, actor, or director in the search field.'}
        </Typography>
      )}
    </div>
  );
}
