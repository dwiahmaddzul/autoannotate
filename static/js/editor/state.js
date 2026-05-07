// Centralized state for the editor page.
//
// Why one big object: editor.html had 30+ top-level `let` variables that were
// read and written across many functions. ES Modules don't expose mutable
// bindings the way a single global scope does — so we collect them all on a
// single `state` object that other modules import and mutate.
//
// Constants and arrays/Sets that don't get reassigned (only mutated) live as
// regular named exports.
//
// DOM refs: `<script type="module">` defers automatically, so document.body
// is parsed by the time this module executes. We can grab refs at module
// init and re-export them as live bindings.

export const CLASS_COLORS = ['#4f8cff', '#34d399', '#fbbf24', '#f87171', '#a78bfa', '#f472b6', '#38bdf8', '#fb923c', '#84cc16', '#94a3b8'];
export const MAX_UNDO = 40;
export const projectId = window.location.pathname.split('/').pop();

// Undo/redo stacks — mutated via push/pop/shift, never reassigned
export const undoStack = [];
export const redoStack = [];

// All other mutable state — accessed as state.foo, mutated as state.foo = bar
export const state = {
  // labels
  classNames: [],          // backward compat (model base classes)
  allLabels: [],           // [{category_id, name, source:'model'|'custom'}]

  // images
  images: [],
  currentImageIdx: -1,
  currentAnnotations: [],

  // selection
  selectedAnnIdx: -1,
  selectedAnnSet: new Set(),  // multi-select indices
  isBoxSelecting: false,      // rubber-band in select mode
  boxSelectStart: null,       // {sx,sy,ex,ey}

  // tool / drag
  currentTool: 'draw',
  isDrawing: false,
  isDragging: false,
  isResizing: false,
  resizeHandle: '',
  drawStart: null,
  dragOffset: null,

  // canvas viewport
  canvasImg: null,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  fitScale: 1,                // scale that fits image in viewport
  userZoom: null,             // null = fit-to-view, number = manual zoom

  // pan
  isPanning: false,
  panStart: null,             // {x, y, ox, oy}
  spaceHeld: false,

  // ui flags
  smartSelectEnabled: false,
  deleteBtnPos: null,
  hoveredAnnIdx: -1,
  hiddenClasses: new Set(),   // hidden category_ids
  imgFilterMode: 'all',
  hideLabelsMode: false,      // hide label text overlay

  // auto-suggest
  autoSuggestEnabled: false,
  pendingSuggest: null,        // {annIdx, category_id, category_name, confidence}
  suggestBtnPositions: [],     // [{accCx, accCy, rejCx, rejCy, r}]

  // sidebar context
  sidebarCtxImgIdx: -1,
};

// Canvas refs. `<script type="module">` is deferred, so document is parsed
// by the time these run.
export const canvas = document.getElementById('main-canvas');
export const ctx = canvas.getContext('2d');
