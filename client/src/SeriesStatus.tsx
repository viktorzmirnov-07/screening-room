import { useState } from 'react';
import { Chip, IconButton, Tooltip } from '@mui/material';
import SportsScoreRounded from '@mui/icons-material/SportsScoreRounded';
import LiveTvRounded from '@mui/icons-material/LiveTvRounded';
import HelpOutlineRounded from '@mui/icons-material/HelpOutlineRounded';

const productionStates = {
  ended: {
    label: 'Finished airing',
    description: 'Finished airing. No further episodes are expected.',
    color: '#dbcaef',
    icon: SportsScoreRounded,
  },
  continuing: {
    label: 'Ongoing series',
    description: 'This series is ongoing. More episodes may follow.',
    color: '#a2ded0',
    icon: LiveTvRounded,
  },
  unknown: {
    label: 'Status unknown',
    description: 'The production status of this series is unconfirmed.',
    color: '#d0d5dd',
    icon: HelpOutlineRounded,
  },
};

export function SeriesStatus({ state, compact = false }: { state?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const status =
    state === 'ended' || state === 'continuing' ? productionStates[state] : productionStates.unknown;
  const Icon = status.icon;
  if (compact)
    return (
      <Tooltip
        title={status.description}
        describeChild
        open={open}
        enterTouchDelay={0}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
      >
        <IconButton
          className="series-production-icon"
          size="small"
          aria-label={'Series status: ' + status.label}
          sx={{ color: status.color }}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
        >
          <Icon fontSize="small" aria-hidden="true" />
        </IconButton>
      </Tooltip>
    );
  return (
    <Tooltip title={status.description} describeChild>
      <Chip
        className="series-production"
        label={status.label}
        icon={<Icon aria-hidden="true" />}
        size="small"
        sx={{
          height: 22,
          maxWidth: '100%',
          bgcolor: '#181c22f2',
          color: status.color,
          border: '1px solid #464c57',
          fontWeight: 600,
          fontSize: '.69rem',
          '& .MuiChip-icon': { color: 'inherit', fontSize: 14, ml: 0.7 },
          '& .MuiChip-label': { px: 0.75 },
        }}
      />
    </Tooltip>
  );
}
