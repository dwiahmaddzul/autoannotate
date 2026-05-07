// Shared utilities and global state for the analytics page.
// projectId is parsed once from the URL and re-exported for any module that
// needs to construct API URLs.

export const projectId = window.location.pathname.split('/')[2];

export function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

export function formatArea(a) {
  if (a >= 10000) return (a / 1000).toFixed(1) + 'K';
  return a.toFixed(0);
}
