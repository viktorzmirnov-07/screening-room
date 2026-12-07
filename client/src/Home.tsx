import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Skeleton, Typography } from '@mui/material';
import ArrowForward from '@mui/icons-material/ArrowForward';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import MovieFilterOutlined from '@mui/icons-material/MovieFilterOutlined';
import PlayCircleOutline from '@mui/icons-material/PlayCircleOutline';
import StarOutlineRounded from '@mui/icons-material/StarOutlineRounded';
import { HomeLibrary } from './Browse';
import { artwork } from './Media';
import { useRoom, type HomeRelease } from './state';
import { dateText, display, episodeText, formats, type MediaItem } from './browseData';
import { russianTitle } from './titleLanguage';
import { releaseEpisodes } from './releaseEpisodes';
import './home.css';

function FeaturedTitle({ item }: { item: MediaItem }) {
  const [loaded, setLoaded] = useState(''),
    [failed, setFailed] = useState('');
  const backdrop = artwork(item.metadata?.backdrop);
  const poster = artwork(item.metadata?.poster);
  const image = backdrop && failed !== backdrop ? backdrop : poster;
  const landscape = Boolean(image && image === backdrop);
  const hasImage = Boolean(image && failed !== image);
  const progress = episodeText(item.season, item.episode);
  const russian = russianTitle(item);
  return (
    <Card
      component="section"
      aria-labelledby="home-feature-title"
      variant="outlined"
      className={'home-spotlight' + (landscape ? ' with-backdrop' : '')}
    >
      {hasImage && (
        <div className="home-spotlight-art" aria-hidden="true">
          {loaded !== image && <Skeleton variant="rectangular" width="100%" height="100%" />}
          <img
            alt=""
            src={image}
            fetchPriority="high"
            onLoad={() => setLoaded(image!)}
            onError={() => setFailed(image!)}
          />
        </div>
      )}
      <div className="home-spotlight-copy">
        <span className="home-feature-label">
          <PlayCircleOutline fontSize="small" />
          {item.status === 'watching' ? 'Continue watching' : 'Last watched'}
        </span>
        <Typography variant="h4" component="h2" id="home-feature-title">
          {display(item)}
        </Typography>
        {russian && (
          <Typography className="home-alternate" variant="body2" lang="ru">
            {russian}
          </Typography>
        )}
        <Typography color="text.secondary" variant="body2">
          {[item.year, formats[item.kind], ...(item.metadata?.genres || []).slice(0, 2)]
            .filter(Boolean)
            .join(' · ')}
        </Typography>
        <div className="home-feature-actions">
          <Button
            component={Link}
            to={'/titles/' + item.id + '/'}
            variant="contained"
            endIcon={<ArrowForward />}
          >
            View title
          </Button>
          {progress && (
            <Typography variant="caption" color="text.secondary">
              Last watched <strong>{progress}</strong>
            </Typography>
          )}
        </div>
      </div>
    </Card>
  );
}

function CalendarRow({ release, entries }: { release: HomeRelease; entries: MediaItem[] }) {
  const code = releaseEpisodes(release.episodes, release);
  const rus = russianTitle({ title: release.title, id: release.id }, entries);
  const episodeName = release.episodes?.length === 1 ? release.episodes[0].name : undefined;
  const accessibleDate = dateText(release.date);
  const date = new Date(release.date + 'T12:00:00Z');
  const month = Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  return (
    <li>
      <Link className="home-next-link" to={'/titles/' + release.id + '/'}>
        <time dateTime={release.date} aria-label={accessibleDate} title={accessibleDate}>
          <span>{month}</span>
          <strong>{month ? Number(release.date.slice(-2)) : release.date}</strong>
        </time>
        <span className="home-next-copy">
          <strong>{release.title}</strong>
          <span className="home-next-meta">
            {code && <span className="home-episode-code">{code}</span>}
            <span>{release.type === 'Episode' && episodeName ? episodeName : release.type}</span>
          </span>
        </span>
        {rus && (
          <span className="home-next-alt" lang="ru">
            {rus}
          </span>
        )}
      </Link>
    </li>
  );
}

export default function Home() {
  const room = useRoom();
  const entries = room.entries.filter((e) => e.status !== 'watchlist');
  const watching = entries.filter((e) => e.status === 'watching');
  const feature = watching[0] || entries[0];
  const nextTitles = new Set<number>();
  const agenda = [...room.home_releases]
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter(({ id }) => {
      if (nextTitles.has(id)) return false;
      nextTitles.add(id);
      return true;
    })
    .slice(0, 4);

  return (
    <>
      <div className="page-heading home-heading">
        <Typography variant="h4" component="h1">
          Your screening room
        </Typography>
        <div className="home-library-counts">
          <span>
            <MovieFilterOutlined />
            {entries.length} titles
          </span>
          <span>
            <PlayCircleOutline />
            {watching.length} watching
          </span>
          <span>
            <StarOutlineRounded />
            {entries.filter((e) => e.rating).length} rated
          </span>
        </div>
      </div>
      <div className={'home-dashboard' + (feature ? '' : ' calendar-only')}>
        {feature && <FeaturedTitle item={feature} />}
        <Card
          component="section"
          variant="outlined"
          className="home-next"
          aria-labelledby="home-next-heading"
        >
          <div className="home-next-header">
            <Typography variant="h6" component="h2" id="home-next-heading">
              <CalendarMonthOutlined fontSize="small" />
              Coming up
            </Typography>
            <Button component={Link} to="/upcoming/" endIcon={<ArrowForward />}>
              Calendar
            </Button>
          </div>
          {agenda.length > 0 ? (
            <ul>
              {agenda.map((r) => (
                <CalendarRow release={r} entries={entries} key={r.id} />
              ))}
            </ul>
          ) : (
            <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
              No upcoming dates saved for your library.
            </Typography>
          )}
          <Button className="home-research-link" component={Link} to="/research/?view=library">
            Library release check
          </Button>
        </Card>
      </div>
      <HomeLibrary />
    </>
  );
}
