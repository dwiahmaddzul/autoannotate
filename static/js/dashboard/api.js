// Thin fetch wrappers for the dashboard page. Errors propagate to callers.

export async function fetchStatus() {
  const r = await fetch('/api/status');
  return r.json();
}

export async function fetchProjects() {
  const r = await fetch('/api/projects');
  return r.json();
}

export async function fetchProjectSummary(projectId) {
  const r = await fetch(`/api/projects/${projectId}/summary`);
  return r.json();
}

export async function createProject(formData) {
  return fetch('/api/projects', { method: 'POST', body: formData });
}

export async function updateProject(projectId, payload) {
  return fetch(`/api/projects/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteProject(projectId) {
  return fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
}

export async function cloneProject(projectId, newName) {
  const r = await fetch(`/api/projects/${projectId}/clone`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  });
  return r.json();
}

export async function importCoco(projectId, file) {
  const fd = new FormData();
  fd.append('file', file);
  const r = await fetch(`/api/projects/${projectId}/import-coco`, {
    method: 'POST',
    body: fd,
  });
  return r.json();
}
