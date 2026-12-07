import { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  Tooltip,
} from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import PlayCircleOutlineRounded from '@mui/icons-material/PlayCircleOutlineRounded';
import CheckCircleOutlineRounded from '@mui/icons-material/CheckCircleOutlineRounded';
import BookmarkBorderRounded from '@mui/icons-material/BookmarkBorderRounded';
import PauseCircleOutlineRounded from '@mui/icons-material/PauseCircleOutlineRounded';
import RemoveCircleOutlineRounded from '@mui/icons-material/RemoveCircleOutlineRounded';
import DoneAllRounded from '@mui/icons-material/DoneAllRounded';
import HistoryRounded from '@mui/icons-material/HistoryRounded';
import { request, refreshRoom } from './state';
import { cardStatus, cardStatuses, display, statuses, useTitleAction, type MediaItem } from './browseData';

const watchIcons = {
  watching: { icon: PlayCircleOutlineRounded, color: '#a9d2f8' },
  watched: { icon: CheckCircleOutlineRounded, color: '#9dd8b3' },
  'caught-up': { icon: DoneAllRounded, color: '#a7ded3' },
  watchlist: { icon: BookmarkBorderRounded, color: '#d0bdec' },
  paused: { icon: PauseCircleOutlineRounded, color: '#e7c386' },
  dropped: { icon: RemoveCircleOutlineRounded, color: '#efa3a3' },
  unconfirmed: { icon: HistoryRounded, color: '#b7c0ce' },
};

function WatchStatusLabel({ value }: { value: string }) {
  const { icon: Icon, color } = watchIcons[value as keyof typeof watchIcons] || watchIcons.unconfirmed;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}>
      <Icon aria-hidden="true" sx={{ fontSize: '1rem', color }} />
      {statuses[value] || cardStatuses[value] || value}
    </span>
  );
}

export function WatchStatus({ item, onSaved }: { item: MediaItem; onSaved?: () => unknown }) {
  const action = useTitleAction();
  const status = cardStatus(item);
  const value = status === 'finished' ? 'watched' : status;
  const choices = Object.entries(statuses).filter(([key]) => key !== 'logged');
  return (
    <FormControl size="small">
      <Select
        value={value}
        disabled={action.busy}
        renderValue={(selected) => <WatchStatusLabel value={selected} />}
        inputProps={{ 'aria-label': 'Watch status for ' + display(item) }}
        onChange={(e) => {
          const status = String(e.target.value);
          void action.run(async () => {
            await request('titles/' + item.id + '/status', 'PATCH', { status });
            await refreshRoom();
            await onSaved?.();
          });
        }}
      >
        {!choices.some(([key]) => key === value) && (
          <MenuItem value={value} disabled>
            <WatchStatusLabel value={value} />
          </MenuItem>
        )}
        {choices.map(([key]) => (
          <MenuItem key={key} value={key}>
            <WatchStatusLabel value={key} />
          </MenuItem>
        ))}
      </Select>
      {action.error && <Alert severity="error">{action.error}</Alert>}
    </FormControl>
  );
}
export function RemoveTitle({ item, onRemoved }: { item: MediaItem; onRemoved?: () => void }) {
  const [open, setOpen] = useState(false),
    action = useTitleAction();
  const target = item.status === 'watchlist' ? 'Watch Later' : 'library',
    label = 'Remove from ' + target;
  return (
    <>
      <Tooltip title={label}>
        <IconButton size="small" aria-label={label + ' · ' + display(item)} onClick={() => setOpen(true)}>
          <DeleteOutline fontSize="small" />
        </IconButton>
      </Tooltip>
      <Dialog open={open} onClose={() => !action.busy && setOpen(false)}>
        <DialogTitle>Remove {display(item)}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {target === 'library'
              ? 'Remove this title and its viewing history from your library?'
              : 'Remove this title from Watch Later?'}
          </DialogContentText>
          {action.error && <Alert severity="error">{action.error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button autoFocus disabled={action.busy} onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            color="error"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await request('titles/' + item.id, 'DELETE');
                setOpen(false);
                await refreshRoom();
                onRemoved?.();
              })
            }
          >
            Remove
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
