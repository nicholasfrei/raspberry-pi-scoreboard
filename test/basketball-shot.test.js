import test from "node:test";
import assert from "node:assert/strict";
import { BASKETBALL_GOALS, basketballShotGeometry, createBasketballGoal, createBasketballShot } from "../public/basketball-shot.js";
import { basketballShotPosition } from "../public/basketball-shot-chart.js";

class SvgElement {
  constructor(name, ownerDocument) {
    this.name = name;
    this.ownerDocument = ownerDocument;
    this.attributes = {};
    this.children = [];
    this.parent = null;
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  remove() {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
}

function fixture() {
  const document = { createElementNS(namespace, name) {
    assert.equal(namespace, "http://www.w3.org/2000/svg");
    return new SvgElement(name, document);
  } };
  const svg = new SvgElement("svg", document);
  const frames = new Map();
  let id = 0;
  let reduced = false;
  const shot = createBasketballShot({
    svg,
    requestFrame(callback) { frames.set(++id, callback); return id; },
    cancelFrame(frame) { frames.delete(frame); },
    prefersReducedMotion: () => reduced,
  });
  function frame(time) {
    assert.equal(frames.size, 1);
    const [key, callback] = frames.entries().next().value;
    frames.delete(key);
    callback(time);
  }
  return { svg, frames, shot, frame, reduce: () => { reduced = true; } };
}

const geometry = {
  start: { x: 20, y: 60 }, control: { x: 60, y: -40 },
  rim: { x: 100, y: 50 }, dropY: 90, rimWidth: 30, ballRadius: 6,
};

function ballPosition(ball) {
  const match = /^translate\(([^ ]+) ([^)]+)\)/.exec(ball.attributes.transform);
  assert.ok(match, `Missing ball position: ${ball.attributes.transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

function shotGroup(svg) {
  return svg.children[0].children.find((child) => "data-shot-flight" in child.attributes).children[0];
}

test("draws a visible ball and layered rim, arcs to the supplied rim and drops through", () => {
  const { svg, shot, frame, frames } = fixture();
  let completed = 0;
  assert.equal(shot.start({ geometry, durationMs: 1000, onComplete: () => completed++ }), true);
  assert.ok("data-basketball-shot-active" in svg.attributes);
  assert.equal(svg.children.length, 1);
  const goal = svg.children[0];
  const group = shotGroup(svg);
  assert.equal(group.attributes["aria-hidden"], "true");
  assert.equal(group.attributes["pointer-events"], "none");
  assert.deepEqual(group.children.map((child) => child.name), ["ellipse", "g"]);
  assert.deepEqual(goal.children.map((child) => child.attributes["data-shot-net"]
    ?? child.attributes["data-shot-rim"] ?? ("data-shot-flight" in child.attributes ? "flight" : null)).slice(3),
  ["rear", "back", "flight", "front", "front"]);
  const ball = group.children.find((child) => "data-shot-ball" in child.attributes);
  assert.equal(ball.children[0].name, "circle");
  const outline = ball.children[0].attributes;
  assert.equal(outline.fill, "#d97627");
  assert.equal(outline.stroke, "#32180f");
  close(Number(outline["stroke-width"]), geometry.ballRadius * 0.28);
  close(Number(outline.r) + Number(outline["stroke-width"]) / 2, geometry.ballRadius);
  assert.equal(ball.attributes.transform, "translate(20 60) rotate(0)");
  frame(100);
  frame(460); // Halfway along the quadratic flight.
  assert.match(ball.attributes.transform, /^translate\(60 7\.5\)/);
  frame(820); // The rim is the common flight/drop point.
  assert.match(ball.attributes.transform, /^translate\(100 50\)/);
  frame(960); // Halfway through the falling phase.
  const falling = ballPosition(ball);
  assert.ok(falling.y > geometry.rim.y && falling.y < geometry.dropY);
  assert.ok(Math.abs(falling.x - geometry.rim.x) < geometry.rimWidth / 2 - geometry.ballRadius);
  frame(1100);
  assert.equal(svg.children.length, 0);
  assert.ok(!("data-basketball-shot-active" in svg.attributes));
  assert.equal(frames.size, 0);
  assert.equal(completed, 1);
});

function points(element) {
  return element.attributes.points.split(" ").map((point) => point.split(",").map(Number));
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

test("floor shadow follows a straight court path, holds at the hoop, and is removed on completion", () => {
  const input = { start: { x: 330, y: 240 }, control: { x: 245, y: 100 }, rim: { x: 152.64, y: 220 },
    dropY: 236, rimWidth: 12.48, ballRadius: 12.48 * 29.5 / (36 * Math.PI) };
  const { svg, shot, frame, frames } = fixture();
  let completed = 0;
  shot.start({ geometry: input, durationMs: 1000, onComplete: () => completed++ });
  const group = shotGroup(svg);
  const shadow = group.children[0];
  assert.equal(shadow.name, "ellipse");
  assert.ok("data-shot-shadow" in shadow.attributes);
  assert.ok(Number(shadow.attributes.opacity) > 0 && Number(shadow.attributes.opacity) < 0.4);
  const rx = Number(shadow.attributes.rx);
  const ry = Number(shadow.attributes.ry);
  assert.ok(rx > ry && ry > 0);
  const check = (x, y) => {
    close(Number(shadow.attributes.cx), x);
    close(Number(shadow.attributes.cy), y);
    assert.ok(x - rx >= 0 && x + rx <= 1000 && y - ry >= 0 && y + ry <= 440);
  };
  check(input.start.x, input.start.y);
  frame(0);
  frame(180);
  check(input.start.x * 0.75 + input.rim.x * 0.25, input.start.y * 0.75 + input.rim.y * 0.25);
  frame(360);
  check((input.start.x + input.rim.x) / 2, (input.start.y + input.rim.y) / 2);
  const ball = group.children.find((child) => "data-shot-ball" in child.attributes);
  assert.notEqual(ballPosition(ball).y, Number(shadow.attributes.cy), "ball arc separates from its floor projection");
  frame(720);
  check(input.rim.x, input.rim.y);
  frame(860);
  check(input.rim.x, input.rim.y);
  assert.ok(ballPosition(ball).y > input.rim.y);
  frame(1000);
  assert.equal(group.parent, null);
  assert.equal(svg.children.length, 0);
  assert.equal(frames.size, 0);
  assert.equal(completed, 1);
});

test("backboard and target use rim-based physical proportions with side-view projection", () => {
  for (const rimWidth of [12.48, 30, 60]) {
    const input = { ...geometry, rimWidth, ballRadius: rimWidth * 0.2 };
    const { svg, shot } = fixture();
    shot.start({ geometry: input });
    const children = svg.children[0].children;
    const board = children.find((child) => "data-shot-backboard" in child.attributes);
    const target = children.find((child) => "data-shot-target" in child.attributes);
    const connector = children.find((child) => "data-shot-connector" in child.attributes);
    const rearNet = children.find((child) => child.attributes["data-shot-net"] === "rear");
    const backRim = children.find((child) => child.attributes["data-shot-rim"] === "back");
    assert.ok(children.indexOf(board) < children.indexOf(target));
    assert.ok(children.indexOf(target) < children.indexOf(connector));
    assert.ok(children.indexOf(connector) < children.indexOf(rearNet));
    assert.ok(children.indexOf(connector) < children.indexOf(backRim));
    assert.equal(board.attributes.fill, "none");
    assert.equal(target.attributes.fill, "none");
    const [tl, tr, br, bl] = points(board);
    const [ttl, ttr, tbr, tbl] = points(target);
    // Both planes share a projection: 72/24 across and 42/18 vertically.
    close((tr[0] - tl[0]) / (ttr[0] - ttl[0]), 72 / 24);
    close((bl[1] - tl[1]) / (tbl[1] - ttl[1]), 42 / 18);
    close((tr[0] - tl[0]) / rimWidth, 72 / 18 * 0.14);
    close((bl[1] - tl[1]) / rimWidth, 42 / 18);
    close((tbl[1] - ttl[1]) / rimWidth, 18 / 18);
    close((tl[1] + tr[1]) / 2, input.rim.y - 2 * rimWidth);
    close((bl[1] + br[1]) / 2, input.rim.y + rimWidth / 3);
    close((tbl[1] + tbr[1]) / 2, input.rim.y);
    assert.ok(tr[1] > tl[1], "board has a slight perspective shear");
    const match = /^M ([^ ]+) ([^ ]+) L ([^ ]+) ([^ ]+)$/.exec(connector.attributes.d);
    assert.ok(match);
    const [x1, y1, x2, y2] = match.slice(1).map(Number);
    close(x1, (tl[0] + tr[0]) / 2);
    close(y1, input.rim.y);
    close(x2, input.rim.x - rimWidth / 2);
    close(y2, input.rim.y);
    close(x2 - x1, rimWidth / 3);
  }
});

test("projected backboard and connector fit the actual court viewport", () => {
  const input = { ...geometry, rim: { x: 152.64, y: 220 }, dropY: 236, rimWidth: 12.48, ballRadius: 3.25 };
  const { svg, shot } = fixture();
  shot.start({ geometry: input });
  const children = svg.children[0].children;
  for (const attribute of ["data-shot-backboard", "data-shot-target"]) {
    const shape = children.find((child) => attribute in child.attributes);
    const margin = Number(shape.attributes["stroke-width"]) / 2;
    for (const [x, y] of points(shape)) {
      assert.ok(x - margin >= 0 && x + margin <= 1000);
      assert.ok(y - margin >= 0 && y + margin <= 440);
    }
  }
  const connector = children.find((child) => "data-shot-connector" in child.attributes);
  const coords = connector.attributes.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const margin = Number(connector.attributes["stroke-width"]) / 2;
  for (let i = 0; i < coords.length; i += 2) {
    assert.ok(coords[i] - margin >= 0 && coords[i] + margin <= 1000);
    assert.ok(coords[i + 1] - margin >= 0 && coords[i + 1] + margin <= 440);
  }
});

test("front net strands remain below the rim and overlap the ball inside the net", () => {
  const { svg, shot, frame } = fixture();
  shot.start({ geometry, durationMs: 1000 });
  const group = shotGroup(svg);
  const ball = group.children.find((child) => "data-shot-ball" in child.attributes);
  const frontNet = svg.children[0].children.find((child) => child.attributes["data-shot-net"] === "front");
  const stroke = Number(frontNet.attributes["stroke-width"]);
  const segments = [...frontNet.attributes.d.matchAll(/M ([^ ]+) ([^ ]+) L ([^ ]+) ([^ ]+)/g)]
    .map((match) => match.slice(1).map(Number));
  assert.equal(segments.length, 2);
  for (const [, y1, , y2] of segments) {
    assert.ok(Math.min(y1, y2) - stroke / 2 >= geometry.rim.y);
    assert.ok(Math.max(y1, y2) <= geometry.rim.y + geometry.rimWidth * 0.9);
  }

  frame(0);
  frame(790);
  const center = ballPosition(ball);
  assert.ok(center.y - geometry.ballRadius > geometry.rim.y);
  assert.ok(center.y + geometry.ballRadius < geometry.rim.y + geometry.rimWidth * 0.9);
  assert.ok(segments.some(([x1, y1, x2, y2]) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((center.x - x1) * dx + (center.y - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(center.x - (x1 + t * dx), center.y - (y1 + t * dy)) < geometry.ballRadius;
  }), "a front strand must cross the ball while it is inside the net");
});

test("preserves velocity at rim entry and stays within the opening and tapered net", () => {
  const inputs = [60, 140, -200].map((controlX) => ({ ...geometry,
    ballRadius: geometry.rimWidth * 29.5 / (36 * Math.PI), control: { ...geometry.control, x: controlX } }));
  inputs.push({ start: { x: 330, y: 240 }, control: { x: 245, y: 100 }, rim: { x: 152.64, y: 220 },
    dropY: 236, rimWidth: 12.48, ballRadius: 12.48 * 29.5 / (36 * Math.PI) });
  for (const input of inputs) {
    const { svg, shot, frame } = fixture();
    shot.start({ geometry: input, durationMs: 1000 });
    const ball = shotGroup(svg).children.find((child) => "data-shot-ball" in child.attributes);
    frame(0);
    const dt = 0.001;
    frame(720 - dt);
    const before = ballPosition(ball);
    frame(720);
    const at = ballPosition(ball);
    frame(720 + dt);
    const after = ballPosition(ball);
    assert.deepEqual(at, input.rim);
    for (const axis of ["x", "y"]) {
      const incoming = (at[axis] - before[axis]) / dt;
      const outgoing = (after[axis] - at[axis]) / dt;
      assert.ok(Math.abs(incoming - outgoing) < 0.001,
        `${axis} velocity changes at entry: ${incoming} vs ${outgoing}`);
      if (axis === "y") assert.ok(incoming > 0 && outgoing > 0);
    }

    // The center passes through the rim and remains inside the narrowing net
    // until it exits below it. Include the rendered outline and net stroke.
    const half = input.rimWidth / 2;
    const netDepth = input.rimWidth * 0.9;
    const stroke = Math.max(input.rimWidth * 0.035, 0.1);
    const circle = ball.children[0].attributes;
    const visibleRadius = Number(circle.r) + Number(circle["stroke-width"]) / 2;
    close(visibleRadius, input.ballRadius);
    const rearNet = svg.children[0].children.find((child) => child.attributes["data-shot-net"] === "rear");
    const [leftTop, topY, leftBottom, bottomY, rightBottom] = rearNet.attributes.d
      .match(/^M ([^ ]+) ([^ ]+) L ([^ ]+) ([^ ]+) L ([^ ]+)/).slice(1).map(Number);
    close(leftTop, input.rim.x - half);
    close(topY, input.rim.y);
    close(bottomY, input.rim.y + netDepth);
    close(rightBottom - input.rim.x, input.rim.x - leftBottom);
    const bottomHalf = rightBottom - input.rim.x;
    assert.ok(bottomHalf < half, "net remains tapered");
    assert.ok(bottomHalf > visibleRadius + stroke, "outlined ball fits the net opening");
    let previousY = after.y;
    for (let time = 721; time < 1000; time += 1) {
      frame(time);
      const { x, y } = ballPosition(ball);
      assert.ok(y > previousY && y < input.dropY, `non-descending ball at ${time}`);
      previousY = y;
      const fraction = Math.min(1, (y - input.rim.y) / netDepth);
      const netHalfWidth = half + (bottomHalf - half) * fraction;
      assert.ok(Math.abs(x - input.rim.x) + visibleRadius + stroke <= netHalfWidth,
        `ball outside net at ${time}: (${x}, ${y})`);
    }
  }
});

test("stop and restart cancel only the module's overlay and pending frame", () => {
  const { svg, shot, frames } = fixture();
  const other = new SvgElement("path", svg.ownerDocument);
  svg.appendChild(other);
  let completed = 0;
  shot.start({ geometry, onComplete: () => completed++ });
  const first = svg.children[1];
  assert.ok("data-shot-shadow" in first.children[5].children[0].children[0].attributes);
  shot.start({ geometry });
  assert.equal(first.parent, null);
  assert.equal(svg.children.length, 2);
  assert.equal(frames.size, 1);
  assert.ok("data-basketball-shot-active" in svg.attributes);
  const second = svg.children[1];
  assert.ok("data-shot-shadow" in second.children[5].children[0].children[0].attributes);
  shot.stop();
  shot.stop();
  assert.equal(second.parent, null);
  assert.deepEqual(svg.children, [other]);
  assert.equal(frames.size, 0);
  assert.ok(!("data-basketball-shot-active" in svg.attributes));
  assert.equal(completed, 0);
});

test("reduced motion skips or terminates playback and still signals completion", () => {
  const initial = fixture();
  initial.reduce();
  let completed = 0;
  assert.equal(initial.shot.start({ geometry, onComplete: () => completed++ }), false);
  assert.equal(initial.svg.children.length, 0);
  assert.equal(initial.frames.size, 0);
  assert.ok(!("data-basketball-shot-active" in initial.svg.attributes));
  assert.equal(completed, 1);

  const running = fixture();
  running.shot.start({ geometry, onComplete: () => completed++ });
  running.frame(0);
  running.reduce();
  running.frame(10);
  assert.equal(running.svg.children.length, 0);
  assert.equal(running.frames.size, 0);
  assert.ok(!("data-basketball-shot-active" in running.svg.attributes));
  assert.equal(completed, 2);
});

test("a cancelled frame cannot hide the restored rim or complete a stopped shot", () => {
  const { svg, shot, frames } = fixture();
  let completed = 0;
  shot.start({ geometry, onComplete: () => completed++ });
  const cancelled = [...frames.values()][0];
  shot.stop();
  cancelled(1000);
  assert.ok(!("data-basketball-shot-active" in svg.attributes));
  assert.equal(svg.children.length, 0);
  assert.equal(frames.size, 0);
  assert.equal(completed, 0);
});

test("frame scheduling failure restores the static rim", () => {
  for (const failingCall of [1, 2]) {
    const document = { createElementNS: (_, name) => new SvgElement(name, document) };
    const svg = new SvgElement("svg", document);
    let calls = 0;
    let tick;
    const shot = createBasketballShot({ svg, requestFrame(callback) {
      if (++calls === failingCall) throw new Error("frame failed");
      tick = callback;
      return calls;
    }, cancelFrame() {}, prefersReducedMotion: () => false });
    if (failingCall === 1) assert.throws(() => shot.start({ geometry }), /frame failed/);
    else {
      shot.start({ geometry });
      assert.throws(() => tick(0), /frame failed/);
    }
    assert.ok(!("data-basketball-shot-active" in svg.attributes));
    assert.equal(svg.children.length, 0);
  }
});

test("requires explicit finite geometry and preserves a running shot on invalid input", () => {
  const { svg, shot, frames, frame } = fixture();
  shot.start({ geometry });
  const original = svg.children[0];
  const originalFrame = [...frames.keys()][0];
  for (const invalid of [undefined, { ...geometry, control: undefined },
    { ...geometry, dropY: geometry.rim.y }, { ...geometry, ballRadius: 0 },
    { ...geometry, rimWidth: Infinity }, { ...geometry, ballRadius: geometry.rimWidth / 2 },
    { ...geometry, ballRadius: (geometry.rimWidth * 0.35 - geometry.rimWidth * 0.035) / 1.05 },
    { ...geometry, rim: { x: Number.MAX_VALUE, y: 50 }, control: { x: -Number.MAX_VALUE, y: -40 } }]) {
    assert.throws(() => shot.start({ geometry: invalid }), TypeError);
    assert.equal(svg.children[0], original);
    assert.deepEqual([...frames.keys()], [originalFrame]);
  }
  assert.throws(() => shot.start({ geometry, durationMs: 0 }), TypeError);
  assert.throws(() => shot.start({ geometry, onComplete: true }), TypeError);
  assert.equal(svg.children.length, 1);
  assert.equal(frames.size, 1);
  frame(0);
  frame(100);
  assert.equal(svg.children[0], original);
  assert.notEqual(ballPosition(shotGroup(svg).children.find((child) => "data-shot-ball" in child.attributes)).x, geometry.start.x);
});

test("both permanent goals survive completion, dismissal and reduced motion; only the ball is temporary", () => {
  const { svg, shot, frame, reduce } = fixture();
  const inputs = Object.values(BASKETBALL_GOALS);
  const goals = inputs.map((geometry) => createBasketballGoal({ svg, geometry }));
  assert.equal(svg.children.length, 2);
  assert.ok(goals.every(({ layer }) => layer.children.length === 0), "no idle basketball");
  for (const [index, goal] of goals.entries()) {
    const input = { ...geometry, ...inputs[index], dropY: inputs[index].rim.y + 40, ballRadius: inputs[index].rimWidth * 0.2 };
    shot.start({ geometry: input, goal, durationMs: 1000 });
    assert.equal(svg.children.length, 2, "does not create replacement equipment");
    assert.equal(goal.layer.children.length, 1);
    frame(0);
    frame(1000);
    assert.equal(goal.layer.children.length, 0);
    assert.equal(svg.children.length, 2);
    shot.start({ geometry: input, goal });
    shot.stop();
    assert.equal(goal.layer.children.length, 0);
  }
  reduce();
  assert.equal(shot.start({ geometry, goal: goals[0] }), false);
  assert.equal(svg.children.length, 2);
  assert.ok(goals.every(({ layer }) => layer.children.length === 0));
  const leftBoard = points(goals[0].group.children[0]);
  const rightBoard = points(goals[1].group.children[0]);
  for (let i = 0; i < leftBoard.length; i++) {
    close(rightBoard[i][0], 1000 - leftBoard[i][0]);
    close(rightBoard[i][1], leftBoard[i][1]);
  }
});

test("shot launches exactly at the plotted location and enters the correct net for both teams", () => {
  const away = { id: "a" }, home = { id: "h" };
  for (const homeAway of ["away", "home"]) {
    const game = { homeAway, selectedTeam: homeAway === "home" ? home : away, opponent: homeAway === "home" ? away : home };
    for (const side of ["away", "home"]) {
      for (const coordinate of [{ x: 25, y: 1.25 }, { x: 0, y: -4 }, { x: 50, y: 90 }, { x: 13, y: 27 }]) {
        const play = { teamId: side === "home" ? "h" : "a", shot: { made: true, pointsAttempted: 2, coordinate } };
        const input = basketballShotGeometry(play, game);
        assert.deepEqual(input.start, basketballShotPosition(coordinate, side));
        assert.deepEqual(input.rim, BASKETBALL_GOALS[side].rim);
        const { svg, shot, frame } = fixture();
        const goal = createBasketballGoal({ svg, geometry: BASKETBALL_GOALS[side] });
        shot.start({ geometry: input, goal, durationMs: 1000 });
        const ball = goal.layer.children[0].children[1];
        assert.deepEqual(ballPosition(ball), input.start);
        frame(0);
        frame(720);
        assert.deepEqual(ballPosition(ball), input.rim);
        frame(860);
        const falling = ballPosition(ball);
        assert.ok(falling.y > input.rim.y && falling.y < input.dropY);
        assert.ok(Math.abs(falling.x - input.rim.x) + input.ballRadius < input.rimWidth * 0.35);
      }
    }
  }
});

test("missing locations, unknown teams, misses and unknown results never invent an animated shot", () => {
  const game = { homeAway: "home", selectedTeam: { id: "h" }, opponent: { id: "a" } };
  const play = { teamId: "a", shot: { made: true, pointsAttempted: 3, coordinate: { x: 25, y: 22 } } };
  for (const invalid of [null, { ...play, teamId: "other" }, { ...play, shot: null },
    ...[null, { x: null, y: 2 }, { x: 51, y: 0 }].map((coordinate) => ({ ...play, shot: { ...play.shot, coordinate } })),
    ...[false, null].map((made) => ({ ...play, shot: { ...play.shot, made } }))]) {
    assert.equal(basketballShotGeometry(invalid, game), null);
  }
});
