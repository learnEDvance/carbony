/**
 * Bounded undo/redo stack (command-pattern snapshot history, UI-independent).
 * Present is always defined; commit clears the redo branch.
 */
export class History {
  constructor(initialEntry, limit = 100) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError("History limit must be a positive integer.");
    }
    this.limit = limit;
    this._past = [];
    this._present = initialEntry;
    this._future = [];
  }

  get current() {
    return this._present;
  }

  get canUndo() {
    return this._past.length > 0;
  }

  get canRedo() {
    return this._future.length > 0;
  }

  get pastCount() {
    return this._past.length;
  }

  get futureCount() {
    return this._future.length;
  }

  commit(entry) {
    this._past.push(this._present);
    if (this._past.length > this.limit) this._past.shift();
    this._present = entry;
    this._future = [];
  }

  undo() {
    if (!this.canUndo) return null;
    this._future.unshift(this._present);
    this._present = this._past.pop();
    return this._present;
  }

  redo() {
    if (!this.canRedo) return null;
    this._past.push(this._present);
    this._present = this._future.shift();
    return this._present;
  }

  /**
   * Updates the current present entry without pushing a new undo step.
   * Used for non-structural state (like selection) inside the present snapshot.
   */
  replaceCurrent(entry) {
    this._present = entry;
  }

  reset(entry) {
    this._past = [];
    this._future = [];
    this._present = entry;
  }
}
