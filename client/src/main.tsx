import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { Alert, Button, CssBaseline, LinearProgress, ThemeProvider, createTheme } from '@mui/material';
import { roomApi, store } from './state';
import { Navigation } from './Navigation';
import { PageSkeleton } from './PageSkeleton';
import './interface.css';
import { SearchPage } from './Search';
import { message } from './browseData';
import './screening.css';
const browse = () => import('./Browse'),
  taste = () => import('./Taste');
const Home = lazy(() => import('./Home')),
  Library = lazy(() => browse().then((m) => ({ default: m.LibraryPage })));
const Later = lazy(() => browse().then((m) => ({ default: m.WatchLaterPage }))),
  Title = lazy(() => browse().then((m) => ({ default: m.TitlePage })));
const Catalog = lazy(() => browse().then((m) => ({ default: m.CatalogPage }))),
  Person = lazy(() => browse().then((m) => ({ default: m.PersonPage })));
const Franchise = lazy(() => browse().then((m) => ({ default: m.FranchisePage }))),
  Genre = lazy(() => browse().then((m) => ({ default: m.GenrePage })));
const Editor = lazy(() => browse().then((m) => ({ default: m.TitleEditor })));
const Taste = lazy(() => taste().then((m) => ({ default: m.TastePage }))),
  Rate = lazy(() => taste().then((m) => ({ default: m.RatePage }))),
  Tournament = lazy(() => taste().then((m) => ({ default: m.TournamentPage }))),
  Picks = lazy(() => taste().then((m) => ({ default: m.PicksPage })));
const Upcoming = lazy(() => import('./Upcoming').then((m) => ({ default: m.UpcomingPage }))),
  Research = lazy(() => import('./Research').then((m) => ({ default: m.ResearchPage }))),
  Settings = lazy(() => import('./Settings').then((m) => ({ default: m.SettingsPage })));
const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#c9d5e4' },
    secondary: { main: '#adc4d9' },
    background: { default: '#101214', paper: '#191c20' },
    divider: '#343940',
    text: { primary: '#edf0f3', secondary: '#a6b1be' },
    error: { main: '#ff9595' },
  },
  typography: {
    fontFamily: '"Segoe UI", system-ui, sans-serif',
    button: { textTransform: 'none', fontWeight: 600 },
    h4: { fontSize: 'clamp(1.65rem, 2.2vw, 2.15rem)', fontWeight: 700, letterSpacing: '-.025em' },
    h5: { fontWeight: 650 },
    h6: { fontSize: '1.08rem', fontWeight: 650 },
    subtitle2: { fontWeight: 650 },
  },
  shape: { borderRadius: 8 },
  components: {
    MuiButton: { defaultProps: { size: 'small', disableElevation: true } },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiTabs: { styleOverrides: { root: { minHeight: 38 } } },
    MuiTab: { styleOverrides: { root: { minHeight: 38, padding: '7px 14px' } } },
    MuiAccordion: {
      defaultProps: { disableGutters: true, elevation: 0 },
      styleOverrides: { root: { border: '1px solid #343940', backgroundImage: 'none' } },
    },
    MuiCard: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
});
function Shell() {
  const room = roomApi.useRoomQuery(),
    [edit, setEdit] = useState(false),
    loc = useLocation();
  useEffect(() => {
    if (!loc.hash) window.scrollTo(0, 0);
  }, [loc.pathname, loc.hash]);
  if (!room.data)
    return (
      <div className="screening-workspace">
        <Navigation loading onAdd={() => {}} />
        <main id="screen" className="site-content">
          {room.error ? (
            <Alert severity="error" action={<Button onClick={() => void room.refetch()}>Retry</Button>}>
              {message(room.error)}
            </Alert>
          ) : (
            <PageSkeleton path={loc.pathname} />
          )}
        </main>
      </div>
    );
  return (
    <div className="screening-workspace">
      <Navigation onAdd={() => setEdit(true)} preview={room.data.preview} />
      <main id="screen" className="site-content">
        <div className="route-surface" key={loc.pathname}>
          <Suspense fallback={<PageSkeleton path={loc.pathname} />}>
            <Routes>
              <Route index element={<Home />} />
              <Route path="library" element={<Library />} />
              <Route path="watch-later" element={<Later />} />
              <Route path="titles/:id" element={<Title />} />
              <Route path="catalog/:provider/:kind/:key" element={<Catalog />} />
              <Route path="people/:provider/:key" element={<Person />} />
              <Route path="franchises/:group/:key" element={<Franchise />} />
              <Route path="genres/:key" element={<Genre />} />
              <Route path="search" element={<SearchPage />} />
              <Route path="upcoming" element={<Upcoming />} />
              <Route path="research" element={<Research />} />
              <Route path="settings" element={<Settings />} />
              <Route path="taste" element={<Taste />} />
              <Route path="taste/rate" element={<Rate />} />
              <Route path="taste/tournament" element={<Tournament />} />
              <Route path="taste/recommendations" element={<Picks />} />
              <Route
                path="*"
                element={
                  <Alert severity="info">
                    Page not found. <Link to="/library/">Open library</Link>
                  </Alert>
                }
              />
            </Routes>
          </Suspense>
        </div>
        {edit && (
          <Suspense fallback={<LinearProgress aria-label="Opening editor" />}>
            <Editor open onClose={() => setEdit(false)} />
          </Suspense>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter basename="/screening">
        <Shell />
      </BrowserRouter>
    </ThemeProvider>
  </Provider>
);
