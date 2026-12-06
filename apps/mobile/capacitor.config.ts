import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.smartscan.dms',
  appName: 'SmartScan',
  webDir: 'dist',
  // Native HTTP statt WebView-fetch: nötig für eSCL-Scanner im WLAN (kein CORS)
  plugins: { CapacitorHttp: { enabled: true } },
};

export default config;
