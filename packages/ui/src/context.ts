import { createContext, useContext } from 'react';
import type { Db } from '@smartscan/api';
import type { Platform } from './platform';
import type { Archive } from './state';

export interface Ctx {
  db: Db;
  platform: Platform;
  archive: Archive;
  notify: (msg: string) => void;
}
export const AppContext = createContext<Ctx | null>(null);
export function useApp(): Ctx {
  const c = useContext(AppContext);
  if (!c) throw new Error('AppContext fehlt');
  return c;
}
