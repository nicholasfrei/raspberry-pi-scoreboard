import test from "node:test";
import assert from "node:assert/strict";
import { renderTeamPicker } from "../public/team-picker.js";

function picker() {
  const captures = new Map();
  class Element extends EventTarget {
    children = [];
    dataset = {};
    style = { setProperty() {} };
    classes = new Set();
    classList = { add: (name) => this.classes.add(name), remove: (name) => this.classes.delete(name) };
    setAttribute() {}
    replaceChildren() { this.children = []; }
    append(child) { this.children.push(child); child.parentElement = this; }
    get nextSibling() { return this.parentElement.children[this.parentElement.children.indexOf(this) + 1] ?? null; }
    getBoundingClientRect() { return { top: this.parentElement.children.indexOf(this) * 70, height: 64 }; }
    contains(child) { return child === this || this.children.some((item) => item.contains(child)); }
    insertBefore(child, next) {
      // A DOM move disconnects the row and loses capture on its descendants.
      for (const [id, target] of captures) if (child.contains(target)) captures.delete(id);
      this.children.splice(this.children.indexOf(child), 1);
      this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
    }
    setPointerCapture(id) { captures.set(id, this); }
    hasPointerCapture(id) { return captures.get(id) === this; }
    releasePointerCapture(id) { if (this.hasPointerCapture(id)) captures.delete(id); }
  }
  const teams = ["Aggies", "Longhorns", "Cowboys", "Roadrunners", "Spurs"].map((mascot, i) => ({ key: `nfl:${i}`, name: mascot, mascot }));
  const container = new Element();
  const outside = new Element();
  const saved = [];
  let editing = true;
  renderTeamPicker(container, { teams }, teams[0].key, {
    document: { createElement: () => new Element() }, editing, isEditing: () => editing,
    onRemove() {}, onEdit() {}, onReorder: (keys) => saved.push(keys),
  });
  const pointer = (type, target, y, overrides = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, button: 0, isPrimary: true, clientY: y, ...overrides,
    });
    (captures.get(event.pointerId) ?? target).dispatchEvent(event);
  };
  return { container, outside, saved, pointer, captures, setEditing: (value) => { editing = value; },
    order: () => container.children.map((item) => item.favoriteKey) };
}

test("drag stays captured across multiple row moves and saves when released outside the menu", () => {
  const { container, outside, saved, pointer, captures, order } = picker();
  const item = container.children[0];
  pointer("pointerdown", item.children[0], 32);
  for (const y of [120, 190, 260, 330]) pointer("pointermove", outside, y);
  assert.deepEqual(order(), ["nfl:1", "nfl:2", "nfl:3", "nfl:4", "nfl:0"]);
  assert.equal(saved.length, 0, "save only when the drag ends");
  pointer("pointerup", outside, 400);
  assert.deepEqual(saved, [order()]);
  assert.equal(captures.size, 0);
  assert.equal(item.classes.size, 0);
  pointer("pointermove", outside, 0);
  assert.deepEqual(saved, [order()], "finished drags leave no active listeners");

  pointer("pointerdown", item.children[0], 312);
  for (const y of [240, 170, 100, 10]) pointer("pointermove", outside, y);
  pointer("pointerup", outside, 10);
  assert.deepEqual(order(), ["nfl:0", "nfl:1", "nfl:2", "nfl:3", "nfl:4"]);
  assert.deepEqual(saved[1], order(), "the same handle can be dragged again");
});

test("taps, jitter, unrelated pointers and returning to the original order do not save", () => {
  const { container, outside, saved, pointer, captures, order } = picker();
  const handle = container.children[0].children[0];
  pointer("pointerdown", handle, 32);
  pointer("pointermove", outside, 330, { pointerId: 2 });
  pointer("pointerup", outside, 330, { pointerId: 2 });
  pointer("pointermove", outside, 36);
  pointer("pointerup", outside, 36);
  assert.equal(saved.length, 0);
  assert.equal(captures.size, 0, "even a tap releases capture");
  pointer("pointerdown", handle, 32);
  pointer("pointermove", outside, 330);
  pointer("pointermove", outside, 10);
  pointer("pointerup", outside, 10);
  assert.deepEqual(order(), ["nfl:0", "nfl:1", "nfl:2", "nfl:3", "nfl:4"]);
  assert.equal(saved.length, 0);
});

test("cancellation and lost capture clean up and save the visible order exactly once", () => {
  for (const end of ["pointercancel", "lostpointercapture"]) {
    const { container, outside, saved, pointer, captures, order } = picker();
    const item = container.children[0];
    pointer("pointerdown", item.children[0], 32, { pointerType: "touch" });
    pointer("pointermove", outside, 330, { pointerType: "touch" });
    pointer(end, outside, 330);
    pointer("pointerup", outside, 330);
    assert.deepEqual(saved, [order()]);
    assert.equal(captures.size, 0);
    assert.equal(item.classes.size, 0);
  }
});

test("reordering only starts while editing with a primary left-button pointer", () => {
  const { container, pointer, captures, setEditing } = picker();
  const handle = container.children[0].children[0];
  for (const overrides of [{ button: 2 }, { isPrimary: false }]) {
    pointer("pointerdown", handle, 32, overrides);
    assert.equal(captures.size, 0);
  }
  setEditing(false);
  pointer("pointerdown", handle, 32);
  assert.equal(captures.size, 0);
});
