// Entry point for the dashboard page.
//
// Replaces all inline `onclick="..."`, `oninput="..."`, etc. handlers with
// proper event listeners. Project-card clicks (with multiple click targets
// per card) use event delegation against `data-action` attributes — the
// rendered HTML stays a static string and the wiring lives here.

import { fetchStatus } from './api.js';
import { loadProjects, filterProjects } from './render.js';
import {
  openCreateModal,
  closeModal,
  submitProject,
  closeConfirmDelete,
  confirmDelete,
} from './modals.js';
import {
  showCtxMenu,
  ctxOpen,
  ctxStats,
  ctxClone,
  ctxImport,
  ctxRename,
  ctxDelete,
  doImport,
} from './context-menu.js';

async function init() {
  // Status badge
  try {
    const st = await fetchStatus();
    const badge = document.getElementById('model-status');
    if (st.model_loaded) {
      badge.className = 'status-badge ok';
      badge.textContent = `${st.device.toUpperCase()} — ${st.num_classes} classes`;
    } else {
      badge.className = 'status-badge warn';
      badge.textContent = 'Model not loaded';
    }
  } catch (e) {}

  await loadProjects();

  // Close context menu on click outside
  document.addEventListener('click', e => {
    const menu = document.getElementById('ctx-menu');
    if (!menu.contains(e.target) && !e.target.closest('.card-menu')) {
      menu.classList.remove('show');
    }
  });
}

// ── Static element listeners (replaces inline onclick attributes) ──────

document.getElementById('search-input').addEventListener('input', filterProjects);

// "New Project" buttons (action bar + empty state)
document.querySelectorAll('[data-bind="open-create"]').forEach(el => {
  el.addEventListener('click', openCreateModal);
});

// Modal close (× button + Cancel button)
document.querySelectorAll('[data-bind="close-modal"]').forEach(el => {
  el.addEventListener('click', closeModal);
});

// Submit project (Create / Save Changes button)
document.getElementById('modal-submit').addEventListener('click', submitProject);

// Submit on Enter inside name input
document.getElementById('input-name').addEventListener('keydown', e => {
  if (e.key === 'Enter') submitProject();
});

// Confirm-modal close (× + Cancel)
document.querySelectorAll('[data-bind="close-confirm"]').forEach(el => {
  el.addEventListener('click', closeConfirmDelete);
});

// Confirm-modal Delete button
document.getElementById('confirm-delete-btn').addEventListener('click', confirmDelete);

// Import file input change
document.getElementById('import-file').addEventListener('change', e => {
  doImport(e.target.files[0]);
});

// Context menu items
document.querySelectorAll('#ctx-menu [data-ctx]').forEach(btn => {
  const action = btn.dataset.ctx;
  const fn = { open: ctxOpen, stats: ctxStats, clone: ctxClone, import: ctxImport, rename: ctxRename, delete: ctxDelete }[action];
  if (fn) btn.addEventListener('click', fn);
});

// ── Project grid event delegation ──────────────────────────────────────
// Delegates clicks on any [data-action] element inside the grid:
//   ctx-menu        → open the project context menu
//   open-analytics  → navigate to /project/<id>/analytics
//   thumb-error     → fallback when thumbnail fails to load
//   open-project    → navigate to /project/<id>      (default for whole card)
document.getElementById('project-grid').addEventListener('click', e => {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const id = target.dataset.id;

  if (action === 'ctx-menu') {
    e.stopPropagation();
    showCtxMenu(e, id);
    return;
  }
  if (action === 'open-analytics') {
    e.stopPropagation();
    window.location.href = `/project/${id}/analytics`;
    return;
  }
  if (action === 'open-project') {
    window.location.href = `/project/${id}`;
    return;
  }
});

// Thumbnail error fallback (img onerror) — delegated too, since cards are dynamic
document.getElementById('project-grid').addEventListener('error', e => {
  const target = e.target;
  if (target?.dataset?.action === 'thumb-error') {
    target.style.display = 'none';
  }
}, true); // capture phase: img error events don't bubble

init();
