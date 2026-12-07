import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

type View = 'grid' | 'list';
export interface BrowsePreferences {
  view: View;
  hideFinished: boolean;
  library: { kind: string; status: string; sort: string };
  later: { kind: string; sort: string };
}
function initial(): BrowsePreferences {
  let view: View = 'grid',
    hideFinished = false;
  try {
    if (localStorage.getItem('screening.libraryView') === 'list') view = 'list';
    hideFinished = localStorage.getItem('screening.libraryHideFinished') === 'true';
  } catch {}
  return {
    view,
    hideFinished,
    library: { kind: '', status: '', sort: 'recent' },
    later: { kind: '', sort: 'added' },
  };
}
const slice = createSlice({
  name: 'browse',
  initialState: initial,
  reducers: {
    setView(state, { payload }: PayloadAction<View>) {
      state.view = payload;
    },
    setHideFinished(state, { payload }: PayloadAction<boolean>) {
      state.hideFinished = payload;
      if (payload && state.library.status === 'finished') state.library.status = '';
    },
    setKind(state, { payload }: PayloadAction<{ scope: 'library' | 'later'; kind: string }>) {
      state[payload.scope].kind = payload.kind;
    },
    setSort(state, { payload }: PayloadAction<{ scope: 'library' | 'later'; sort: string }>) {
      state[payload.scope].sort = payload.sort;
    },
    setStatus(state, { payload }: PayloadAction<string>) {
      state.library.status = payload;
      if (payload === 'finished') state.hideFinished = false;
    },
  },
});
export const { setView, setKind, setHideFinished, setSort, setStatus } = slice.actions;
export default slice.reducer;
