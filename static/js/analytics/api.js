// Thin fetch wrappers for the analytics page. All endpoints return JSON.
// Errors propagate to callers (caller decides UX for failures).

import { projectId } from './utils.js';

export async function fetchProjectInfo() {
  const r = await fetch(`/api/projects/${projectId}`);
  return r.json();
}

export async function fetchAnalytics() {
  const r = await fetch(`/api/projects/${projectId}/analytics`);
  return r.json();
}

export async function fetchBrightness() {
  const r = await fetch(`/api/projects/${projectId}/brightness`);
  return r.json();
}

export async function fetchDuplicates() {
  const r = await fetch(`/api/projects/${projectId}/duplicates`);
  return r.json();
}
