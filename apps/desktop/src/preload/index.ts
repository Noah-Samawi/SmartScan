import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

// Schmale, typisierte Brücke zwischen Oberfläche und Hauptprozess
const api = {
  listScanners: () => ipcRenderer.invoke('scanners:list'),
  scan: (id: string, options: unknown) => ipcRenderer.invoke('scanners:scan', id, options),
  exportArchive: (items: unknown, mode: string, name: string) => ipcRenderer.invoke('export:run', items, mode, name),
  chooseMirrorFolder: () => ipcRenderer.invoke('mirror:choose'),
  mirrorArchive: (items: unknown, target: string) => ipcRenderer.invoke('mirror:run', items, target),
  chooseWatchFolder: () => ipcRenderer.invoke('watch:choose'),
  watchFolder: (path: string | null, onFile: (file: unknown) => void) => {
    const listener = (_e: IpcRendererEvent, file: unknown) => onFile(file);
    ipcRenderer.on('watch:file', listener);
    void ipcRenderer.invoke('watch:start', path);
    return () => {
      ipcRenderer.removeListener('watch:file', listener);
      void ipcRenderer.invoke('watch:start', null);
    };
  },
  printPdf: (url: string) => ipcRenderer.invoke('print:pdf', url),
  openUrl: (url: string) => ipcRenderer.invoke('open:url', url),
};

contextBridge.exposeInMainWorld('smartscan', api);
export type DesktopApi = typeof api;
