// Main render orchestrator for the analytics page.
//
// `renderAnalytics(s)` is the entry — given the analytics payload from the
// API, it paints the hero (health ring + summary cards), warning panel,
// and all top-of-page chart sections (class distribution, size buckets,
// confidence histogram, spatial heatmap, aspect-ratio scatter, per-image
// summary, per-class average area). It then delegates the remaining sections
// to specialised modules (bbox quality, relations, readiness).
//
// Two close cousins live in this file because they belong to the same
// "data-quality overview" cluster as the orchestrator: renderNullTracker and
// renderDensity.

import { escHtml, formatArea } from './utils.js';
import { renderBboxQuality, renderResizeImpact, renderTimeEstimate } from './render-bbox.js';
import { renderCooccurrence, renderSplitPreview, renderMissing } from './render-relations.js';
import { renderReadiness, renderAugmentations } from './render-readiness.js';

export function renderAnalytics(s) {
  const hs = s.health_score;
  const hsColor = hs >= 80 ? 'var(--success)' : hs >= 50 ? 'var(--warning)' : 'var(--danger)';
  const hsMsg = hs >= 80 ? 'Great! Dataset is well-balanced and clean.'
    : hs >= 50 ? 'Decent, but some issues need attention.'
    : 'Needs work — review the warnings below.';

  // Circumference for health ring
  const circumference = 2 * Math.PI * 38;
  const offset = circumference - (hs / 100) * circumference;

  // ── Hero ──
  document.getElementById('hero-section').innerHTML = `
    <div class="health-ring">
      <svg viewBox="0 0 88 88">
        <circle class="bg" cx="44" cy="44" r="38"/>
        <circle class="fg" cx="44" cy="44" r="38"
          stroke="${hsColor}"
          stroke-dasharray="${circumference}"
          stroke-dashoffset="${offset}"/>
      </svg>
      <div class="health-value" style="color:${hsColor};">${hs}</div>
    </div>
    <div class="hero-info">
      <div class="hero-title">Dataset Health Score</div>
      <div class="hero-subtitle">${hsMsg}</div>
    </div>
  `;

  // ── Stats Row ──
  document.getElementById('stats-row').innerHTML = `
    <div class="stat-card">
      <div class="value" style="color:var(--accent);">${s.image_count}</div>
      <div class="label">Images</div>
    </div>
    <div class="stat-card">
      <div class="value" style="color:var(--success);">${s.annotation_count}</div>
      <div class="label">Annotations</div>
    </div>
    <div class="stat-card">
      <div class="value" style="color:var(--warning);">${s.avg_per_image}</div>
      <div class="label">Avg / Image</div>
    </div>
    <div class="stat-card">
      <div class="value" style="color:${s.unannotated_images > 0 ? 'var(--danger)' : 'var(--success)'};">${s.annotated_images}/${s.image_count}</div>
      <div class="label">Annotated</div>
    </div>
    <div class="stat-card">
      <div class="value" style="color:var(--purple);">${s.class_distribution.length}</div>
      <div class="label">Classes</div>
    </div>
  `;

  // ── Warnings ──
  const warnings = [];
  if (s.imbalance_warning) warnings.push(`Class imbalance: ${s.imbalance_ratio}:1 ratio (recommend &lt; 10:1)`);
  if (s.overlap_duplicates > 0) warnings.push(`${s.overlap_duplicates} overlapping bbox pairs (IoU &gt; 0.8) — possible duplicates`);
  if (s.low_confidence_count > 5) warnings.push(`${s.low_confidence_count} low-confidence annotations (&lt; 40%) across ${s.low_confidence_images} images`);
  if (s.aspect_ratio_outliers > 3) warnings.push(`${s.aspect_ratio_outliers} extreme aspect ratios (&gt; 4:1) — check annotation quality`);
  if (s.unannotated_images > s.image_count * 0.3) warnings.push(`${s.unannotated_images} unannotated images (${Math.round(s.unannotated_images/s.image_count*100)}%)`);
  if (s.null_ratio !== undefined) {
    if (s.null_ratio < (s.null_recommend_min || 0.05)) warnings.push(`Null images too low (${(s.null_ratio*100).toFixed(1)}%). Target 5-10%.`);
    if (s.null_ratio > (s.null_recommend_max || 0.15)) warnings.push(`Null images too high (${(s.null_ratio*100).toFixed(1)}%). Review negatives.`);
  }
  if (s.split_preview && s.split_preview.missing_classes && s.split_preview.missing_classes.length > 0) {
    warnings.push(`${s.split_preview.missing_classes.length} classes missing in one or more splits`);
  }
  if (s.bbox_quality && (s.bbox_quality.too_small_ratio > 0.05 || s.bbox_quality.too_large_ratio > 0.02)) {
    warnings.push(`BBox quality issues: small ${(s.bbox_quality.too_small_ratio*100).toFixed(1)}% / large ${(s.bbox_quality.too_large_ratio*100).toFixed(1)}%`);
  }
  if (s.missing_annotations && s.missing_annotations.length > 0) {
    warnings.push(`${s.missing_annotations.length} images below expected annotation count`);
  }

  if (warnings.length > 0) {
    document.getElementById('warnings-section').innerHTML = `
      <div class="warnings-box">
        <div class="warnings-title">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          ${warnings.length} Warning${warnings.length > 1 ? 's' : ''}
        </div>
        ${warnings.map(w => `<div class="warning-item">${w}</div>`).join('')}
      </div>
    `;
  }

  // ── Class Distribution ──
  const maxClass = Math.max(...s.class_distribution.map(c => c.count));
  document.getElementById('class-bars').innerHTML = s.class_distribution.map(c => {
    const pct = maxClass > 0 ? (c.count / maxClass * 100) : 0;
    return `<div class="bar-row">
      <div class="bar-label" title="${c.name}">${c.name}</div>
      <div class="bar-track">
        <div class="bar-fill" style="width:${pct}%;background:var(--accent);"></div>
      </div>
      <div class="bar-count">${c.count}</div>
    </div>`;
  }).join('');

  // ── Size Distribution ──
  const sizeColors = { 'tiny (<32²)': 'var(--danger)', 'small (32-96²)': 'var(--orange)', 'medium (96-256²)': 'var(--purple)', 'large (>256²)': 'var(--success)' };
  const maxSize = Math.max(...s.size_distribution.map(c => c.count));
  document.getElementById('size-bars').innerHTML = s.size_distribution.map(c => {
    const pct = maxSize > 0 ? (c.count / maxSize * 100) : 0;
    const col = sizeColors[c.bucket] || 'var(--purple)';
    return `<div class="bar-row">
      <div class="bar-label" style="font-size:10px;" title="${c.bucket}">${c.bucket}</div>
      <div class="bar-track">
        <div class="bar-fill" style="width:${pct}%;background:${col};"></div>
      </div>
      <div class="bar-count">${c.count}</div>
    </div>`;
  }).join('');
  document.getElementById('size-avg').textContent = `Average: ${s.avg_bbox_w.toFixed(0)}×${s.avg_bbox_h.toFixed(0)}px — ${s.avg_bbox_area.toFixed(0)}px² area`;

  // ── Confidence Histogram ──
  const confDist = s.confidence_distribution || [];
  const maxConf = Math.max(...confDist.map(c => c.count), 1);
  document.getElementById('conf-histogram').innerHTML = confDist.map((c, i) => {
    const pct = (c.count / maxConf * 100);
    const hue = i * 12; // gradient from red to green
    const col = i < 4 ? 'var(--danger)' : i < 7 ? 'var(--warning)' : 'var(--success)';
    return `<div class="hist-bar-wrap">
      <div class="hist-count">${c.count || ''}</div>
      <div class="hist-bar" style="height:${Math.max(pct, 2)}%;background:${col};"></div>
      <div class="hist-label">${(i*10)}%</div>
    </div>`;
  }).join('');
  document.getElementById('conf-note').innerHTML = `Average confidence: <strong style="color:var(--accent);font-family:var(--font-mono);">${(s.confidence_avg*100).toFixed(1)}%</strong> · ${s.low_confidence_count} annotations below 40%`;

  // ── Spatial Heatmap ──
  const hm = s.spatial_heatmap;
  const hmMax = Math.max(...hm.flat(), 1);
  let hmCells = '';
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 10; c++) {
      const v = hm[r][c];
      const opacity = (v / hmMax * 0.85 + 0.08).toFixed(2);
      hmCells += `<rect x="${c*26}" y="${r*26}" width="24" height="24" rx="4" fill="var(--accent)" opacity="${opacity}"/>`;
      if (v > 0) hmCells += `<text x="${c*26+12}" y="${r*26+16}" text-anchor="middle" fill="#fff" font-size="9" font-family="var(--font-mono)" font-weight="600">${v}</text>`;
    }
  }
  document.getElementById('heatmap-wrap').innerHTML = `<svg width="260" height="260" viewBox="0 0 260 260">${hmCells}</svg>`;

  // ── Aspect Ratio Scatter ──
  const ratios = s.aspect_ratios_sample || [];
  if (ratios.length > 0) {
    const scatterEl = document.getElementById('aspect-scatter');
    const maxR = Math.min(Math.max(...ratios), 8);
    const dots = ratios.map((r, i) => {
      const x = (i / ratios.length) * 100;
      const y = 100 - Math.min((r / maxR) * 100, 100);
      const col = (r > 4 || r < 0.25) ? 'var(--danger)' : (r > 2 || r < 0.5) ? 'var(--warning)' : 'var(--accent)';
      return `<div class="scatter-dot" style="left:${x}%;top:${y}%;background:${col};"></div>`;
    }).join('');
    scatterEl.innerHTML = dots +
      `<div class="scatter-axis" style="bottom:4px;right:8px;">index →</div>` +
      `<div class="scatter-axis" style="top:4px;left:8px;">ratio ↑</div>` +
      `<div style="position:absolute;left:0;right:0;top:${100 - (1/maxR)*100}%;border-top:1px dashed rgba(79,140,255,0.3);"></div>`;
    document.getElementById('aspect-note').innerHTML = `${s.aspect_ratio_outliers} outliers (ratio &gt; 4:1 or &lt; 1:4) · <span style="color:var(--accent);">●</span> normal <span style="color:var(--warning);">●</span> wide <span style="color:var(--danger);">●</span> extreme`;
  }

  // ── Per-Image Stats ──
  document.getElementById('per-image-stats').innerHTML = `
    <div class="mini-stat"><span class="k">Average annotations / image</span><span class="v" style="color:var(--accent);">${s.avg_per_image}</span></div>
    <div class="mini-stat"><span class="k">Max annotations / image</span><span class="v" style="color:var(--warning);">${s.max_per_image}</span></div>
    <div class="mini-stat"><span class="k">Annotated images</span><span class="v" style="color:var(--success);">${s.annotated_images}</span></div>
    <div class="mini-stat"><span class="k">Unannotated images</span><span class="v" style="color:${s.unannotated_images > 0 ? 'var(--danger)' : 'var(--success)'};">${s.unannotated_images}</span></div>
    <div class="mini-stat"><span class="k">Class imbalance ratio</span><span class="v" style="color:${s.imbalance_warning ? 'var(--danger)' : 'var(--success)'};">${s.imbalance_ratio === Infinity ? '∞' : s.imbalance_ratio}:1</span></div>
    <div class="mini-stat"><span class="k">Overlapping pairs (IoU &gt; 0.8)</span><span class="v" style="color:${s.overlap_duplicates > 0 ? 'var(--danger)' : 'var(--success)'};">${s.overlap_duplicates}</span></div>
    <div class="mini-stat"><span class="k">Avg bbox size</span><span class="v">${s.avg_bbox_w.toFixed(0)}×${s.avg_bbox_h.toFixed(0)}px</span></div>
  `;

  // ── Per-Class Avg Area ──
  const classAreas = s.class_avg_areas || [];
  if (classAreas.length > 0) {
    const maxArea = Math.max(...classAreas.map(c => c.avg_area));
    const areaColors = ['var(--accent)', 'var(--purple)', 'var(--pink)', 'var(--success)', 'var(--warning)', 'var(--orange)'];
    document.getElementById('class-area-bars').innerHTML = classAreas.map((c, i) => {
      const pct = maxArea > 0 ? (c.avg_area / maxArea * 100) : 0;
      const col = areaColors[i % areaColors.length];
      return `<div class="bar-row">
        <div class="bar-label" title="${c.name}">${c.name}</div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${pct}%;background:${col};opacity:0.8;"></div>
        </div>
        <div class="bar-count" title="${c.avg_area.toFixed(0)}px²">${formatArea(c.avg_area)}</div>
      </div>`;
    }).join('');
  }

  renderNullTracker(s);
  renderDensity(s);
  renderBboxQuality(s);
  renderMissing(s);
  renderSplitPreview(s);
  renderCooccurrence(s);
  renderResizeImpact(s);
  renderTimeEstimate(s);
  renderReadiness(s);
  renderAugmentations(s);
}

function renderNullTracker(s) {
  const min = s.null_recommend_min || 0.05;
  const max = s.null_recommend_max || 0.15;
  const ratio = s.null_ratio || 0;
  const pct = (ratio * 100).toFixed(1);
  const status = ratio < min ? 'LOW' : ratio > max ? 'HIGH' : 'OK';
  const color = ratio < min ? 'var(--warning)' : ratio > max ? 'var(--danger)' : 'var(--success)';
  const bar = Math.min(100, ratio * 100);
  document.getElementById('null-content').innerHTML = `
    <div class="mini-stat"><span class="k">Null images</span><span class="v" style="color:${color};">${s.null_images}/${s.image_count} (${pct}%)</span></div>
    <div class="mini-stat"><span class="k">Recommended range</span><span class="v">${(min*100).toFixed(0)}-${(max*100).toFixed(0)}%</span></div>
    <div style="margin-top:10px;">
      <div class="bar-track" style="height:8px;">
        <div class="bar-fill" style="width:${bar}%;background:${color};"></div>
      </div>
      <div style="font-size:10px;color:var(--text-muted);margin-top:6px;">Status: <span style="color:${color};font-weight:700;">${status}</span></div>
    </div>
  `;
}

function renderDensity(s) {
  const density = s.annotations_per_image_dist || {};
  const order = ['0','1-2','3-5','6-10','11-20','21-50','51+'];
  const values = order.map(k => density[k] || 0);
  const maxVal = Math.max(...values, 1);
  document.getElementById('density-bars').innerHTML = order.map((k, i) => {
    const v = values[i];
    const pct = v / maxVal * 100;
    return `<div class="bar-row">
      <div class="bar-label">${k}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:var(--accent);"></div></div>
      <div class="bar-count">${v}</div>
    </div>`;
  }).join('');
}
