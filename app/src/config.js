export const APP_CONFIG = {
  APP_NAME: 'ShareFit',
  APP_VERSION: '2.11.0',
  APP_SCHEMA_VER: 4,
  NATIVE_VERSION: 20801,
  // Populated automatically when pushed to GitHub (owner/repo)
  GITHUB_REPO: 'tombin20/sharefit-app',
  // Brand-new standalone ShareFit Sync Worker + fresh D1 DB (100% separate from old web)
  DEFAULT_SYNC_URL: 'https://sharefit-sync.tombin2k.workers.dev',
  // Optional Google OAuth Web Client ID for direct Google Drive sync
  DEFAULT_GOOGLE_CLIENT_ID: '',
};

export function getSyncUrl() {
  return (localStorage.getItem('sf_sync_url') || APP_CONFIG.DEFAULT_SYNC_URL || '').replace(/\/+$/, '');
}

export function setSyncUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (clean) localStorage.setItem('sf_sync_url', clean);
  else localStorage.removeItem('sf_sync_url');
}

export function getGithubRepo() {
  const saved = localStorage.getItem('sf_github_repo');
  if (saved) return saved.trim();
  return APP_CONFIG.GITHUB_REPO && !APP_CONFIG.GITHUB_REPO.includes('__') ? APP_CONFIG.GITHUB_REPO : '';
}
