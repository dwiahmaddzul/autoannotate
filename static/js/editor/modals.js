// Modal dialogs: upload (images/video), export, and the batch re-annotate
// action. Also handles tab switching inside the upload modal and the
// click-outside-to-close behaviour.

import { state, projectId } from './state.js';
import { toast } from './utils.js';
import {
  uploadImagesApi,
  uploadVideoApi,
  fetchAnnotations,
  batchReannotateApi,
} from './api.js';
import {
  refreshImageList,
  selectImage,
} from './images.js';
import { updateAnnList } from './annotations.js';
import { render } from './canvas-render.js';

export function openUploadModal() {
  document.getElementById('upload-modal').classList.add('show');
}

export function openExportModal() {
  let ta = 0;
  state.images.forEach(i => ta += i.num_annotations);
  document.getElementById('exp-imgs').textContent = state.images.length;
  document.getElementById('exp-anns').textContent = ta;
  document.getElementById('exp-cats').textContent = state.allLabels.length;
  updateExportSplit();
  document.getElementById('export-modal').classList.add('show');
}

export function updateExportSplit() {
  let train = parseInt(document.getElementById('exp-train').value) || 80;
  let valid = parseInt(document.getElementById('exp-valid').value) || 10;
  train = Math.max(0, Math.min(95, train));
  valid = Math.max(0, Math.min(40, valid));
  if (train + valid > 100) valid = Math.max(0, 100 - train);
  const test = Math.max(0, 100 - train - valid);
  document.getElementById('exp-train').value = train;
  document.getElementById('exp-valid').value = valid;
  document.getElementById('exp-test').value = test;
  document.getElementById('exp-split-val').textContent = `${train}% / ${valid}% / ${test}%`;
}

export function closeModal(id) {
  document.getElementById(id).classList.remove('show');
}

export function switchTab(t) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.textContent.toLowerCase() === t));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  document.getElementById(`tab-${t}`).classList.add('active');
}

export function doExport() {
  if (!state.images.length) { toast('No images', 'error'); return; }
  const train = parseInt(document.getElementById('exp-train').value) || 80;
  const valid = parseInt(document.getElementById('exp-valid').value) || 10;
  const test = Math.max(0, 100 - train - valid);
  if (train + valid > 100) { toast('Invalid split', 'error'); return; }
  const a = document.createElement('a');
  a.href = `/api/projects/${projectId}/export?train_ratio=${train / 100}&valid_ratio=${valid / 100}&test_ratio=${test / 100}`;
  a.download = 'dataset.zip';
  document.body.appendChild(a);
  a.click();
  a.remove();
  closeModal('export-modal');
  setTimeout(() => toast('Export downloaded!', 'success'), 1000);
}

// ── Upload actions ────────────────────────────────────────────────────

export async function uploadImages() {
  const files = document.getElementById('file-images').files;
  if (!files.length) return;
  const conf = parseFloat(document.getElementById('img-confidence').value) || 0.5;
  const btn = document.getElementById('btn-upload-imgs');
  const prog = document.getElementById('prog-images');
  const fill = prog.querySelector('.progress-fill');
  btn.disabled = true;
  prog.classList.add('active');
  fill.classList.add('real');
  fill.style.width = '0%';

  let done = 0;
  const total = files.length;
  const allResults = [];

  // Upload one-by-one for real progress
  for (const f of files) {
    btn.textContent = `Processing ${done + 1}/${total}…`;
    try {
      const r = await uploadImagesApi(f, conf);
      if (r.images) allResults.push(...r.images);
    } catch (e) {}
    done++;
    fill.style.width = `${(done / total * 100).toFixed(0)}%`;
  }

  toast(`Uploaded ${allResults.length} images`, 'success');
  closeModal('upload-modal');
  await refreshImageList();
  if (allResults.length) selectImage(state.images.length - allResults.length);

  btn.disabled = false;
  btn.textContent = 'Upload & Auto-Annotate';
  prog.classList.remove('active');
  fill.classList.remove('real');
}

export async function uploadVideo() {
  const file = document.getElementById('file-video').files[0];
  if (!file) return;
  const interval = parseInt(document.getElementById('vid-interval').value) || 30;
  const conf = parseFloat(document.getElementById('vid-confidence').value) || 0.5;
  const btn = document.getElementById('btn-upload-vid');
  const prog = document.getElementById('prog-video');
  btn.disabled = true;
  btn.textContent = 'Extracting…';
  prog.classList.add('active');
  try {
    const r = await uploadVideoApi(file, interval, conf);
    toast(`Extracted ${r.extracted} frames`, 'success');
    closeModal('upload-modal');
    await refreshImageList();
    if (r.images.length) selectImage(state.images.length - r.images.length);
  } catch (e) {
    toast('Upload failed: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Upload & Extract';
    prog.classList.remove('active');
  }
}

export async function batchReannotate() {
  const conf = prompt('Confidence threshold for re-annotation:', '0.5');
  if (conf === null) return;
  const confVal = parseFloat(conf) || 0.5;
  if (!confirm(`Re-annotate ALL ${state.images.length} images with confidence ${confVal}?\nThis will REPLACE all existing annotations.`)) return;

  toast('Re-annotating all images…', 'info');
  try {
    const data = await batchReannotateApi(confVal);
    toast(`Done! ${data.processed} images, ${data.total_annotations} annotations`, 'success');
    await refreshImageList();
    // Force reload current image annotations without saving old state
    if (state.currentImageIdx >= 0) {
      const img = state.images[state.currentImageIdx];
      const r2 = await fetchAnnotations(img.image_id);
      state.currentAnnotations = r2.annotations;
      state.selectedAnnIdx = -1;
      state.selectedAnnSet.clear();
      updateAnnList();
      render();
    }
  } catch (e) {
    toast('Batch re-annotate failed', 'error');
  }
}
