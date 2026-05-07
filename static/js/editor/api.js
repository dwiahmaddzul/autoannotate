// Thin fetch wrappers for the editor page. Each wrapper calls fetch() and
// returns the parsed JSON (or the raw Response for callers that need ok/status).

import { projectId } from './state.js';

export async function fetchProjectInfo() {
  return (await fetch(`/api/projects/${projectId}`)).json();
}

export async function loadModel() {
  return (await fetch(`/api/projects/${projectId}/load-model`, { method: 'POST' })).json();
}

export async function fetchLabels() {
  return (await fetch(`/api/projects/${projectId}/labels`)).json();
}

export async function addLabel(name) {
  return fetch(`/api/projects/${projectId}/labels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export async function fetchImages() {
  return (await fetch(`/api/projects/${projectId}/images`)).json();
}

export async function fetchAnnotations(imageId) {
  return (await fetch(`/api/annotations/${imageId}`)).json();
}

export async function putAnnotations(imageId, annotations) {
  return fetch(`/api/annotations/${imageId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ annotations }),
  });
}

export async function suggestLabel(imageId, bbox) {
  const resp = await fetch(`/api/suggest-label/${imageId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bbox }),
  });
  return resp.json();
}

export async function uploadImagesApi(file, confidence) {
  const fd = new FormData();
  fd.append('files', file);
  fd.append('confidence', confidence);
  return (await fetch(`/api/projects/${projectId}/upload-images`, { method: 'POST', body: fd })).json();
}

export async function uploadVideoApi(file, frameInterval, confidence) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('frame_interval', frameInterval);
  fd.append('confidence', confidence);
  return (await fetch(`/api/projects/${projectId}/upload-video`, { method: 'POST', body: fd })).json();
}

export async function deleteImage(imageId) {
  return fetch(`/api/image/${imageId}`, { method: 'DELETE' });
}

export async function batchReannotateApi(confidence) {
  const resp = await fetch(`/api/projects/${projectId}/batch-reannotate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confidence }),
  });
  return resp.json();
}
