const hosts = [
  '*://*.netflix.com/*',
  '*://*.netflix.ca/*',
  '*://*.netflix.com.au/*',
  '*://*.primevideo.com/*',
  '*://*.amazon.com/*',
  '*://*.amazon.co.jp/*',
  '*://*.amazon.co.uk/*',
  '*://*.amazon.com.au/*',
  '*://*.amazon.de/*',
  '*://*.hbo.com/*',
  '*://*.hbomax.com/*',
  '*://*.max.com/*',
];
export function createManifest(version: string) {
  return {
    manifest_version: 3,
    name: 'BetterWatch',
    version,
    minimum_chrome_version: '120',
    description:
      'Auto-skip intros, recaps and credits, and track your watching with Trakt.',
    icons: {
      16: 'images/betterwatch-16.png',
      48: 'images/betterwatch-48.png',
      128: 'images/betterwatch-128.png',
    },
    background: { service_worker: 'background.js' },
    action: {
      default_title: 'Open BetterWatch controls',
      default_icon: 'images/betterwatch-48.png',
    },
    options_ui: { page: 'app.html#/settings', open_in_tab: true },
    permissions: [
      'alarms',
      'identity',
      'scripting',
      'storage',
      'unlimitedStorage',
    ],
    optional_permissions: ['notifications'],
    host_permissions: [
      ...hosts,
      'https://api.trakt.tv/*',
      'https://auth.trakt.tv/*',
      ...(process.env.TMDB_API_KEY ? ['https://api.themoviedb.org/*'] : []),
      'https://*.uts.rafaelgomes.xyz/*',
    ],
    optional_host_permissions: ['https://api.rollbar.com/*'],
    content_scripts: [
      { matches: hosts, js: ['auto-skip.js'], run_at: 'document_idle' },
    ],
    default_locale: 'en',
    ...(process.env.CHROME_EXTENSION_KEY
      ? { key: process.env.CHROME_EXTENSION_KEY }
      : {}),
  };
}
