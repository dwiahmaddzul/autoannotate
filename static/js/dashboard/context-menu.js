// Project card context menu — show + 6 actions (open, stats, clone, import, rename, delete).

import { state, toast } from './utils.js';
import { cloneProject, importCoco } from './api.js';
import { loadProjects } from './render.js';
import { openEditModal, openConfirmDelete } from './modals.js';

export function showCtxMenu(e, projectId) {
  e.preventDefault();
  state.ctxProjectId = projectId;
  const menu = document.getElementById('ctx-menu');
  menu.style.top = e.clientY + 'px';
  menu.style.left = e.clientX + 'px';
  menu.classList.add('show');
}

function hideCtxMenu() {
  document.getElementById('ctx-menu').classList.remove('show');
}

export function ctxOpen() {
  hideCtxMenu();
  if (state.ctxProjectId) window.location.href = `/project/${state.ctxProjectId}`;
}

export function ctxRename() {
  hideCtxMenu();
  if (state.ctxProjectId) openEditModal(state.ctxProjectId);
}

export async function ctxClone() {
  hideCtxMenu();
  if (!state.ctxProjectId) return;
  const p = state.projects.find(x => x.id === state.ctxProjectId);
  try {
    const data = await cloneProject(state.ctxProjectId, `${p?.name || 'Project'} (copy)`);
    toast(`Cloned → "${data.name}"`, 'success');
    await loadProjects();
  } catch (e) {
    toast('Clone failed', 'error');
  }
}

export function ctxImport() {
  hideCtxMenu();
  if (!state.ctxProjectId) return;
  document.getElementById('import-file').click();
}

export async function doImport(file) {
  if (!file || !state.ctxProjectId) return;
  toast('Importing…', 'info');
  try {
    const data = await importCoco(state.ctxProjectId, file);
    toast(`Imported ${data.imported_images} images, ${data.imported_annotations} annotations`, 'success');
    await loadProjects();
  } catch (e) {
    toast('Import failed', 'error');
  }
  document.getElementById('import-file').value = '';
}

export function ctxStats() {
  hideCtxMenu();
  if (!state.ctxProjectId) return;
  window.location.href = `/project/${state.ctxProjectId}/analytics`;
}

export function ctxDelete() {
  hideCtxMenu();
  if (!state.ctxProjectId) return;
  openConfirmDelete(state.ctxProjectId);
}
