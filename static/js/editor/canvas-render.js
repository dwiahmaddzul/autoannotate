// Canvas drawing + hit testing.
//
// `render()` repaints the entire canvas given current state. It's safe to
// call any time — many other modules call it after mutating state.
//
// `c2i` / `gc` / `hitHandles` / `hitBox` are pure geometry helpers used by
// canvas-events for mouse interaction.
//
// `resizeCanvas` / `resetZoom` recompute viewport scale and offset, then
// trigger a render.

import { state, canvas, ctx, CLASS_COLORS } from './state.js';
import { updateStatusbar } from './utils.js';

export function resizeCanvas() {
  const a = document.getElementById('canvas-area');
  canvas.width = a.clientWidth;
  canvas.height = a.clientHeight;
  if (state.canvasImg && state.canvasImg.complete && state.canvasImg.naturalWidth) {
    state.fitScale = Math.min(
      (canvas.width - 40) / state.canvasImg.naturalWidth,
      (canvas.height - 40) / state.canvasImg.naturalHeight,
      1,
    );
    if (state.userZoom === null) {
      // Fit to view
      state.scale = state.fitScale;
      state.offsetX = (canvas.width - state.canvasImg.naturalWidth * state.scale) / 2;
      state.offsetY = (canvas.height - state.canvasImg.naturalHeight * state.scale) / 2;
    }
    // If userZoom is set, scale/offsetX/offsetY are already managed by zoom/pan handlers
  }
  render();
  updateStatusbar();
}

export function resetZoom() {
  state.userZoom = null;
  resizeCanvas();
}

export function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  state.deleteBtnPos = null;
  state.suggestBtnPositions = [];
  if (!state.canvasImg || !state.canvasImg.complete || !state.canvasImg.naturalWidth) return;
  const dw = state.canvasImg.naturalWidth * state.scale;
  const dh = state.canvasImg.naturalHeight * state.scale;
  ctx.drawImage(state.canvasImg, state.offsetX, state.offsetY, dw, dh);

  const hasHover = state.hoveredAnnIdx >= 0 && (state.currentTool === 'select' || state.smartSelectEnabled);

  // Dim overlay when hovering (only in select-like mode)
  if (hasHover) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(state.offsetX, state.offsetY, dw, dh);
  }

  state.currentAnnotations.forEach((a, i) => {
    // Skip hidden classes
    if (state.hiddenClasses.has(a.category_id)) return;

    // Skip below confidence threshold
    const minConf = parseInt(document.getElementById('conf-slider')?.value || '0') / 100;
    if (a.confidence < minConf && a.confidence > 0) return;

    const [bx, by, bw, bh] = a.bbox;
    const x = state.offsetX + bx * state.scale;
    const y = state.offsetY + by * state.scale;
    const w = bw * state.scale;
    const h = bh * state.scale;
    const color = CLASS_COLORS[a.category_id % CLASS_COLORS.length];
    const sel = i === state.selectedAnnIdx;
    const multiSel = state.selectedAnnSet.has(i);
    const isHovered = i === state.hoveredAnnIdx;
    const highlighted = sel || multiSel;

    // When hovering: brighten hovered, dim others
    const dimmed = hasHover && !isHovered && !highlighted;
    const alpha = dimmed ? 0.3 : 1.0;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Restore image under hovered bbox to cancel dim overlay
    if (hasHover && (isHovered || highlighted)) {
      ctx.globalAlpha = 1;
      ctx.drawImage(state.canvasImg, bx, by, bw, bh, x, y, w, h);
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = (highlighted || isHovered) ? 2.5 : 1.5;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = color + (highlighted ? '25' : isHovered ? '18' : '10');
    ctx.fillRect(x, y, w, h);

    // Multi-select dashed border
    if (multiSel && !sel) {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
      ctx.setLineDash([]);
    }

    // Label text (skip if hideLabelsMode)
    if (!state.hideLabelsMode) {
      const label = `${a.category_name} ${(a.confidence * 100).toFixed(0)}%`;
      ctx.font = '600 11px "DM Sans",sans-serif';
      const tm = ctx.measureText(label);
      const lh = 17;
      const ly = y - lh < state.offsetY ? y : y - lh;
      ctx.fillStyle = color;
      ctx.fillRect(x, ly, tm.width + 8, lh);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x + 4, ly + 12);
    }

    if (sel) {
      const hs = 6;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y], [x + w / 2, y + h], [x, y + h / 2], [x + w, y + h / 2]].forEach(([hx, hy]) => {
        ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
        ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
      });

      // X delete button
      const btnR = 10;
      const btnCx = x + w / 2;
      const btnCy = y + h + btnR + 6;
      state.deleteBtnPos = { cx: btnCx, cy: btnCy, r: btnR };
      ctx.beginPath();
      ctx.arc(btnCx, btnCy, btnR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(248,113,113,0.9)';
      ctx.fill();
      ctx.closePath();
      const xs = 4;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(btnCx - xs, btnCy - xs);
      ctx.lineTo(btnCx + xs, btnCy + xs);
      ctx.moveTo(btnCx + xs, btnCy - xs);
      ctx.lineTo(btnCx - xs, btnCy + xs);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }

    ctx.restore();
  });

  // ── Pending label suggestion ✓/✕ ──
  state.suggestBtnPositions = [];
  if (state.pendingSuggest && state.pendingSuggest.annIdx >= 0 && state.pendingSuggest.annIdx < state.currentAnnotations.length) {
    const pi = state.pendingSuggest.annIdx;
    const a = state.currentAnnotations[pi];
    const [bx, by, bw, bh] = a.bbox;
    const x = state.offsetX + bx * state.scale;
    const y = state.offsetY + by * state.scale;
    const w = bw * state.scale;
    const h = bh * state.scale;
    const sugColor = CLASS_COLORS[state.pendingSuggest.category_id % CLASS_COLORS.length];

    // Pulsing dashed border on pending bbox
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = sugColor;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
    ctx.setLineDash([]);

    // Suggestion label pill below bbox
    const sugLabel = `${state.pendingSuggest.category_name} ${(state.pendingSuggest.confidence * 100).toFixed(0)}%`;
    ctx.font = '700 12px "DM Sans",sans-serif';
    const stm = ctx.measureText(sugLabel);
    const pillW = stm.width + 60;  // space for buttons
    const pillH = 26;
    const pillX = x + w / 2 - pillW / 2;
    const pillY = y + h + 8;

    // Pill background
    ctx.fillStyle = 'rgba(18,21,28,0.92)';
    const pr = 13;
    ctx.beginPath();
    ctx.moveTo(pillX + pr, pillY);
    ctx.lineTo(pillX + pillW - pr, pillY);
    ctx.quadraticCurveTo(pillX + pillW, pillY, pillX + pillW, pillY + pr);
    ctx.lineTo(pillX + pillW, pillY + pillH - pr);
    ctx.quadraticCurveTo(pillX + pillW, pillY + pillH, pillX + pillW - pr, pillY + pillH);
    ctx.lineTo(pillX + pr, pillY + pillH);
    ctx.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + pillH - pr);
    ctx.lineTo(pillX, pillY + pr);
    ctx.quadraticCurveTo(pillX, pillY, pillX + pr, pillY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = sugColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Label text
    ctx.fillStyle = sugColor;
    ctx.fillText(sugLabel, pillX + 8, pillY + 17);

    // Accept button (✓)
    const btnR = 9;
    const accCx = pillX + pillW - 32;
    const accCy = pillY + pillH / 2;
    ctx.beginPath();
    ctx.arc(accCx, accCy, btnR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(52,211,153,0.9)';
    ctx.fill();
    ctx.closePath();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(accCx - 3, accCy);
    ctx.lineTo(accCx - 1, accCy + 3);
    ctx.lineTo(accCx + 4, accCy - 3);
    ctx.stroke();

    // Reject button (✕)
    const rejCx = pillX + pillW - 12;
    const rejCy = accCy;
    ctx.beginPath();
    ctx.arc(rejCx, rejCy, btnR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(248,113,113,0.9)';
    ctx.fill();
    ctx.closePath();
    const xs3 = 3;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rejCx - xs3, rejCy - xs3);
    ctx.lineTo(rejCx + xs3, rejCy + xs3);
    ctx.moveTo(rejCx + xs3, rejCy - xs3);
    ctx.lineTo(rejCx - xs3, rejCy + xs3);
    ctx.stroke();
    ctx.lineCap = 'butt';

    state.suggestBtnPositions.push({ accCx, accCy, rejCx, rejCy, r: btnR });
    ctx.restore();
  }

  if (state.isDrawing && state.drawStart) {
    const { sx, sy, ex, ey } = state.drawStart;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy));
    ctx.setLineDash([]);
  }

  // Rubber-band selection rectangle
  if (state.isBoxSelecting && state.boxSelectStart) {
    const { sx, sy, ex, ey } = state.boxSelectStart;
    ctx.fillStyle = 'rgba(79,140,255,0.08)';
    ctx.fillRect(Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy));
    ctx.strokeStyle = 'rgba(79,140,255,0.5)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy));
    ctx.setLineDash([]);
  }
}

// ── Coordinate helpers ────────────────────────────────────────────────

export function c2i(cx, cy) {
  return { x: (cx - state.offsetX) / state.scale, y: (cy - state.offsetY) / state.scale };
}

export function gc(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

export function hitHandles(cx, cy, a) {
  const [bx, by, bw, bh] = a.bbox;
  const x = state.offsetX + bx * state.scale;
  const y = state.offsetY + by * state.scale;
  const w = bw * state.scale;
  const h = bh * state.scale;
  const r = 8;
  const H = { nw: [x, y], ne: [x + w, y], sw: [x, y + h], se: [x + w, y + h], n: [x + w / 2, y], s: [x + w / 2, y + h], w: [x, y + h / 2], e: [x + w, y + h / 2] };
  for (const [n, [hx, hy]] of Object.entries(H)) {
    if (Math.abs(cx - hx) < r && Math.abs(cy - hy) < r) return n;
  }
  return null;
}

export function hitBox(cx, cy) {
  for (let i = state.currentAnnotations.length - 1; i >= 0; i--) {
    const [bx, by, bw, bh] = state.currentAnnotations[i].bbox;
    const x = state.offsetX + bx * state.scale;
    const y = state.offsetY + by * state.scale;
    const w = bw * state.scale;
    const h = bh * state.scale;
    if (cx >= x && cx <= x + w && cy >= y && cy <= y + h) return i;
  }
  return -1;
}
