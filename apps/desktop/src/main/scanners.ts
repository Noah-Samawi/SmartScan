// Scanner-Erkennung und Scan auf dem Desktop.
// eSCL (WLAN, alle Plattformen) über mDNS + HTTP, WIA (Windows) über PowerShell, SANE (Linux/macOS) über `scanimage`.
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Bonjour } from 'bonjour-service';
import { EsclClient, type EsclScanOptions } from '@smartscan/core';

const run = promisify(execFile);

export interface ScannerInfo {
  id: string;
  name: string;
  kind: 'escl' | 'wia' | 'sane';
  address?: string;
}

const known = new Map<string, ScannerInfo & { baseUrl?: string }>();

function discoverEscl(timeoutMs = 4000): Promise<ScannerInfo[]> {
  return new Promise((resolve) => {
    const bonjour = new Bonjour();
    const found: ScannerInfo[] = [];
    const browser = bonjour.find({ type: 'uscan' }, (svc) => {
      const ip = svc.addresses?.find((a) => a.includes('.')) ?? svc.host;
      const rs = (svc.txt as Record<string, string> | undefined)?.rs ?? 'eSCL';
      const baseUrl = `http://${ip}:${svc.port}/${rs.replace(/^\//, '')}`;
      const ty = (svc.txt as Record<string, string> | undefined)?.ty;
      const info = { id: `escl:${ip}`, name: ty || svc.name, kind: 'escl' as const, address: ip };
      if (!found.some((f) => f.id === info.id)) {
        found.push(info);
        known.set(info.id, { ...info, baseUrl });
      }
    });
    setTimeout(() => {
      browser.stop();
      bonjour.destroy();
      resolve(found);
    }, timeoutMs);
  });
}

const WIA_LIST = `
$m = New-Object -ComObject WIA.DeviceManager
foreach ($d in $m.DeviceInfos) { if ($d.Type -eq 1) { "$($d.DeviceID)|$($d.Properties.Item('Name').Value)" } }`;

async function discoverWia(): Promise<ScannerInfo[]> {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-Command', WIA_LIST], { timeout: 15000 });
    return stdout.split(/\r?\n/).filter(Boolean).map((line) => {
      const [deviceId, name] = line.split('|');
      const info = { id: `wia:${deviceId}`, name: name ?? 'WIA-Scanner', kind: 'wia' as const };
      known.set(info.id, info);
      return info;
    });
  } catch {
    return [];
  }
}

async function discoverSane(): Promise<ScannerInfo[]> {
  if (process.platform === 'win32') return [];
  try {
    const { stdout } = await run('scanimage', ['-f', '%d|%v %m%n'], { timeout: 20000 });
    return stdout.split('\n').filter(Boolean)
      // eSCL-Geräte finden wir schon selbst; sane-airscan würde sie doppelt melden
      .filter((line) => !line.startsWith('airscan:'))
      .map((line) => {
        const [device, name] = line.split('|');
        const info = { id: `sane:${device}`, name: name ?? device!, kind: 'sane' as const };
        known.set(info.id, info);
        return info;
      });
  } catch {
    return []; // scanimage nicht installiert
  }
}

export async function listScanners(): Promise<ScannerInfo[]> {
  const results = await Promise.all([discoverEscl(), discoverWia(), discoverSane()]);
  return results.flat();
}

async function readPages(dir: string): Promise<Uint8Array[]> {
  const files = (await readdir(dir)).filter((f) => /\.jpe?g$/i.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return Promise.all(files.map(async (f) => new Uint8Array(await readFile(join(dir, f)))));
}

function wiaScript(deviceId: string, dir: string, o: EsclScanOptions): string {
  const color = o.colorMode === 'Grayscale8' ? 2 : 1; // WIA_INTENT: 1 = Farbe, 2 = Graustufen
  const feeder = o.source === 'Feeder';
  return `
$ErrorActionPreference = 'Stop'
$m = New-Object -ComObject WIA.DeviceManager
$info = $m.DeviceInfos | Where-Object { $_.DeviceID -eq '${deviceId.replace(/'/g, "''")}' }
$dev = $info.Connect()
${feeder ? `$dev.Properties.Item('Document Handling Select').Value = ${o.duplex ? 5 : 1}` : ''}
$item = $dev.Items.Item(1)
$item.Properties.Item('Current Intent').Value = ${color}
$item.Properties.Item('Horizontal Resolution').Value = ${o.resolution ?? 300}
$item.Properties.Item('Vertical Resolution').Value = ${o.resolution ?? 300}
$i = 1
while ($true) {
  try { $img = $item.Transfer('{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}') } catch { break }
  $img.SaveFile('${dir.replace(/'/g, "''")}\\p' + $i + '.jpg')
  $i++
  ${feeder ? '' : 'break'}
}`;
}

export async function scan(id: string, options: EsclScanOptions): Promise<Uint8Array[]> {
  const s = known.get(id);
  if (!s) throw new Error('Scanner nicht gefunden. Bitte erneut suchen.');
  if (s.kind === 'escl') {
    return new EsclClient({ name: s.name, baseUrl: s.baseUrl! }).scan({ ...options, format: 'image/jpeg' });
  }
  const dir = await mkdtemp(join(tmpdir(), 'smartscan-'));
  try {
    if (s.kind === 'wia') {
      await run('powershell.exe', ['-NoProfile', '-Command', wiaScript(id.slice(4), dir, options)], { timeout: 300000 });
    } else {
      const args = ['-d', id.slice(5), '--format=jpeg', `--resolution=${options.resolution ?? 300}`,
        `--mode=${options.colorMode === 'Grayscale8' ? 'Gray' : 'Color'}`];
      if (options.source === 'Feeder') args.push(`--batch=${join(dir, 'p%d.jpg')}`, `--source=${options.duplex ? 'ADF Duplex' : 'ADF'}`);
      else args.push(`--output-file=${join(dir, 'p1.jpg')}`);
      await run('scanimage', args, { timeout: 300000 }).catch((e) => {
        // scanimage meldet "Document feeder out of documents" als Fehler, obwohl Seiten da sind
        if (!String(e.stderr ?? '').includes('out of documents')) throw e;
      });
    }
    const pages = await readPages(dir);
    if (pages.length === 0) throw new Error('Der Scanner hat keine Seiten geliefert.');
    return pages;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
