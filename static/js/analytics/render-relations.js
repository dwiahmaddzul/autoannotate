// Cross-class relationship render functions: co-occurrence matrix, train/valid/test
// split preview, and missing-annotation detector list.

import { escHtml } from './utils.js';

export function renderCooccurrence(s) {
  const co = s.cooccurrence || {};
  const labels = co.labels || [];
  const matrix = co.matrix || [];
  if (!labels.length || !matrix.length) {
    document.getElementById('cooccur-matrix').innerHTML = `<div style="padding:8px;color:var(--text-muted);font-size:11px;">No co-occurrence data.</div>`;
    return;
  }
  const maxVal = Math.max(...matrix.flat(), 1);
  let head = `<tr><th></th>${labels.map(l => `<th>${escHtml(l)}</th>`).join('')}</tr>`;
  let body = '';
  for (let i = 0; i < labels.length; i++) {
    const rowCells = matrix[i].map(v => {
      const op = (v / maxVal * 0.85 + 0.05).toFixed(2);
      return `<td style="background:rgba(79,140,255,${op});">${v}</td>`;
    }).join('');
    body += `<tr><th class="row-label">${escHtml(labels[i])}</th>${rowCells}</tr>`;
  }
  document.getElementById('cooccur-matrix').innerHTML = `
    <table class="matrix">
      <thead>${head}</thead>
      <tbody>${body}</tbody>
    </table>
  `;
}

export function renderSplitPreview(s) {
  const sp = s.split_preview || {};
  const ratios = sp.ratios || { train: 0, valid: 0, test: 0 };
  const counts = sp.image_counts || {};
  const nulls = sp.null_images || {};
  document.getElementById('split-summary').innerHTML = `
    Ratios: ${(ratios.train*100).toFixed(0)} / ${(ratios.valid*100).toFixed(0)} / ${(ratios.test*100).toFixed(0)} · 
    Images: ${counts.train||0} / ${counts.valid||0} / ${counts.test||0} · 
    Null: ${nulls.train||0} / ${nulls.valid||0} / ${nulls.test||0}
  `;

  const rows = sp.class_distribution || [];
  const body = rows.map(r => {
    const missTrain = r.train === 0 ? 'warn' : '';
    const missValid = r.valid === 0 ? 'warn' : '';
    const missTest = r.test === 0 ? 'warn' : '';
    return `<tr>
      <td>${escHtml(r.name)}</td>
      <td class="${missTrain}">${r.train}</td>
      <td class="${missValid}">${r.valid}</td>
      <td class="${missTest}">${r.test}</td>
    </tr>`;
  }).join('');

  document.getElementById('split-table').innerHTML = `
    <table class="table">
      <thead><tr><th>Class</th><th>Train</th><th>Valid</th><th>Test</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
  `;
}

export function renderMissing(s) {
  const list = s.missing_annotations || [];
  const el = document.getElementById('missing-list');
  if (!list.length) {
    el.innerHTML = `<div style="font-size:11px;color:var(--text-muted);padding:8px 0;">No low-count images detected.</div>`;
    return;
  }
  const thr = s.missing_threshold || 0;
  el.innerHTML = `
    <div style="font-size:10px;color:var(--text-muted);padding:6px 0;">Threshold: ${thr} bbox</div>
    ${list.map(i => `<div class="list-row"><span title="${escHtml(i.filename)}">${escHtml(i.filename)}</span><span class="mono">${i.count}</span></div>`).join('')}
  `;
}
