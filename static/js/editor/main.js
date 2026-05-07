// Entry point for the editor page.
//
// Responsibilities:
// 1. Wire callbacks between modules that would otherwise form a cycle
//    (undo ↔ annotations).
// 2. Bind all DOM event listeners that previously used inline `onclick`,
//    `onchange`, `oninput`, `onkeydown`, etc. attributes.
// 3. Run init() to fetch project metadata, load the model, populate the
//    label dropdown, list images, and prep file-input drop zones.
//
// canvas-events.js side-effects bind canvas + window + document handlers at
// import time, so just importing it here is enough.

import { state } from './state.js';
import { fetchProjectInfo, loadModel } from './api.js';
import {
  loadLabels,
  showNewLabelInput,
  hideNewLabelInput,
  addNewLabel,
  wireLabelCallbacks,
} from './labels.js';
import {
  refreshImageList,
  refreshImageListFiltered,
  selectImage,
  navigateImage,
  onSidebarContext,
  sidebarCtxDelete,
} from './images.js';
import {
  saveAnnotations,
  updateAnnList,
  toggleClassVis,
  toggleAutoSuggest,
  copyFromPrevImage,
  selectAnnotation,
  deleteAnnotation,
  deleteSelected,
  onLabelChange,
} from './annotations.js';
import { wireUndoCallbacks } from './undo.js';
import { resizeCanvas, render, resetZoom } from './canvas-render.js';
import { setTool } from './canvas-events.js';
import {
  openUploadModal,
  openExportModal,
  updateExportSplit,
  closeModal,
  switchTab,
  doExport,
  uploadImages,
  uploadVideo,
  batchReannotate,
} from './modals.js';

// ── Wire forward-declared callbacks to break cycles ──────────────────

wireUndoCallbacks({ render, updateAnnList, saveAnnotations });
wireLabelCallbacks({ updateAnnList, render, saveAnnotations });

// ── Init: fetch project + model + labels + images, then start canvas ──

async function init() {
  const b = document.getElementById('model-status');

  // Project info
  let projInfo = null;
  try {
    projInfo = await fetchProjectInfo();
    document.getElementById('project-name').textContent = projInfo.name;
    document.title = `${projInfo.name} — AutoAnnotate`;
  } catch (e) {
    document.getElementById('project-name').textContent = 'Unknown Project';
  }

  // Load model for this project
  b.textContent = 'Loading model…';
  b.style.color = 'var(--warning)';
  try {
    const mr = await loadModel();
    b.textContent = `${mr.device.toUpperCase()} · ${mr.model_type} · ${mr.num_classes}cls`;
    b.style.color = '';
  } catch (e) {
    b.textContent = 'Model failed';
    b.style.color = 'var(--danger)';
  }

  await loadLabels();
  await refreshImageList();
  setupFileInputs();
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
}

function setupFileInputs() {
  const fi = document.getElementById('file-images');
  const fv = document.getElementById('file-video');
  fi.addEventListener('change', () => {
    document.getElementById('btn-upload-imgs').disabled = fi.files.length === 0;
    const l = document.getElementById('img-file-list');
    l.innerHTML = '';
    for (const f of fi.files) l.innerHTML += `<div>${f.name} (${(f.size / 1024).toFixed(0)}K)</div>`;
  });
  fv.addEventListener('change', () => {
    document.getElementById('btn-upload-vid').disabled = fv.files.length === 0;
    const l = document.getElementById('vid-file-list');
    l.innerHTML = '';
    if (fv.files[0]) l.innerHTML = `<div>${fv.files[0].name} (${(fv.files[0].size / 1048576).toFixed(1)}M)</div>`;
  });
  ['drop-images', 'drop-video'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dragover'); });
    el.addEventListener('dragleave', () => el.classList.remove('dragover'));
  });
  document.getElementById('drop-images').addEventListener('drop', e => {
    e.preventDefault();
    e.currentTarget.classList.remove('dragover');
    fi.files = e.dataTransfer.files;
    fi.dispatchEvent(new Event('change'));
  });
  document.getElementById('drop-video').addEventListener('drop', e => {
    e.preventDefault();
    e.currentTarget.classList.remove('dragover');
    fv.files = e.dataTransfer.files;
    fv.dispatchEvent(new Event('change'));
  });

  // Drop zones are also clickable to open file picker
  document.getElementById('drop-images').addEventListener('click', () => fi.click());
  document.getElementById('drop-video').addEventListener('click', () => fv.click());
}

// ── DOM event bindings for static elements ──────────────────────────

const bind = (id, ev, fn) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener(ev, fn);
};

// Topbar
bind('btn-back', 'click', () => { window.location.href = '/'; });
bind('btn-upload', 'click', openUploadModal);
bind('tool-select', 'click', () => setTool('select'));
bind('tool-draw', 'click', () => setTool('draw'));
bind('btn-delete', 'click', deleteSelected);
bind('btn-export', 'click', openExportModal);

// Sidebar
bind('img-filter', 'change', refreshImageListFiltered);
bind('btn-batch-reannotate', 'click', batchReannotate);
bind('image-list', 'contextmenu', onSidebarContext);

// Right panel: annotation filter + confidence slider + label dropdown
bind('ann-filter', 'input', updateAnnList);
bind('label-select', 'change', onLabelChange);

const confSlider = document.getElementById('conf-slider');
if (confSlider) {
  confSlider.addEventListener('input', () => {
    document.getElementById('conf-val').textContent = `${confSlider.value}%`;
    render();
  });
}

// Label management
bind('btn-add-label', 'click', showNewLabelInput);
bind('btn-confirm-label', 'click', addNewLabel);
bind('btn-cancel-label', 'click', hideNewLabelInput);

const newLabelInput = document.getElementById('new-label-input');
if (newLabelInput) {
  newLabelInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') addNewLabel();
    else if (e.key === 'Escape') hideNewLabelInput();
  });
}

// Image navigation
bind('btn-prev-img', 'click', () => navigateImage(-1));
bind('btn-next-img', 'click', () => navigateImage(1));
bind('btn-copy-prev', 'click', copyFromPrevImage);

// Tools collapse panel
bind('tools-toggle', 'click', () => {
  const body = document.getElementById('tools-body');
  body.style.display = body.style.display === 'none' ? 'block' : 'none';
  document.querySelector('#tools-toggle .chevron')?.classList.toggle('open');
});

// Tool option toggles (original ids start with opt-)
bind('opt-smart-select', 'change', e => { state.smartSelectEnabled = e.target.checked; render(); });
bind('opt-auto-suggest', 'change', e => toggleAutoSuggest(e.target.checked));
bind('opt-hide-labels', 'change', e => { state.hideLabelsMode = e.target.checked; render(); });

// Statusbar zoom click → reset zoom
bind('sb-zoom', 'click', resetZoom);

// Modals: close × buttons + click-outside-to-close
document.querySelectorAll('[data-close]').forEach(el => {
  el.addEventListener('click', () => closeModal(el.dataset.close));
});
['upload-modal', 'export-modal'].forEach(id => {
  document.getElementById(id).addEventListener('click', e => {
    if (e.target.classList.contains('modal-overlay')) closeModal(id);
  });
});

// Upload modal: tab switching + actions
document.querySelectorAll('[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});
bind('btn-upload-imgs', 'click', uploadImages);
bind('btn-upload-vid', 'click', uploadVideo);

// Export modal: split inputs + Export button
['exp-train', 'exp-valid'].forEach(id => bind(id, 'input', updateExportSplit));
bind('btn-do-export', 'click', doExport);

// Sidebar ctx menu: close-on-click-outside + delete action
document.addEventListener('click', e => {
  const m = document.getElementById('sidebar-ctx');
  if (m && !m.contains(e.target)) m.classList.remove('show');
});
bind('sidebar-ctx-delete', 'click', sidebarCtxDelete);

// Image list: click delegation (image cards rendered with data-img-idx)
const imageList = document.getElementById('image-list');
if (imageList) {
  imageList.addEventListener('click', e => {
    const item = e.target.closest('[data-img-idx]');
    if (!item) return;
    selectImage(parseInt(item.dataset.imgIdx, 10));
  });
}

// Annotation list: click delegation
const annList = document.getElementById('ann-list');
if (annList) {
  annList.addEventListener('click', e => {
    const target = e.target.closest('[data-ann-action]');
    if (!target) return;
    const action = target.dataset.annAction;
    const idx = parseInt(target.dataset.idx, 10);
    if (action === 'select') {
      selectAnnotation(idx);
    } else if (action === 'delete') {
      e.stopPropagation();
      deleteAnnotation(idx);
    }
  });
}

// Class visibility panel: click delegation
const classVis = document.getElementById('class-vis');
if (classVis) {
  classVis.addEventListener('click', e => {
    const item = e.target.closest('[data-cv-id]');
    if (!item) return;
    toggleClassVis(parseInt(item.dataset.cvId, 10));
  });
}

// Boot
init();
