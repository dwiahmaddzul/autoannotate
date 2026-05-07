// Undo/redo for the current image's annotation list.
// State (currentAnnotations) is serialized as JSON snapshots into the stacks.
// Note: callers must invoke pushUndo() *before* mutating currentAnnotations.

import { state, undoStack, redoStack, MAX_UNDO } from './state.js';
import { toast } from './utils.js';

// Forward-declared callbacks. main.js wires them after the canvas-render and
// annotations modules have finished loading, breaking what would otherwise be
// a circular import (undo → annotations → undo via render side-effects).
let renderCb = () => {};
let updateAnnListCb = () => {};
let saveAnnotationsCb = () => Promise.resolve();

export function wireUndoCallbacks(opts) {
  if (opts.render) renderCb = opts.render;
  if (opts.updateAnnList) updateAnnListCb = opts.updateAnnList;
  if (opts.saveAnnotations) saveAnnotationsCb = opts.saveAnnotations;
}

export function pushUndo() {
  undoStack.push(JSON.stringify(state.currentAnnotations));
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack.length = 0; // clear redo on new action
}

export function undo() {
  if (!undoStack.length) { toast('Nothing to undo', 'info'); return; }
  redoStack.push(JSON.stringify(state.currentAnnotations));
  state.currentAnnotations = JSON.parse(undoStack.pop());
  state.selectedAnnIdx = -1;
  state.selectedAnnSet.clear();
  updateAnnListCb();
  renderCb();
  saveAnnotationsCb();
}

export function redo() {
  if (!redoStack.length) { toast('Nothing to redo', 'info'); return; }
  undoStack.push(JSON.stringify(state.currentAnnotations));
  state.currentAnnotations = JSON.parse(redoStack.pop());
  state.selectedAnnIdx = -1;
  state.selectedAnnSet.clear();
  updateAnnListCb();
  renderCb();
  saveAnnotationsCb();
}
