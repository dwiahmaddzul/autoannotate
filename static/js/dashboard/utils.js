// Shared utilities and module-level state for the dashboard page.
//
// `state` is a mutable singleton — modules import the object reference and
// mutate properties directly. Live binding via `export let` would also work,
// but the object pattern lets every consumer use the same idiom (state.x = y)
// without distinguishing read- vs write-imports.

export const state = {
  projects: [],
  editingId: null,
  ctxProjectId: null,
};

export function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

export function timeAgo(iso) {
  const d = new Date(iso);
  const now = new Date();
  const diff = Math.floor((now - d) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  if (diff < 604800) return Math.floor(diff / 86400) + 'd ago';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function toast(msg, type = 'info') {
  const c = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, 3000);
}
