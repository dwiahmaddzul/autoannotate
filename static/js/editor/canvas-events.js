// All canvas mouse + window mouse + document keyboard + tool selection
// handlers. This is the most behaviour-dense module — the actual editor UX.

import { state, canvas } from './state.js';
import { toast } from './utils.js';
import {
  render,
  resetZoom,
  c2i,
  gc,
  hitHandles,
  hitBox,
} from './canvas-render.js';
import { pushUndo, undo, redo } from './undo.js';
import {
  updateAnnList,
  saveAnnotations,
  deleteAnnotation,
  deleteSelected,
  acceptLabelSuggestion,
  rejectLabelSuggestion,
  requestLabelSuggestion,
  quickAssignLabel,
} from './annotations.js';
import { navigateImage } from './images.js';
import {
  openExportModal,
  closeModal,
} from './modals.js';
import { getLabelName } from './utils.js';

export function setTool(t) {
  state.currentTool = t;
  state.selectedAnnSet.clear();
  document.getElementById('tool-select').classList.toggle('active', t === 'select');
  document.getElementById('tool-draw').classList.toggle('active', t === 'draw');
  document.getElementById('canvas-area').className = `tool-${t}`;
  document.getElementById('sb-tool').textContent = t === 'draw' ? 'Draw' : 'Select';
  if (t === 'draw' && !state.smartSelectEnabled) { state.selectedAnnIdx = -1; }
  updateAnnList();
  render();
}

// ── Mouse: primary mousedown (annotation interactions) ────────────────

canvas.addEventListener('mousedown', e => {
  if (state.currentImageIdx < 0) return;
  if (state.spaceHeld || e.button === 1) return; // pan mode
  const { x: cx, y: cy } = gc(e);

  // Check suggestion accept/reject buttons
  for (const sb of state.suggestBtnPositions) {
    const da = Math.sqrt((cx - sb.accCx) ** 2 + (cy - sb.accCy) ** 2);
    const dr = Math.sqrt((cx - sb.rejCx) ** 2 + (cy - sb.rejCy) ** 2);
    if (da <= sb.r + 2) { acceptLabelSuggestion(); return; }
    if (dr <= sb.r + 2) { rejectLabelSuggestion(); return; }
  }

  // Check X delete button hit (any mode)
  if (state.deleteBtnPos && state.selectedAnnIdx >= 0) {
    const dx = cx - state.deleteBtnPos.cx;
    const dy = cy - state.deleteBtnPos.cy;
    if (Math.sqrt(dx * dx + dy * dy) <= state.deleteBtnPos.r + 2) {
      deleteAnnotation(state.selectedAnnIdx);
      return;
    }
  }

  if (state.currentTool === 'draw') {
    if (state.smartSelectEnabled) {
      if (state.selectedAnnIdx >= 0) {
        const h = hitHandles(cx, cy, state.currentAnnotations[state.selectedAnnIdx]);
        if (h) { pushUndo(); state.isResizing = true; state.resizeHandle = h; return; }
      }
      const hi = hitBox(cx, cy);
      if (hi >= 0) {
        pushUndo();
        state.selectedAnnIdx = hi;
        state.isDragging = true;
        const [bx, by] = state.currentAnnotations[hi].bbox;
        state.dragOffset = { dx: cx - (state.offsetX + bx * state.scale), dy: cy - (state.offsetY + by * state.scale) };
        document.getElementById('label-select').value = state.currentAnnotations[hi].category_id;
        updateAnnList(); render();
        return;
      }
    }
    state.isDrawing = true;
    state.drawStart = { sx: cx, sy: cy, ex: cx, ey: cy };
    // Auto-accept pending suggestion when starting new draw
    if (state.pendingSuggest) { acceptLabelSuggestion(); }
    state.selectedAnnIdx = -1;
    updateAnnList();
  } else {
    if (state.selectedAnnIdx >= 0) {
      const h = hitHandles(cx, cy, state.currentAnnotations[state.selectedAnnIdx]);
      if (h) { pushUndo(); state.isResizing = true; state.resizeHandle = h; return; }
    }
    const hi = hitBox(cx, cy);
    if (hi >= 0) {
      state.selectedAnnSet.clear();
      state.selectedAnnIdx = hi;
      pushUndo();
      state.isDragging = true;
      const [bx, by] = state.currentAnnotations[hi].bbox;
      state.dragOffset = { dx: cx - (state.offsetX + bx * state.scale), dy: cy - (state.offsetY + by * state.scale) };
      document.getElementById('label-select').value = state.currentAnnotations[hi].category_id;
      updateAnnList(); render();
    } else {
      state.selectedAnnIdx = -1;
      state.selectedAnnSet.clear();
      state.isBoxSelecting = true;
      state.boxSelectStart = { sx: cx, sy: cy, ex: cx, ey: cy };
      updateAnnList(); render();
    }
  }
});

// ── Mouse: mousemove (drawing, dragging, resizing, hover) ─────────────

canvas.addEventListener('mousemove', e => {
  const { x: cx, y: cy } = gc(e);
  const ic = c2i(cx, cy);
  document.getElementById('sb-cursor').textContent = `${ic.x.toFixed(0)}, ${ic.y.toFixed(0)}`;

  // Suggestion button cursor
  for (const sb of state.suggestBtnPositions) {
    if (Math.sqrt((cx - sb.accCx) ** 2 + (cy - sb.accCy) ** 2) <= sb.r + 2 ||
        Math.sqrt((cx - sb.rejCx) ** 2 + (cy - sb.rejCy) ** 2) <= sb.r + 2) {
      canvas.style.cursor = 'pointer';
      return;
    }
  }

  // X delete button cursor
  if (!state.isDrawing && !state.isDragging && !state.isResizing && !state.isBoxSelecting && state.deleteBtnPos && state.selectedAnnIdx >= 0) {
    const ddx = cx - state.deleteBtnPos.cx;
    const ddy = cy - state.deleteBtnPos.cy;
    if (Math.sqrt(ddx * ddx + ddy * ddy) <= state.deleteBtnPos.r + 2) {
      canvas.style.cursor = 'pointer';
      return;
    }
  }

  // Hover tracking for dimming effect
  if (!state.isDrawing && !state.isDragging && !state.isResizing && !state.isBoxSelecting) {
    const prevHover = state.hoveredAnnIdx;
    state.hoveredAnnIdx = (state.currentTool === 'select' || state.smartSelectEnabled) ? hitBox(cx, cy) : -1;
    if (state.hoveredAnnIdx !== prevHover) render();
  }

  if (state.isBoxSelecting && state.boxSelectStart) {
    state.boxSelectStart.ex = cx;
    state.boxSelectStart.ey = cy;
    render();
  } else if (state.isDrawing && state.drawStart) {
    state.drawStart.ex = cx;
    state.drawStart.ey = cy;
    render();
  } else if (state.isDragging && state.selectedAnnIdx >= 0) {
    const a = state.currentAnnotations[state.selectedAnnIdx];
    a.bbox[0] = Math.max(0, (cx - state.dragOffset.dx - state.offsetX) / state.scale);
    a.bbox[1] = Math.max(0, (cy - state.dragOffset.dy - state.offsetY) / state.scale);
    render();
  } else if (state.isResizing && state.selectedAnnIdx >= 0) {
    const a = state.currentAnnotations[state.selectedAnnIdx];
    let [bx, by, bw, bh] = a.bbox;
    const p = c2i(cx, cy);
    const ix = Math.max(0, p.x);
    const iy = Math.max(0, p.y);
    if (state.resizeHandle.includes('w')) { const r = bx + bw; bw = r - ix; bx = ix; }
    if (state.resizeHandle.includes('e')) bw = ix - bx;
    if (state.resizeHandle.includes('n')) { const b = by + bh; bh = b - iy; by = iy; }
    if (state.resizeHandle.includes('s')) bh = iy - by;
    if (bw < 5) bw = 5;
    if (bh < 5) bh = 5;
    a.bbox = [bx, by, bw, bh];
    render();
  } else if (state.currentTool === 'select' || (state.currentTool === 'draw' && state.smartSelectEnabled)) {
    if (state.selectedAnnIdx >= 0) {
      const h = hitHandles(cx, cy, state.currentAnnotations[state.selectedAnnIdx]);
      if (h) {
        const c = { nw: 'nw-resize', ne: 'ne-resize', sw: 'sw-resize', se: 'se-resize', n: 'n-resize', s: 's-resize', w: 'w-resize', e: 'e-resize' };
        canvas.style.cursor = c[h] || 'default';
        return;
      }
    }
    const hb = hitBox(cx, cy);
    canvas.style.cursor = hb >= 0 ? 'move' : (state.currentTool === 'draw' ? 'crosshair' : 'default');
  }
});

// ── Mouse: mouseup (commit drawing or selection) ──────────────────────

canvas.addEventListener('mouseup', e => {
  // Rubber-band box selection finalize
  if (state.isBoxSelecting && state.boxSelectStart) {
    const { sx, sy, ex, ey } = state.boxSelectStart;
    const rx = Math.min(sx, ex);
    const ry = Math.min(sy, ey);
    const rw = Math.abs(ex - sx);
    const rh = Math.abs(ey - sy);

    if (rw > 5 && rh > 5) {
      // Find all bboxes whose center is inside the selection rect
      state.selectedAnnSet.clear();
      state.selectedAnnIdx = -1;
      state.currentAnnotations.forEach((a, i) => {
        if (state.hiddenClasses.has(a.category_id)) return; // skip hidden
        const [bx, by, bww, bhh] = a.bbox;
        const centerX = state.offsetX + (bx + bww / 2) * state.scale;
        const centerY = state.offsetY + (by + bhh / 2) * state.scale;
        if (centerX >= rx && centerX <= rx + rw && centerY >= ry && centerY <= ry + rh) {
          state.selectedAnnSet.add(i);
        }
      });
      if (state.selectedAnnSet.size === 1) {
        // Single selection → use normal single-select
        state.selectedAnnIdx = [...state.selectedAnnSet][0];
        state.selectedAnnSet.clear();
      }
    }

    state.isBoxSelecting = false;
    state.boxSelectStart = null;
    updateAnnList();
    render();
    return;
  }

  if (state.isDrawing && state.drawStart) {
    const { sx, sy, ex, ey } = state.drawStart;
    const p1 = c2i(Math.min(sx, ex), Math.min(sy, ey));
    const p2 = c2i(Math.max(sx, ex), Math.max(sy, ey));
    const bw = p2.x - p1.x;
    const bh = p2.y - p1.y;
    if (bw > 5 && bh > 5) {
      pushUndo();
      const c = parseInt(document.getElementById('label-select').value) || 0;
      if (state.autoSuggestEnabled) {
        // Add bbox with placeholder — will be replaced by suggestion
        state.currentAnnotations.push({ id: Date.now(), bbox: [p1.x, p1.y, bw, bh], category_id: c, category_name: '?', confidence: 0 });
        state.selectedAnnIdx = state.currentAnnotations.length - 1;
        updateAnnList();
        saveAnnotations();
        requestLabelSuggestion(state.selectedAnnIdx);
      } else {
        state.currentAnnotations.push({ id: Date.now(), bbox: [p1.x, p1.y, bw, bh], category_id: c, category_name: getLabelName(c), confidence: 1.0 });
        state.selectedAnnIdx = state.currentAnnotations.length - 1;
        updateAnnList();
        saveAnnotations();
      }
    }
    state.isDrawing = false;
    state.drawStart = null;
    render();
  }
  if (state.isDragging || state.isResizing) {
    state.isDragging = false;
    state.isResizing = false;
    saveAnnotations();
    render();
  }
});

canvas.addEventListener('mouseleave', () => {
  if (state.isDrawing) { state.isDrawing = false; state.drawStart = null; render(); }
  if (state.isBoxSelecting) { state.isBoxSelecting = false; state.boxSelectStart = null; render(); }
  if (state.hoveredAnnIdx >= 0) { state.hoveredAnnIdx = -1; render(); }
});

// ── Zoom & pan ────────────────────────────────────────────────────────

import { updateStatusbar } from './utils.js';

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (!state.canvasImg || !state.canvasImg.complete) return;

  const { x: mx, y: my } = gc(e);
  const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
  const newScale = Math.max(state.fitScale * 0.3, Math.min(state.fitScale * 15, state.scale * zoomFactor));

  // Zoom centered on cursor position
  const imgX = (mx - state.offsetX) / state.scale;
  const imgY = (my - state.offsetY) / state.scale;
  state.scale = newScale;
  state.offsetX = mx - imgX * state.scale;
  state.offsetY = my - imgY * state.scale;
  state.userZoom = state.scale;

  render();
  updateStatusbar();
}, { passive: false });

// Middle-click pan
canvas.addEventListener('mousedown', e => {
  if (e.button === 1 || (state.spaceHeld && e.button === 0)) {
    e.preventDefault();
    state.isPanning = true;
    state.panStart = { x: e.clientX, y: e.clientY, ox: state.offsetX, oy: state.offsetY };
    canvas.style.cursor = 'grabbing';
  }
}, true);

window.addEventListener('mousemove', e => {
  if (state.isPanning && state.panStart) {
    state.offsetX = state.panStart.ox + (e.clientX - state.panStart.x);
    state.offsetY = state.panStart.oy + (e.clientY - state.panStart.y);
    state.userZoom = state.scale;
    render();
  }
});

window.addEventListener('mouseup', e => {
  if (state.isPanning) {
    state.isPanning = false;
    state.panStart = null;
    canvas.style.cursor = '';
  }
});

// Space key for pan mode
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && !e.repeat && !['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) {
    e.preventDefault();
    state.spaceHeld = true;
    canvas.style.cursor = 'grab';
  }
});

document.addEventListener('keyup', e => {
  if (e.code === 'Space') {
    state.spaceHeld = false;
    if (!state.isPanning) canvas.style.cursor = '';
  }
});

// Double-click to reset zoom
canvas.addEventListener('dblclick', e => {
  if (state.spaceHeld || state.userZoom !== null) {
    e.preventDefault();
    resetZoom();
  }
});

// ── Keyboard shortcuts ────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  switch (e.key) {
    case 'z': case 'Z':
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); undo(); }
      break;
    case 'y': case 'Y':
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); redo(); }
      break;
    case 's': case 'S':
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); saveAnnotations(); toast('Saved', 'info'); }
      else setTool('select');
      break;
    case 'd':
      setTool('draw');
      break;
    case 'Delete': case 'Backspace':
      deleteSelected();
      break;
    case 'ArrowLeft': case 'a':
      navigateImage(-1);
      break;
    case 'ArrowRight':
      navigateImage(1);
      break;
    case 'e': case 'E':
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); openExportModal(); }
      break;
    case '0':
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); resetZoom(); }
      break;
    case '1': case '2': case '3': case '4': case '5': case '6': case '7': case '8': case '9':
      if (!e.ctrlKey && !e.metaKey) { quickAssignLabel(parseInt(e.key) - 1); }
      break;
    case 'Escape':
      state.selectedAnnIdx = -1;
      state.selectedAnnSet.clear();
      state.pendingSuggest = null;
      updateAnnList();
      render();
      closeModal('upload-modal');
      closeModal('export-modal');
      break;
  }
});
