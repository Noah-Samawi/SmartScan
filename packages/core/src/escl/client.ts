import { buildScanSettings, parseCapabilities, type EsclCapabilities, type EsclScanOptions } from './xml';

export interface EsclDevice {
  name: string;
  /** Basis-URL inkl. Pfad aus dem mDNS-TXT-Eintrag 'rs', z. B. http://192.168.1.20:80/eSCL */
  baseUrl: string;
}

type FetchFn = typeof fetch;

/** Minimaler eSCL-Client: Fähigkeiten lesen, Scan starten, Seiten abholen. */
export class EsclClient {
  constructor(
    private readonly device: EsclDevice,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private url(path: string): string {
    return this.device.baseUrl.replace(/\/$/, '') + path;
  }

  async capabilities(): Promise<EsclCapabilities> {
    const res = await this.fetchFn(this.url('/ScannerCapabilities'));
    if (!res.ok) throw new Error(`ScannerCapabilities: HTTP ${res.status}`);
    return parseCapabilities(await res.text());
  }

  async status(): Promise<string> {
    const res = await this.fetchFn(this.url('/ScannerStatus'));
    const text = await res.text();
    return /<pwg:State>([^<]+)</.exec(text)?.[1] ?? 'Unknown';
  }

  /**
   * Scannt alle Seiten (Glas: eine Seite, Einzug: bis der Stapel leer ist).
   * Gibt die Seiten als JPEG- (oder PDF-)Bytes zurück.
   */
  async scan(options: EsclScanOptions = {}, onPage?: (n: number) => void): Promise<Uint8Array[]> {
    const res = await this.fetchFn(this.url('/ScanJobs'), {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml' },
      body: buildScanSettings(options),
    });
    if (res.status !== 201) throw new Error(`ScanJobs: HTTP ${res.status}`);
    const location = res.headers.get('Location');
    if (!location) throw new Error('ScanJobs: Location-Header fehlt');
    const jobUrl = location.startsWith('http') ? location : new URL(location, this.device.baseUrl).toString();

    const pages: Uint8Array[] = [];
    for (let attempt = 0; attempt < 200; attempt++) {
      const page = await this.fetchFn(jobUrl.replace(/\/$/, '') + '/NextDocument');
      if (page.status === 404) break; // keine weiteren Seiten
      if (page.status === 503) {
        await new Promise((r) => setTimeout(r, 1000)); // Scanner noch beschäftigt
        continue;
      }
      if (!page.ok) throw new Error(`NextDocument: HTTP ${page.status}`);
      pages.push(new Uint8Array(await page.arrayBuffer()));
      onPage?.(pages.length);
      if ((options.source ?? 'Platen') === 'Platen') break;
    }
    return pages;
  }
}
