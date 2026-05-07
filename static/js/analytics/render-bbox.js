// Bbox-related render functions: quality score, resize impact, time estimate.

export function renderBboxQuality(s) {
  const bq = s.bbox_quality || { quality_score: 0, too_large_count: 0, too_small_count: 0 };
  const score = bq.quality_score || 0;
  const color = score >= 80 ? 'var(--success)' : score >= 60 ? 'var(--warning)' : 'var(--danger)';
  document.getElementById('bbox-quality').innerHTML = `
    <div class="mini-stat"><span class="k">Quality score</span><span class="v" style="color:${color};">${score}</span></div>
    <div class="mini-stat"><span class="k">Too small (&lt;0.1% img)</span><span class="v">${bq.too_small_count}</span></div>
    <div class="mini-stat"><span class="k">Too large (&gt;50% img)</span><span class="v">${bq.too_large_count}</span></div>
    <div class="mini-stat"><span class="k">Avg bbox ratio</span><span class="v">${(bq.avg_ratio || 0).toFixed(4)}</span></div>
  `;
}

export function renderResizeImpact(s) {
  const ri = s.resize_impact || { target: 640, below_5px: 0, below_8px: 0, below_5px_ratio: 0 };
  const st = s.image_size_stats || { min_w: 0, max_w: 0, min_h: 0, max_h: 0, avg_w: 0, avg_h: 0 };
  const dist = s.image_size_distribution || [];
  const maxVal = Math.max(...dist.map(d => d.count), 1);
  const distHtml = dist.map(d => {
    const pct = d.count / maxVal * 100;
    return `<div class="bar-row">
      <div class="bar-label">${d.bucket}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:var(--purple);"></div></div>
      <div class="bar-count">${d.count}</div>
    </div>`;
  }).join('');

  document.getElementById('resize-summary').innerHTML = `
    <div class="mini-stat"><span class="k">Avg image size</span><span class="v">${st.avg_w}×${st.avg_h}px</span></div>
    <div class="mini-stat"><span class="k">Min/Max size</span><span class="v">${st.min_w}×${st.min_h} → ${st.max_w}×${st.max_h}</span></div>
    <div class="mini-stat"><span class="k">Boxes &lt;5px @ ${ri.target}px</span><span class="v">${ri.below_5px} (${(ri.below_5px_ratio*100).toFixed(1)}%)</span></div>
    <div class="mini-stat"><span class="k">Boxes &lt;8px @ ${ri.target}px</span><span class="v">${ri.below_8px} (${(ri.below_8px_ratio*100).toFixed(1)}%)</span></div>
    <div style="margin-top:10px;">${distHtml}</div>
  `;
}

export function renderTimeEstimate(s) {
  const t = s.annotation_time_estimate || { verify_hours: 0, correct_hours: 0 };
  document.getElementById('time-estimate').innerHTML = `
    <div class="mini-stat"><span class="k">Verify only</span><span class="v">${t.verify_hours} hrs</span></div>
    <div class="mini-stat"><span class="k">Full correction</span><span class="v">${t.correct_hours} hrs</span></div>
    <div style="font-size:10px;color:var(--text-muted);margin-top:8px;">Assumes ~6s per bbox to verify, ~15s to correct.</div>
  `;
}
