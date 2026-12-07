import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  AppBar,
  Button,
  Chip,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Skeleton,
  Tooltip,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import MenuOutlined from '@mui/icons-material/MenuOutlined';
import Close from '@mui/icons-material/Close';
import MovieFilterOutlined from '@mui/icons-material/MovieFilterOutlined';
import HomeOutlined from '@mui/icons-material/HomeOutlined';
import VideoLibraryOutlined from '@mui/icons-material/VideoLibraryOutlined';
import BookmarkBorder from '@mui/icons-material/BookmarkBorder';
import EventOutlined from '@mui/icons-material/EventOutlined';
import ManageSearch from '@mui/icons-material/ManageSearch';
import StarBorder from '@mui/icons-material/StarBorder';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import Add from '@mui/icons-material/Add';
import { GlobalSearch } from './Search';

const pages = [
  { path: '/', label: 'Home', icon: HomeOutlined },
  { path: '/library/', label: 'Library', icon: VideoLibraryOutlined },
  { path: '/watch-later/', label: 'Watch Later', icon: BookmarkBorder },
  { path: '/upcoming/', label: 'Upcoming', icon: EventOutlined },
  { path: '/research/', label: 'Release research', icon: ManageSearch },
  { path: '/taste/', label: 'My taste', icon: StarBorder },
  { path: '/settings/', label: 'Settings', icon: SettingsOutlined },
];
export function Navigation({
  onAdd,
  loading = false,
  preview = false,
}: {
  onAdd: () => void;
  loading?: boolean;
  preview?: boolean;
}) {
  const desktop = useMediaQuery(useTheme().breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  useEffect(() => {
    setOpen(false);
  }, [pathname, search, desktop]);
  return (
    <>
      <Drawer
        variant={desktop ? 'permanent' : 'temporary'}
        open={desktop || open}
        onClose={() => setOpen(false)}
        slotProps={{
          paper: {
            className: 'screening-sidebar',
            ...(desktop ? {} : { 'aria-label': 'Screening Room menu' }),
          },
        }}
      >
        <div className="sidebar-brand">
          <Link className="brand" to="/" onClick={() => setOpen(false)}>
            <MovieFilterOutlined />
            <strong>Screening Room</strong>
          </Link>
          {!desktop && (
            <IconButton aria-label="Close navigation" onClick={() => setOpen(false)} size="small">
              <Close fontSize="small" />
            </IconButton>
          )}
        </div>
        <List component="nav" id="screening-navigation" aria-label="Primary" dense>
          {pages.map(({ path, label, icon: Icon }) => (
            <ListItemButton
              component={NavLink}
              to={path}
              key={path}
              data-section={path.split('/')[1] || 'home'}
              end={path === '/'}
              onClick={() => setOpen(false)}
            >
              <ListItemIcon>
                <Icon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary={label} />
            </ListItemButton>
          ))}
        </List>
      </Drawer>
      <AppBar position="static" elevation={0} color="transparent" component="header">
        <Toolbar disableGutters className="topbar">
          {!desktop && (
            <Tooltip title="Open menu">
              <IconButton
                aria-label="Open navigation"
                aria-expanded={open}
                aria-controls={open ? 'screening-navigation' : undefined}
                onClick={() => setOpen(true)}
              >
                <MenuOutlined />
              </IconButton>
            </Tooltip>
          )}
          {loading ? (
            <Skeleton variant="rounded" height={36} className="global-search" aria-label="Loading search" />
          ) : (
            <GlobalSearch />
          )}
          {preview && <Chip label="Preview" size="small" variant="outlined" className="preview-chip" />}
          <Button
            className="add-title"
            aria-label="Add title"
            title="Add title"
            variant="contained"
            startIcon={<Add />}
            onClick={onAdd}
            disabled={loading}
          >
            <span className="add-title-text">Add title</span>
          </Button>
        </Toolbar>
      </AppBar>
    </>
  );
}
