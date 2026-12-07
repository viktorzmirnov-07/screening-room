type ReleaseEpisode = { season?: number; number?: number | null };

export function releaseEpisodes(
  episodes: readonly ReleaseEpisode[] = [],
  fallback?: { season?: number; episode?: number }
) {
  const seasons = new Map<number | undefined, Set<number>>();
  const known = episodes.some((e) => Number.isInteger(e.number))
    ? episodes
    : [{ season: fallback?.season, number: fallback?.episode }];
  for (const { season, number } of known) {
    if (number == null || !Number.isInteger(number)) continue;
    const numbers = seasons.get(season) ?? new Set<number>();
    numbers.add(number);
    seasons.set(season, numbers);
  }
  const twoDigits = (n: number) => String(n).padStart(2, '0');
  return [...seasons]
    .sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
    .map(([season, numbers]) => {
      const ranges: { first: number; last: number }[] = [];
      for (const n of [...numbers].sort((a, b) => a - b)) {
        const last = ranges.at(-1);
        if (last && n === last.last + 1) last.last = n;
        else ranges.push({ first: n, last: n });
      }
      const episodes = ranges.map(({ first, last }) =>
        first === last ? 'E' + twoDigits(first) : 'E' + twoDigits(first) + '–E' + twoDigits(last)
      );
      return (season == null ? '' : 'S' + twoDigits(season) + ' ') + episodes.join(', ');
    })
    .join(' · ');
}
