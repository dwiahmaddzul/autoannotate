// Readiness checklist + augmentation suggestions render functions.

import { escHtml } from './utils.js';

export function renderReadiness(s) {
  const list = s.readiness_checklist || [];
  if (!list.length) {
    document.getElementById('readiness-list').innerHTML = `<div style="font-size:11px;color:var(--text-muted);">No checklist.</div>`;
    return;
  }
  document.getElementById('readiness-list').innerHTML = list.map(i => {
    const pill = `<span class="pill ${i.status}">${i.status}</span>`;
    return `<div class="mini-stat"><span class="k">${escHtml(i.name)}</span><span class="v">${pill} <span style="margin-left:6px;color:var(--text-secondary);font-weight:400;">${escHtml(i.detail)}</span></span></div>`;
  }).join('');
}

export function renderAugmentations(s) {
  const list = s.augmentation_suggestions || [];
  document.getElementById('augment-list').innerHTML = list.map(t => `<div class="warning-item">${escHtml(t)}</div>`).join('');
}
