import { describe, expect, it } from 'vitest';
import { EsclClient, buildScanSettings, parseCapabilities } from '../src';

const CAPS = `<?xml version="1.0" encoding="UTF-8"?>
<scan:ScannerCapabilities xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:MakeAndModel>Brother MFC-L2750DW</pwg:MakeAndModel>
  <pwg:SerialNumber>E78123</pwg:SerialNumber>
  <scan:Platen><scan:PlatenInputCaps>
    <scan:SettingProfiles><scan:SettingProfile>
      <scan:ColorModes><scan:ColorMode>RGB24</scan:ColorMode><scan:ColorMode>Grayscale8</scan:ColorMode></scan:ColorModes>
      <scan:DocumentFormats><pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat><pwg:DocumentFormat>application/pdf</pwg:DocumentFormat></scan:DocumentFormats>
      <scan:SupportedResolutions><scan:DiscreteResolutions>
        <scan:DiscreteResolution><scan:XResolution>300</scan:XResolution><scan:YResolution>300</scan:YResolution></scan:DiscreteResolution>
        <scan:DiscreteResolution><scan:XResolution>150</scan:XResolution><scan:YResolution>150</scan:YResolution></scan:DiscreteResolution>
      </scan:DiscreteResolutions></scan:SupportedResolutions>
    </scan:SettingProfile></scan:SettingProfiles>
  </scan:PlatenInputCaps></scan:Platen>
  <scan:Adf><scan:AdfSimplexInputCaps/><scan:AdfDuplexInputCaps/></scan:Adf>
</scan:ScannerCapabilities>`;

describe('eSCL', () => {
  it('liest die Scanner-Fähigkeiten', () => {
    const c = parseCapabilities(CAPS);
    expect(c.makeAndModel).toBe('Brother MFC-L2750DW');
    expect(c.sources).toEqual(['Platen', 'Feeder']);
    expect(c.duplex).toBe(true);
    expect(c.resolutions).toEqual([150, 300]);
    expect(c.colorModes).toContain('Grayscale8');
  });

  it('baut ScanSettings mit Einzug und Duplex', () => {
    const xml = buildScanSettings({ source: 'Feeder', duplex: true, resolution: 200 });
    expect(xml).toContain('<pwg:InputSource>Feeder</pwg:InputSource>');
    expect(xml).toContain('<scan:Duplex>true</scan:Duplex>');
    expect(xml).toContain('<scan:XResolution>200</scan:XResolution>');
  });

  it('holt Seiten vom Einzug, bis der Scanner 404 meldet', async () => {
    let served = 0;
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/ScanJobs') && init?.method === 'POST')
        return new Response(null, { status: 201, headers: { Location: '/eSCL/ScanJobs/42' } });
      if (url.endsWith('/ScanJobs/42/NextDocument'))
        return served++ < 2 ? new Response(new Uint8Array([0xff, 0xd8, served])) : new Response(null, { status: 404 });
      return new Response(null, { status: 500 });
    };
    const client = new EsclClient({ name: 'Test', baseUrl: 'http://10.0.0.5/eSCL' }, fake);
    const pages = await client.scan({ source: 'Feeder' });
    expect(pages).toHaveLength(2);
  });
});
