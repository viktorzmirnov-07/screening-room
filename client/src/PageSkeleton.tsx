import Skeleton from '@mui/material/Skeleton';

export function PageSkeleton({ path }: { path: string }) {
  const section = path.split('/').filter(Boolean)[0] || 'home';
  const grid = ['home', 'library', 'watch-later', 'franchises', 'genres', 'upcoming'].includes(section);
  const hero = ['titles', 'catalog', 'people', 'home'].includes(section);
  return (
    <div className="page-skeleton" role="status" aria-label="Loading page" aria-busy="true">
      <Skeleton variant="rounded" height={30} width="min(245px, 68%)" />
      {hero && (
        <div className="skeleton-summary">
          <Skeleton variant="rounded" width={88} height={132} />
          <div>
            <Skeleton width="64%" height={32} />
            <Skeleton width="83%" />
            <Skeleton width="51%" />
          </div>
        </div>
      )}
      {grid ? (
        <div className="skeleton-library">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}>
              <Skeleton variant="rounded" style={{ aspectRatio: '2 / 3', height: 'auto' }} />
              <Skeleton width="82%" height={24} />
              <Skeleton width="49%" height={16} />
            </div>
          ))}
        </div>
      ) : (
        <div className="skeleton-rows">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} variant="rounded" height={44} />
          ))}
        </div>
      )}
    </div>
  );
}
