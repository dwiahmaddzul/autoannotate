// Render the projects grid, search filtering, and lazy-loaded health badges.
//
// Project cards use `data-action` attributes instead of inline `onclick`
// handlers — main.js attaches a single delegated click listener on the grid
// container. This lets the rendered HTML stay a static string while keeping
// behaviour wired up via ES modules.

import { state, escHtml, timeAgo } from './utils.js';
import { fetchProjects, fetchProjectSummary } from './api.js';

export async function loadProjects() {
  const data = await fetchProjects();
  state.projects = data.projects;
  renderProjects();
  loadHealthBadges();
}

export function renderProjects(filter = '') {
  const grid = document.getElementById('project-grid');
  const empty = document.getElementById('empty-state');
  const filtered = filter
    ? state.projects.filter(p => p.name.toLowerCase().includes(filter.toLowerCase()))
    : state.projects;

  if (filtered.length === 0) {
    grid.innerHTML = '';
    empty.style.display = state.projects.length === 0 ? 'block' : 'none';
    if (state.projects.length > 0 && filtered.length === 0) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text-muted);font-size:13px;">No projects match your search.</div>';
    }
    return;
  }

  empty.style.display = 'none';

  grid.innerHTML = filtered.map(p => {
    const initial = p.name.charAt(0).toUpperCase();
    const updated = timeAgo(p.updated_at);
    const created = new Date(p.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

    return `
      <div class="project-card" style="--card-color:${p.color}" data-action="open-project" data-id="${p.id}">
        <div class="card-header">
          <div class="card-icon" style="background:${p.color}">${initial}</div>
          <div class="card-title-area">
            <div class="card-name">${escHtml(p.name)}</div>
            <div class="card-desc">${p.description ? escHtml(p.description) : p.model_label || 'No description'}</div>
          </div>
          <button class="card-menu" data-action="ctx-menu" data-id="${p.id}">⋮</button>
        </div>
        ${p.image_count > 0 ? `<img src="/api/projects/${p.id}/thumbnail" style="width:100%;height:100px;object-fit:cover;border-radius:6px;margin-bottom:12px;background:var(--bg-input);" data-action="thumb-error" loading="lazy">` : ''}
        <div class="card-stats">
          <div class="stat">
            <span class="stat-value">${p.image_count}</span>
            <span class="stat-label">Images</span>
          </div>
          <div class="stat">
            <span class="stat-value">${p.annotation_count}</span>
            <span class="stat-label">Annotations</span>
          </div>
        </div>
        <div class="card-footer">
          <span>${p.model_label || p.model_type || '—'}</span>
          <span id="health-${p.id}" class="health-cell" data-action="open-analytics" data-id="${p.id}" style="cursor:pointer;" title="View Analytics"></span>
        </div>
      </div>`;
  }).join('');
}

export function filterProjects() {
  renderProjects(document.getElementById('search-input').value);
}

export async function loadHealthBadges() {
  for (const p of state.projects) {
    if (p.annotation_count === 0) {
      const el = document.getElementById(`health-${p.id}`);
      if (el) el.innerHTML = `<span style="font-size:10px;color:var(--text-muted);">no data</span>`;
      continue;
    }
    try {
      const s = await fetchProjectSummary(p.id);
      const el = document.getElementById(`health-${p.id}`);
      if (!el) continue;
      if (s.health_score === null) {
        el.innerHTML = `<span style="font-size:10px;color:var(--text-muted);">no data</span>`;
      } else {
        const cls = s.health_score >= 80 ? 'good' : s.health_score >= 50 ? 'ok' : 'bad';
        el.innerHTML = `<span class="health-badge ${cls}"><span class="dot"></span>${s.health_score} ${s.warnings > 0 ? '⚠' + s.warnings : ''}</span>`;
      }
    } catch (e) {}
  }
}
