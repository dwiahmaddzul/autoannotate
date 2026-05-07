// On-demand scans (brightness distribution + duplicate detection).
// These endpoints are expensive so they're not auto-loaded; user clicks the
// "Run Scan" button to trigger them.

import { fetchBrightness, fetchDuplicates } from './api.js';
import { escHtml } from './utils.js';

export async function loadBrightness() {
  const btn = document.getElementById('btn-brightness');
  btn.disabled = true; btn.textContent = 'Scanning…';
  try {
    const b = await fetchBrightness();
    renderBrightness(b);
  } catch (e) {
    document.getElementById('brightness-content').innerHTML = `<div style="color:var(--danger);">Failed: ${escHtml(e.message)}</div>`;
  } finally {
    btn.disabled = false; btn.textContent = 'Run Scan';
  }
}

function renderBrightness(b) {
  if (b.empty) {
    document.getElementById('brightness-content').innerHTML = `<div style="font-size:11px;color:var(--text-muted);">No images.</div>`;
    return;
  }
  const dist = b.brightness_distribution || [];
  const maxVal = Math.max(...dist.map(d => d.count), 1);
  const hist = dist.map((d, i) => {
    const pct = d.count / maxVal * 100;
    return `<div class="hist-bar-wrap">
      <div class="hist-count">${d.count || ''}</div>
      <div class="hist-bar" style="height:${Math.max(pct, 2)}%;background:var(--orange);"></div>
      <div class="hist-label">${i*10}%</div>
    </div>`;
  }).join('');
  document.getElementById('brightness-content').innerHTML = `
    <div class="histogram" style="height:110px;">${hist}</div>
    <div style="font-size:10px;color:var(--text-muted);margin-top:6px;">Avg brightness: ${b.brightness_avg} · Avg contrast: ${b.contrast_avg} · Processed ${b.processed}/${b.image_count}</div>
  `;
}

export async function loadDuplicates() {
  const btn = document.getElementById('btn-dup');
  btn.disabled = true; btn.textContent = 'Scanning…';
  try {
    const d = await fetchDuplicates();
    renderDuplicates(d);
  } catch (e) {
    document.getElementById('duplicate-content').innerHTML = `<div style="color:var(--danger);">Failed: ${escHtml(e.message)}</div>`;
  } finally {
    btn.disabled = false; btn.textContent = 'Run Scan';
  }
}

function renderDuplicates(d) {
  if (d.empty) {
    document.getElementById('duplicate-content').innerHTML = `<div style="font-size:11px;color:var(--text-muted);">No images.</div>`;
    return;
  }
  const exact = d.exact_groups || [];
  const near = d.near_pairs || [];
  let html = `
    <div class="mini-stat"><span class="k">Exact groups</span><span class="v">${exact.length}</span></div>
    <div class="mini-stat"><span class="k">Near pairs</span><span class="v">${near.length} (d ≤ ${d.distance_threshold})</span></div>
    <div class="mini-stat"><span class="k">Processed</span><span class="v">${d.processed}/${d.image_count}</span></div>
  `;

  if (exact.length) {
    html += `<div style="margin-top:10px;font-size:10px;color:var(--text-muted);">Exact duplicates</div>`;
    html += `<div class="list-box" style="max-height:140px;">` + exact.map((g, i) => {
      const names = g.images.map(x => escHtml(x.filename)).join(', ');
      return `<div class="list-row"><span>Group ${i+1}</span><span class="mono">${names}</span></div>`;
    }).join('') + `</div>`;
  }

  if (near.length) {
    html += `<div style="margin-top:10px;font-size:10px;color:var(--text-muted);">Near duplicates</div>`;
    html += `<div class="list-box" style="max-height:140px;">` + near.map(p => {
      const a = escHtml(p.a.filename); const b = escHtml(p.b.filename);
      return `<div class="list-row"><span>${a} ↔ ${b}</span><span class="mono">d=${p.distance}</span></div>`;
    }).join('') + `</div>`;
  }

  document.getElementById('duplicate-content').innerHTML = html;
}
