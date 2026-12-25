import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { listScanners, scan } from './scanners';
import { exportFolder, exportZip, mirror, watchFolder, type DownloadItem } from './files';

let win: BrowserWindow | null = null;

// Liefert die Texterkennung aus der App aus, weil Seiten unter file:// keine Dateien nachladen dürfen
protocol.registerSchemesAsPrivileged([
  { scheme: 'smartscan-assets', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
function serveOcrAssets() {
  protocol.handle('smartscan-assets', async (req) => {
    const file = new URL(req.url).pathname.slice(1);
    if (!/^[\w.-]+\.(?:js|gz)$/.test(file)) return new Response(null, { status: 404 });
    const res = await net.fetch(pathToFileURL(join(__dirname, '../renderer/ocr', file)).href);
    return new Response(res.body, {
      status: res.status,
      headers: { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream', 'Access-Control-Allow-Origin': '*' },
    });
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    backgroundColor: '#111317',
    title: 'SmartScan DMS',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
}

ipcMain.handle('scanners:list', () => listScanners());
ipcMain.handle('scanners:scan', (_e, id: string, options) => scan(id, options));

ipcMain.handle('export:run', async (_e, items: DownloadItem[], mode: 'folder' | 'zip', name: string) => {
  if (mode === 'zip') {
    const res = await dialog.showSaveDialog(win!, {
      title: 'Als ZIP speichern',
      defaultPath: join(app.getPath('downloads'), `${name}.zip`),
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    return res.canceled || !res.filePath ? null : exportZip(items, res.filePath);
  }
  const res = await dialog.showOpenDialog(win!, {
    title: 'Zielordner wählen',
    defaultPath: app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  // Beim Export eines einzelnen Ordners beginnt die Struktur bereits mit dessen Namen
  return exportFolder(items, items.every((i) => i.relativePath.startsWith(`${name}/`)) ? res.filePaths[0] : join(res.filePaths[0], name));
});

const chooseDir = async (title: string) => {
  const res = await dialog.showOpenDialog(win!, { title, properties: ['openDirectory', 'createDirectory'] });
  return res.canceled ? null : res.filePaths[0] ?? null;
};
ipcMain.handle('mirror:choose', () => chooseDir('Ordner für die automatische Synchronisierung'));
ipcMain.handle('mirror:run', (_e, items: DownloadItem[], target: string) => mirror(items, target));
ipcMain.handle('watch:choose', () => chooseDir('Scan-to-Folder: Ordner überwachen'));
ipcMain.handle('watch:start', (e, path: string | null) =>
  watchFolder(path, (file) => e.sender.send('watch:file', file)),
);

ipcMain.handle('print:pdf', async (_e, url: string) => {
  const w = new BrowserWindow({ width: 900, height: 1100, title: 'Drucken' });
  await w.loadURL(url);
  w.webContents.print({}, () => undefined);
});
ipcMain.handle('open:url', (_e, url: string) => shell.openExternal(url));

app.whenReady().then(() => {
  serveOcrAssets();
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
