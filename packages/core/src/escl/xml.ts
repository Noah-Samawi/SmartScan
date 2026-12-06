import { XMLParser } from 'fast-xml-parser';

// eSCL (AirScan / Mopria) – HTTP-Protokoll, das fast alle WLAN-MFPs
// (HP, Brother, Canon, Epson, Kyocera …) seit ca. 2015 sprechen.

export interface EsclCapabilities {
  makeAndModel: string | null;
  serialNumber: string | null;
  sources: Array<'Platen' | 'Feeder'>;
  duplex: boolean;
  resolutions: number[];
  colorModes: string[];
  formats: string[];
}

export interface EsclScanOptions {
  source?: 'Platen' | 'Feeder';
  duplex?: boolean;
  resolution?: number; // DPI
  colorMode?: 'RGB24' | 'Grayscale8' | 'BlackAndWhite1';
  format?: 'image/jpeg' | 'application/pdf';
  /** A4 in 1/300 Zoll */
  widthPx300?: number;
  heightPx300?: number;
}

const parser = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: true });

function asArray<T>(v: T | T[] | undefined): T[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

function collect(obj: unknown, key: string, out: unknown[] = []): unknown[] {
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (k === key) out.push(...asArray(v));
      collect(v, key, out);
    }
  }
  return out;
}

export function parseCapabilities(xml: string): EsclCapabilities {
  const doc = parser.parse(xml) as Record<string, unknown>;
  const caps = (doc['ScannerCapabilities'] ?? {}) as Record<string, unknown>;
  const sources: EsclCapabilities['sources'] = [];
  if (caps['Platen']) sources.push('Platen');
  if (caps['Adf']) sources.push('Feeder');
  const adf = caps['Adf'] as Record<string, unknown> | undefined;
  const uniq = <T>(a: T[]) => [...new Set(a)];
  return {
    makeAndModel: (caps['MakeAndModel'] as string) ?? null,
    serialNumber: caps['SerialNumber'] != null ? String(caps['SerialNumber']) : null,
    sources,
    duplex: Boolean(adf && typeof adf === 'object' && 'AdfDuplexInputCaps' in adf),
    resolutions: uniq(collect(caps, 'XResolution').map(Number)).filter((n) => n > 0).sort((a, b) => a - b),
    colorModes: uniq(collect(caps, 'ColorMode').map(String)),
    formats: uniq([...collect(caps, 'DocumentFormat'), ...collect(caps, 'DocumentFormatExt')].map(String)),
  };
}

export function buildScanSettings(o: EsclScanOptions = {}): string {
  const res = o.resolution ?? 300;
  const w = o.widthPx300 ?? 2480; // A4 bei 300 dpi
  const h = o.heightPx300 ?? 3508;
  return `<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:Version>2.6</pwg:Version>
  <pwg:ScanRegions>
    <pwg:ScanRegion>
      <pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>
      <pwg:XOffset>0</pwg:XOffset>
      <pwg:YOffset>0</pwg:YOffset>
      <pwg:Width>${w}</pwg:Width>
      <pwg:Height>${h}</pwg:Height>
    </pwg:ScanRegion>
  </pwg:ScanRegions>
  <pwg:InputSource>${o.source ?? 'Platen'}</pwg:InputSource>
  <scan:Duplex>${o.duplex ? 'true' : 'false'}</scan:Duplex>
  <scan:ColorMode>${o.colorMode ?? 'RGB24'}</scan:ColorMode>
  <scan:XResolution>${res}</scan:XResolution>
  <scan:YResolution>${res}</scan:YResolution>
  <pwg:DocumentFormat>${o.format ?? 'image/jpeg'}</pwg:DocumentFormat>
</scan:ScanSettings>`;
}
