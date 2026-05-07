// Shared helpers for the editor page.

import { state } from './state.js';

export function toast(m, t = 'info') {
  const c = document.getElementById('toast-container');
  const e = document.createElement('div');
  e.className = `toast ${t}`;
  e.textContent = m;
  c.appendChild(e);
  setTimeout(() => {
    e.style.opacity = '0';
    setTimeout(() => e.remove(), 300);
  }, 3000);
}

// Look up a label name from a category id. Used everywhere annotations are
// rendered or edited. Returns "Unknown_<id>" for missing ids.
export function getLabelName(catId) {
  const l = state.allLabels.find(x => x.category_id === catId);
  return l ? l.name : `Unknown_${catId}`;
}

// Statusbar updater — small enough to live in utils. Reads canvas state, so
// it sits naturally next to the canvas-render module's neighbours.
export function updateStatusbar() {
  if (state.currentImageIdx >= 0 && state.currentImageIdx < state.images.length) {
    const img = state.images[state.currentImageIdx];
    document.getElementById('sb-file').textContent = `${state.currentImageIdx + 1}/${state.images.length} — ${img.filename}`;
    document.getElementById('sb-size').textContent = `${img.width}×${img.height}`;
    document.getElementById('sb-zoom').textContent = `${(state.scale * 100).toFixed(0)}%`;
  }
}
