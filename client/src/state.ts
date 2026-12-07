import { configureStore } from '@reduxjs/toolkit';
import { createApi, fetchBaseQuery, skipToken } from '@reduxjs/toolkit/query/react';
import browse from './browsePreferences';
import type { Episode, MediaItem } from './browseData';

export interface HomeRelease {
  id: number;
  date: string;
  title: string;
  type: string;
  season?: number;
  episode?: number;
  episodes?: Episode[];
}
export interface RoomState {
  entries: MediaItem[];
  home_releases: HomeRelease[];
  tmdb: boolean;
  openai: boolean;
  region: string;
  regions: Record<string, string>;
  local_setup: boolean;
  preview: boolean;
}
const endpoint = (path: string) => path.replace(/^\/?(?:api\/)?/, '');
export const roomApi = createApi({
  reducerPath: 'screeningApi',
  baseQuery: fetchBaseQuery({ baseUrl: '/screening/api/', credentials: 'same-origin' }),
  tagTypes: ['Room', 'Membership'],
  endpoints: (builder) => ({
    room: builder.query<RoomState, void>({ query: () => 'state', providesTags: ['Room'] }),
    read: builder.query<any, string>({
      query: endpoint,
      providesTags: (_result, _error, path) =>
        /^(titles|catalog|calendar|franchises|people\/|genres|tournament|recommendations)/.test(
          endpoint(path)
        )
          ? ['Membership']
          : [],
    }),
    action: builder.mutation<any, { path: string; method: string; body?: unknown }>({
      query: ({ path, method, body }) => ({ url: endpoint(path), method, body }),
    }),
  }),
});
export const store = configureStore({
  reducer: { [roomApi.reducerPath]: roomApi.reducer, browse },
  middleware: (getDefault) => getDefault().concat(roomApi.middleware),
});
export const useRoom = () => roomApi.useRoomQuery().data!;
export function useApi<T = any>(path: string | null) {
  const result = roomApi.useReadQuery(path === null ? skipToken : endpoint(path));
  return { ...result, data: result.currentData as T | undefined };
}
export async function request<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const action = store.dispatch(roomApi.endpoints.action.initiate({ path, method, body }));
  try {
    return (await action.unwrap()) as T;
  } finally {
    action.reset();
  }
}
export async function refreshRoom() {
  store.dispatch(roomApi.util.invalidateTags(['Membership']));
  const state = store.dispatch(
    roomApi.endpoints.room.initiate(undefined, { forceRefetch: true, subscribe: false })
  );
  await state.unwrap();
}

// Credential values should never become arguments in the Redux action history.
export async function saveConnection(service: 'openai' | 'tmdb', token: string) {
  const response = await fetch('/screening/api/settings', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ service, token }),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    throw new Error(details?.error || 'Unable to save this connection.');
  }
  await refreshRoom();
}
