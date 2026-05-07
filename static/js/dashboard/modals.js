// Modal dialogs: create/edit project + delete confirmation.

import { state, toast } from './utils.js';
import { createProject, updateProject, deleteProject } from './api.js';
import { loadProjects } from './render.js';

export function openCreateModal() {
  state.editingId = null;
  document.getElementById('modal-title').textContent = 'New Project';
  document.getElementById('modal-submit').textContent = 'Create Project';
  document.getElementById('input-name').value = '';
  document.getElementById('input-desc').value = '';
  document.getElementById('model-fields').style.display = 'block';
  document.getElementById('create-progress').style.display = 'none';
  document.getElementById('create-modal').classList.add('show');
  setTimeout(() => document.getElementById('input-name').focus(), 100);
}

export function openEditModal(id) {
  const p = state.projects.find(x => x.id === id);
  if (!p) return;
  state.editingId = id;
  document.getElementById('modal-title').textContent = 'Edit Project';
  document.getElementById('modal-submit').textContent = 'Save Changes';
  document.getElementById('input-name').value = p.name;
  document.getElementById('input-desc').value = p.description || '';
  document.getElementById('model-fields').style.display = 'none'; // can't change model after creation
  document.getElementById('create-progress').style.display = 'none';
  document.getElementById('create-modal').classList.add('show');
  setTimeout(() => document.getElementById('input-name').focus(), 100);
}

export function closeModal() {
  document.getElementById('create-modal').classList.remove('show');
  state.editingId = null;
}

export async function submitProject() {
  const name = document.getElementById('input-name').value.trim();
  if (!name) { toast('Enter a project name', 'error'); return; }
  const description = document.getElementById('input-desc').value.trim();

  if (state.editingId) {
    await updateProject(state.editingId, { name, description });
    toast('Project updated', 'success');
    closeModal();
    await loadProjects();
    return;
  }

  // New project — requires model + class files
  const modelFile = document.getElementById('input-model-file').files[0];
  const classFile = document.getElementById('input-class-file').files[0];
  const modelType = document.getElementById('input-model-type').value;

  if (!modelFile) { toast('Upload model weights file (.pth/.pt)', 'error'); return; }
  if (!classFile) { toast('Upload class names file (.txt)', 'error'); return; }

  const btn = document.getElementById('modal-submit');
  const prog = document.getElementById('create-progress');
  btn.disabled = true;
  prog.style.display = 'block';
  document.getElementById('create-status').textContent = `Uploading ${modelFile.name}…`;

  const fd = new FormData();
  fd.append('name', name);
  fd.append('description', description);
  fd.append('model_type', modelType);
  fd.append('model_file', modelFile);
  fd.append('class_file', classFile);

  try {
    const resp = await createProject(fd);
    if (!resp.ok) {
      const err = await resp.json();
      toast(err.detail || 'Failed', 'error');
      return;
    }
    await resp.json();
    toast(`Project "${name}" created`, 'success');
    closeModal();
    await loadProjects();
  } catch (e) {
    toast('Failed: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
    prog.style.display = 'none';
  }
}

export function openConfirmDelete(projectId) {
  state.ctxProjectId = projectId;
  const p = state.projects.find(x => x.id === projectId);
  document.getElementById('confirm-name').textContent = p ? p.name : 'this project';
  document.getElementById('confirm-modal').classList.add('show');
}

export function closeConfirmDelete() {
  document.getElementById('confirm-modal').classList.remove('show');
}

export async function confirmDelete() {
  if (!state.ctxProjectId) return;
  await deleteProject(state.ctxProjectId);
  closeConfirmDelete();
  toast('Project deleted', 'success');
  await loadProjects();
  state.ctxProjectId = null;
}
