// Annotation CRUD, class visibility toggle, auto-suggest workflow, and the
// saveAnnotations wrapper that updates the backend + sidebar meta + save dot.

import { state, CLASS_COLORS } from './state.js';
import { toast, getLabelName } from './utils.js';
import { putAnnotations, fetchAnnotations, suggestLabel } from './api.js';
import { pushUndo } from './undo.js';
import { render } from './canvas-render.js';

// ── Save ──────────────────────────────────────────────────────────────

export async function saveAnnotations() {
  if (state.currentImageIdx < 0) return;
  const dot = document.querySelector('.save-dot');
  dot.className = 'save-dot saving';
  const id = state.images[state.currentImageIdx].image_id;
  try {
    await putAnnotations(id, state.currentAnnotations);
    dot.className = 'save-dot saved';
  } catch (e) {
    dot.className = 'save-dot unsaved';
  }
  state.images[state.currentImageIdx].num_annotations = state.currentAnnotations.length;
  const items = document.querySelectorAll('.img-item');
  if (items[state.currentImageIdx]) {
    const m = items[state.currentImageIdx].querySelector('.img-meta');
    if (m) {
      const img = state.images[state.currentImageIdx];
      m.textContent = `${img.width}×${img.height} · ${state.currentAnnotations.length} bbox`;
    }
  }
}

// ── List / panel rendering ────────────────────────────────────────────

export function updateAnnList() {
  const list = document.getElementById('ann-list');
  document.getElementById('ann-count').textContent = state.currentAnnotations.length;
  const hasSelection = state.selectedAnnIdx >= 0 || state.selectedAnnSet.size > 0;
  const delBtn = document.getElementById('btn-delete');
  delBtn.style.display = hasSelection ? '' : 'none';
  if (state.selectedAnnSet.size > 1) {
    delBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>${state.selectedAnnSet.size}× <kbd>Del</kbd>`;
  } else {
    delBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg><kbd>Del</kbd>`;
  }

  // Annotation filter
  const filterText = (document.getElementById('ann-filter')?.value || '').toLowerCase();

  if (!state.currentAnnotations.length) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:11px;">No annotations</div>';
  } else {
    list.innerHTML = state.currentAnnotations.map((a, i) => {
      if (filterText && !a.category_name.toLowerCase().includes(filterText)) return '';
      const c = CLASS_COLORS[a.category_id % CLASS_COLORS.length];
      const isActive = i === state.selectedAnnIdx || state.selectedAnnSet.has(i);
      const isHidden = state.hiddenClasses.has(a.category_id);
      return `<div class="ann-item ${isActive ? 'active' : ''}" data-ann-action="select" data-idx="${i}" style="${isHidden ? 'opacity:0.35' : ''}">
        <div class="ann-color" style="background:${c}"></div>
        <span class="ann-label">${a.category_name}</span>
        <span class="ann-conf">${(a.confidence * 100).toFixed(0)}%</span>
        <button class="ann-del" data-ann-action="delete" data-idx="${i}">×</button>
      </div>`;
    }).join('');
  }

  // Update class visibility panel
  updateClassVisibility();
}

export function updateClassVisibility() {
  const panel = document.getElementById('class-vis');
  if (!state.currentAnnotations.length) {
    panel.innerHTML = '';
    return;
  }

  // Count per class
  const counts = {};
  state.currentAnnotations.forEach(a => {
    if (!counts[a.category_id]) counts[a.category_id] = { name: a.category_name, count: 0 };
    counts[a.category_id].count++;
  });

  panel.innerHTML = Object.entries(counts).map(([catId, info]) => {
    const id = parseInt(catId);
    const hidden = state.hiddenClasses.has(id);
    const color = CLASS_COLORS[id % CLASS_COLORS.length];
    return `<div class="cv-item ${hidden ? 'hidden' : ''}" data-cv-id="${id}">
      <div class="cv-dot" style="background:${color}"></div>
      <span class="cv-name">${info.name} (${info.count})</span>
      <svg class="cv-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        ${hidden ? '<path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>'
                : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'}
      </svg>
    </div>`;
  }).join('');
}

export function toggleClassVis(catId) {
  if (state.hiddenClasses.has(catId)) state.hiddenClasses.delete(catId);
  else state.hiddenClasses.add(catId);
  updateAnnList();
  render();
}

// ── Selection / mutation ──────────────────────────────────────────────

export function selectAnnotation(i) {
  state.selectedAnnSet.clear();
  state.selectedAnnIdx = i;
  if (i >= 0 && i < state.currentAnnotations.length) {
    document.getElementById('label-select').value = state.currentAnnotations[i].category_id;
  }
  updateAnnList();
  render();
}

export function deleteAnnotation(i) {
  pushUndo();
  state.currentAnnotations.splice(i, 1);
  if (state.selectedAnnIdx === i) state.selectedAnnIdx = -1;
  else if (state.selectedAnnIdx > i) state.selectedAnnIdx--;
  state.selectedAnnSet.clear();
  updateAnnList();
  render();
  saveAnnotations();
}

export function deleteSelected() {
  if (state.selectedAnnSet.size > 0) {
    pushUndo();
    const indices = [...state.selectedAnnSet].sort((a, b) => b - a);
    indices.forEach(i => state.currentAnnotations.splice(i, 1));
    state.selectedAnnSet.clear();
    state.selectedAnnIdx = -1;
    updateAnnList();
    render();
    saveAnnotations();
    toast(`Deleted ${indices.length} annotations`, 'info');
    return;
  }
  if (state.selectedAnnIdx >= 0) deleteAnnotation(state.selectedAnnIdx);
}

export function onLabelChange() {
  if (state.selectedAnnIdx < 0 || state.selectedAnnIdx >= state.currentAnnotations.length) return;
  pushUndo();
  const c = parseInt(document.getElementById('label-select').value);
  state.currentAnnotations[state.selectedAnnIdx].category_id = c;
  state.currentAnnotations[state.selectedAnnIdx].category_name = getLabelName(c);
  if (state.currentAnnotations[state.selectedAnnIdx].confidence === 0) {
    state.currentAnnotations[state.selectedAnnIdx].confidence = 1.0;
  }
  if (state.pendingSuggest && state.pendingSuggest.annIdx === state.selectedAnnIdx) {
    state.pendingSuggest = null;
  }
  updateAnnList();
  render();
  saveAnnotations();
}

export function quickAssignLabel(idx) {
  if (idx < 0 || idx >= state.allLabels.length) return;
  const label = state.allLabels[idx];
  if (state.selectedAnnIdx >= 0 && state.selectedAnnIdx < state.currentAnnotations.length) {
    pushUndo();
    state.currentAnnotations[state.selectedAnnIdx].category_id = label.category_id;
    state.currentAnnotations[state.selectedAnnIdx].category_name = label.name;
    // If confidence is 0 (auto-suggest placeholder), set to 1.0
    if (state.currentAnnotations[state.selectedAnnIdx].confidence === 0) {
      state.currentAnnotations[state.selectedAnnIdx].confidence = 1.0;
    }
    state.pendingSuggest = null; // dismiss any pending suggestion
    document.getElementById('label-select').value = label.category_id;
    updateAnnList();
    render();
    saveAnnotations();
    return;
  }
  document.getElementById('label-select').value = label.category_id;
  toast(`Label: ${label.name}`, 'info');
}

export function copyFromPrevImage() {
  if (state.currentImageIdx <= 0) {
    toast('No previous image', 'info');
    return;
  }
  const prevImg = state.images[state.currentImageIdx - 1];
  fetchAnnotations(prevImg.image_id)
    .then(data => {
      if (!data.annotations.length) {
        toast('Previous image has no annotations', 'info');
        return;
      }
      pushUndo();
      const copied = data.annotations.map(a => ({
        id: Date.now() + Math.random(),
        bbox: [...a.bbox],
        category_id: a.category_id,
        category_name: a.category_name,
        confidence: a.confidence,
      }));
      state.currentAnnotations.push(...copied);
      updateAnnList();
      render();
      saveAnnotations();
      toast(`Copied ${copied.length} annotations`, 'success');
    });
}

// ── Auto-suggest label ────────────────────────────────────────────────

export function toggleAutoSuggest(on) {
  state.autoSuggestEnabled = on;
  if (!on) {
    state.pendingSuggest = null;
    render();
  }
}

export async function requestLabelSuggestion(annIdx) {
  if (state.currentImageIdx < 0 || annIdx < 0 || annIdx >= state.currentAnnotations.length) return;
  const ann = state.currentAnnotations[annIdx];
  const imgId = state.images[state.currentImageIdx].image_id;

  try {
    const data = await suggestLabel(imgId, ann.bbox);
    if (data.found) {
      state.pendingSuggest = {
        annIdx,
        category_id: data.category_id,
        category_name: data.category_name,
        confidence: data.confidence,
      };
      render();
    } else {
      // No match found — keep user's default label
      state.pendingSuggest = null;
      toast('No label suggestion found', 'info');
    }
  } catch (e) {
    state.pendingSuggest = null;
    toast('Suggest failed', 'error');
  }
}

export function acceptLabelSuggestion() {
  if (!state.pendingSuggest) return;
  const { annIdx, category_id, category_name, confidence } = state.pendingSuggest;
  if (annIdx < 0 || annIdx >= state.currentAnnotations.length) return;
  pushUndo();
  state.currentAnnotations[annIdx].category_id = category_id;
  state.currentAnnotations[annIdx].category_name = category_name;
  state.currentAnnotations[annIdx].confidence = confidence;
  state.pendingSuggest = null;
  document.getElementById('label-select').value = category_id;
  updateAnnList();
  render();
  saveAnnotations();
}

export function rejectLabelSuggestion() {
  if (!state.pendingSuggest) return;
  const { annIdx } = state.pendingSuggest;
  if (annIdx >= 0 && annIdx < state.currentAnnotations.length) {
    const c = parseInt(document.getElementById('label-select').value) || 0;
    state.currentAnnotations[annIdx].category_id = c;
    state.currentAnnotations[annIdx].category_name = getLabelName(c);
    if (state.currentAnnotations[annIdx].confidence === 0) {
      state.currentAnnotations[annIdx].confidence = 1.0;
    }
  }
  state.pendingSuggest = null;
  updateAnnList();
  render();
  saveAnnotations();
}
