// Image list rendering, filtering, selection, navigation, and sidebar
// right-click context menu.

import { state, undoStack, redoStack } from './state.js';
import { toast } from './utils.js';
import { fetchImages, fetchAnnotations, deleteImage } from './api.js';
import { resizeCanvas, render } from './canvas-render.js';
import { updateStatusbar } from './utils.js';
import {
  saveAnnotations,
  updateAnnList,
  acceptLabelSuggestion,
} from './annotations.js';

export async function refreshImageList() {
  const r = await fetchImages();
  state.images = r.images;
  document.getElementById('img-count').textContent = state.images.length;
  renderImageList();
}

export function refreshImageListFiltered() {
  state.imgFilterMode = document.getElementById('img-filter').value;
  renderImageList();
}

export function renderImageList() {
  const list = document.getElementById('image-list');
  let filtered = state.images;
  if (state.imgFilterMode === 'annotated') filtered = state.images.filter(i => i.num_annotations > 0);
  else if (state.imgFilterMode === 'unannotated') filtered = state.images.filter(i => i.num_annotations === 0);
  else if (state.imgFilterMode === 'upload') filtered = state.images.filter(i => i.source === 'upload');
  else if (state.imgFilterMode === 'video') filtered = state.images.filter(i => i.source === 'video');

  if (!filtered.length) {
    list.innerHTML = `<div style="padding:24px 12px;text-align:center;color:var(--text-muted);font-size:11px;">${state.images.length ? 'No matches' : 'No images yet.<br>Upload to start.'}</div>`;
    return;
  }
  list.innerHTML = filtered.map(img => {
    const i = state.images.indexOf(img);
    return `
    <div class="img-item ${i === state.currentImageIdx ? 'active' : ''}" data-img-idx="${i}">
      <img class="img-thumb" src="/api/image/${img.image_id}" loading="lazy" alt="">
      <div class="img-info">
        <div class="img-name" title="${img.filename}">${img.filename}</div>
        <div class="img-meta">${img.width}×${img.height} · ${img.num_annotations} bbox</div>
      </div>
    </div>`;
  }).join('');
}

export async function selectImage(idx) {
  if (idx < 0 || idx >= state.images.length) return;
  if (state.currentImageIdx >= 0 && state.currentImageIdx < state.images.length) {
    if (state.pendingSuggest) acceptLabelSuggestion(); // auto-accept before switching
    await saveAnnotations();
  }
  state.currentImageIdx = idx;
  state.selectedAnnIdx = -1;
  state.selectedAnnSet.clear();
  state.currentAnnotations = [];
  state.hoveredAnnIdx = -1;
  state.pendingSuggest = null;
  state.userZoom = null;
  state.hiddenClasses.clear();
  if (document.getElementById('ann-filter')) document.getElementById('ann-filter').value = '';
  undoStack.length = 0;
  redoStack.length = 0;
  const img = state.images[idx];
  document.querySelectorAll('.img-item').forEach((el, i) => el.classList.toggle('active', i === idx));
  const r = await fetchAnnotations(img.image_id);
  state.currentAnnotations = r.annotations;
  state.canvasImg = new Image();
  state.canvasImg.onload = () => { resizeCanvas(); render(); };
  state.canvasImg.src = `/api/image/${img.image_id}`;
  if (state.canvasImg.complete) { resizeCanvas(); render(); }
  document.getElementById('canvas-hint').style.display = 'none';
  updateAnnList();
  updateStatusbar();
}

export function navigateImage(d) {
  const n = state.currentImageIdx + d;
  if (n >= 0 && n < state.images.length) selectImage(n);
}

// ── Sidebar context menu ──────────────────────────────────────────────

export function onSidebarContext(e) {
  const item = e.target.closest('.img-item');
  if (!item) return;
  e.preventDefault();
  const idx = [...item.parentElement.children].filter(c => c.classList.contains('img-item')).indexOf(item);
  // Find actual image index from filtered list
  const filter = document.getElementById('img-filter').value;
  let filtered = state.images;
  if (filter === 'annotated') filtered = state.images.filter(i => i.num_annotations > 0);
  else if (filter === 'unannotated') filtered = state.images.filter(i => i.num_annotations === 0);
  else if (filter === 'upload') filtered = state.images.filter(i => i.source === 'upload');
  else if (filter === 'video') filtered = state.images.filter(i => i.source === 'video');
  const fImg = filtered[idx];
  state.sidebarCtxImgIdx = fImg ? state.images.indexOf(fImg) : -1;

  const menu = document.getElementById('sidebar-ctx');
  menu.style.top = e.clientY + 'px';
  menu.style.left = e.clientX + 'px';
  menu.classList.add('show');
}

export async function sidebarCtxDelete() {
  document.getElementById('sidebar-ctx').classList.remove('show');
  if (state.sidebarCtxImgIdx < 0 || state.sidebarCtxImgIdx >= state.images.length) return;
  const img = state.images[state.sidebarCtxImgIdx];
  if (!confirm(`Delete "${img.filename}"?`)) return;
  try {
    await deleteImage(img.image_id);
    toast('Image deleted', 'success');
    if (state.currentImageIdx === state.sidebarCtxImgIdx) {
      state.currentImageIdx = -1;
      state.currentAnnotations = [];
    } else if (state.currentImageIdx > state.sidebarCtxImgIdx) {
      state.currentImageIdx--;
    }
    await refreshImageList();
    if (state.images.length > 0 && state.currentImageIdx < 0) selectImage(0);
    else render();
  } catch (e) {
    toast('Delete failed', 'error');
  }
}
