// Label management: load labels for the current project, populate the
// dropdown, and add new custom labels.

import { state } from './state.js';
import { toast } from './utils.js';
import { fetchLabels, addLabel } from './api.js';

// Forward-declared callbacks. Wired by main.js to avoid cycles.
let updateAnnListCb = () => {};
let renderCb = () => {};
let saveAnnotationsCb = () => Promise.resolve();

export function wireLabelCallbacks(opts) {
  if (opts.updateAnnList) updateAnnListCb = opts.updateAnnList;
  if (opts.render) renderCb = opts.render;
  if (opts.saveAnnotations) saveAnnotationsCb = opts.saveAnnotations;
}

export async function loadLabels() {
  const r = await fetchLabels();
  state.allLabels = r.labels;
  state.classNames = state.allLabels.filter(l => l.source === 'model').map(l => l.name);
  refreshLabelSelect();
}

export function refreshLabelSelect() {
  const sel = document.getElementById('label-select');
  const prev = sel.value;
  sel.innerHTML = '';
  state.allLabels.forEach(l => {
    const o = document.createElement('option');
    o.value = l.category_id;
    o.textContent = l.source === 'custom' ? `${l.name} ✦` : l.name;
    sel.appendChild(o);
  });
  // Restore previous selection if still valid
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

export function showNewLabelInput() {
  document.getElementById('new-label-row').style.display = 'flex';
  const inp = document.getElementById('new-label-input');
  inp.value = '';
  inp.focus();
}

export function hideNewLabelInput() {
  document.getElementById('new-label-row').style.display = 'none';
}

export async function addNewLabel() {
  const name = document.getElementById('new-label-input').value.trim();
  if (!name) return;
  try {
    const resp = await addLabel(name);
    if (!resp.ok) {
      const err = await resp.json();
      toast(err.detail || 'Failed', 'error');
      return;
    }
    const data = await resp.json();
    toast(`Label "${data.name}" added`, 'success');
    hideNewLabelInput();
    await loadLabels();
    // Auto-select the new label in dropdown
    document.getElementById('label-select').value = data.category_id;
    // Auto-apply to currently selected annotation
    if (state.selectedAnnIdx >= 0 && state.selectedAnnIdx < state.currentAnnotations.length) {
      state.currentAnnotations[state.selectedAnnIdx].category_id = data.category_id;
      state.currentAnnotations[state.selectedAnnIdx].category_name = data.name;
      updateAnnListCb();
      renderCb();
      saveAnnotationsCb();
    }
  } catch (e) {
    toast('Failed: ' + e.message, 'error');
  }
}
