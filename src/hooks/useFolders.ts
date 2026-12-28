import { useCallback, useEffect, useState } from 'react';
import {
  createFolder,
  listFolders,
  softDeleteFolder,
  subscribeDbBroadcast,
  updateFolder,
} from '../db/indexedDb';
import type { Folder } from '../types/note';
import { FOLDER_COLORS } from '../utils/subjects';
import { syncService } from '../services/syncService';

export function useFolders() {
  const [folders, setFolders] = useState<Folder[]>([]);

  const reload = useCallback(async () => {
    const all = await listFolders();
    setFolders(all.filter((f) => !f.deleted));
  }, []);

  useEffect(() => {
    void reload();
    const unsubDb = subscribeDbBroadcast((msg) => {
      if (msg.kind === 'folders' || msg.kind === 'all') {
        void reload();
      }
    });
    const unsubSync = syncService.onDataChanged(() => {
      void reload();
    });
    return () => {
      unsubDb();
      unsubSync();
    };
  }, [reload]);

  const addFolder = useCallback(
    async (name: string, color?: string) => {
      const picked =
        color || FOLDER_COLORS[folders.length % FOLDER_COLORS.length];
      const created = await createFolder(name, picked);
      await reload();
      void syncService.syncNow();
      return created;
    },
    [folders.length, reload],
  );

  const renameFolder = useCallback(
    async (id: string, name: string, color?: string) => {
      await updateFolder(id, { name, color });
      await reload();
      void syncService.syncNow();
    },
    [reload],
  );

  const removeFolder = useCallback(
    async (id: string) => {
      await softDeleteFolder(id);
      await reload();
      void syncService.syncNow();
    },
    [reload],
  );

  return {
    folders,
    reloadFolders: reload,
    addFolder,
    renameFolder,
    removeFolder,
  };
}
