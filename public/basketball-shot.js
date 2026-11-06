const SVG_NS = "http://www.w3.org/2000/svg";
const FLIGHT_END = 0.72;
const NET_BOTTOM_RATIO = 0.7;

/**
 * Create a decorative, court-scoped made-basket animation. Coordinates are in
 * the supplied SVG parent's user units, not actual shot or team-direction data.
 * The caller supplies all geometry: { start: {x,y}, control: {x,y},
 * rim: {x,y}, dropY, rimWidth, ballRadius }. `control` is a quadratic Bezier
 * control point; `dropY` is the ball centre below the rim. Keep the entire
 * illustration, including the backboard and the floor shadow along the line
 * from start to rim, inside the court's viewBox/clip when choosing these values.
 * For a downward entry, choose a control point above the rim. The ball's
 * visible radius and the net stroke must fit within the tapered net's bottom
 * half-width (0.35 * rimWidth); invalid geometry does not replace a shot.
 *
 * start({ geometry, durationMs = 1600, onComplete }) replaces any running
 * animation. Completion (including reduced-motion skipping) removes the overlay
 * and calls onComplete once; stop() removes it without calling onComplete.
 * start returns false when reduced motion skips the illustration, true otherwise.
 */
export function createBasketballShot({ svg, requestFrame, cancelFrame, prefersReducedMotion } = {}) {
  if (!svg?.ownerDocument || typeof svg.appendChild !== "function") {
    throw new TypeError("An SVG parent element is required");
  }
  const view = svg.ownerDocument.defaultView;
  requestFrame ??= view?.requestAnimationFrame?.bind(view);
  cancelFrame ??= view?.cancelAnimationFrame?.bind(view);
  prefersReducedMotion ??= () => Boolean(view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  let active = null;

  function element(name, attributes) {
    const node = svg.ownerDocument.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  }

  function stop() {
    if (!active) return;
    const previous = active;
    active = null;
    if (previous.frame !== null) cancelFrame(previous.frame);
    previous.group.remove();
    svg.removeAttribute("data-basketball-shot-active");
  }

  function start({ geometry, durationMs = 1600, onComplete } = {}) {
    const { start: from, control, rim, dropY, rimWidth, ballRadius } = geometry ?? {};
    if (![from?.x, from?.y, control?.x, control?.y, rim?.x, rim?.y,
      dropY, rimWidth, ballRadius, durationMs].every(Number.isFinite)
      || dropY <= rim.y || rimWidth <= 0 || ballRadius <= 0 || durationMs <= 0) {
      throw new TypeError("Valid shot geometry and a positive duration are required");
    }
    if (onComplete !== undefined && typeof onComplete !== "function") {
      throw new TypeError("onComplete must be a function");
    }
    const half = rimWidth / 2;
    const depth = rimWidth * 0.13;
    const netBottom = rim.y + rimWidth * 0.9;
    const stroke = Math.max(rimWidth * 0.035, 0.1);
    // Account for the ball's visible outline and the net strand, not just the
    // circle's fill. The opening is a stylized net held open as the ball passes.
    const clearance = half * NET_BOTTOM_RATIO - ballRadius * 1.05 - stroke;
    const fallDistance = dropY - rim.y;
    const fallScale = (1 - FLIGHT_END) / FLIGHT_END;
    const entryX = 2 * (rim.x - control.x) * fallScale;
    const entryY = 2 * (rim.y - control.y) * fallScale;
    const sidewaysDamping = Math.max(4, Math.abs(entryX) / (Math.E * clearance));
    if (![half, depth, netBottom, stroke, clearance, fallDistance, entryX, entryY].every(Number.isFinite)
      || clearance <= rimWidth * 1e-12 || !Number.isFinite(sidewaysDamping)) {
      throw new TypeError("Shot ball and stroke must fit through the net");
    }
    stop();
    if (prefersReducedMotion()) {
      onComplete?.();
      return false;
    }
    if (typeof requestFrame !== "function" || typeof cancelFrame !== "function") {
      throw new TypeError("Animation frame functions are required");
    }

    const group = element("g", { "data-basketball-shot": "", "aria-hidden": "true", "pointer-events": "none" });
    // An illustrative floor projection, independent of the ball's arcing path.
    // Keep it behind all the equipment so it reads as a shadow on the court.
    const shadow = element("ellipse", { "data-shot-shadow": "", cx: from.x, cy: from.y,
      rx: ballRadius * 0.9, ry: ballRadius * 0.4, fill: "#101820", opacity: "0.24" });
    // NBA dimensions in rim diameters: a 72 x 42 inch board, a 24 x 18
    // inch target and an 18 inch rim. The board bottom is 6 inches below
    // the rim, whose near inside edge is 6 inches from the board. Compress
    // the board's horizontal axis for this small, nearly side-on court view;
    // a slight vertical shear gives the transparent plane some perspective.
    const boardX = rim.x - half - rimWidth / 3;
    const boardPoint = (across, down) => [
      boardX + across * rimWidth * 0.14,
      rim.y + (down + across * 0.02) * rimWidth,
    ];
    const boardPolygon = (left, right, top, bottom) => [
      boardPoint(left, top), boardPoint(right, top),
      boardPoint(right, bottom), boardPoint(left, bottom),
    ].map((point) => point.join(",")).join(" ");
    const boardAttributes = { fill: "none", stroke: "#f5f2e9", "stroke-width": stroke, "stroke-linejoin": "round" };
    const board = element("polygon", {
      ...boardAttributes, "data-shot-backboard": "", opacity: "0.95",
      points: boardPolygon(-2, 2, -2, 1 / 3),
    });
    const target = element("polygon", {
      ...boardAttributes, "data-shot-target": "", opacity: "0.85",
      points: boardPolygon(-2 / 3, 2 / 3, -1, 0),
    });
    const connector = element("path", {
      "data-shot-connector": "", fill: "none", stroke: "#d1dbe2",
      "stroke-width": stroke * 1.5, "stroke-linecap": "round",
      d: `M ${boardX} ${rim.y} L ${rim.x - half} ${rim.y}`,
    });
    const netAttributes = { fill: "none", stroke: "#f5f2e9", "stroke-width": stroke, opacity: "0.9", "stroke-linejoin": "round" };
    const rearNet = element("path", {
      ...netAttributes, "data-shot-net": "rear",
      d: `M ${rim.x - half} ${rim.y} L ${rim.x - half * NET_BOTTOM_RATIO} ${netBottom} L ${rim.x + half * NET_BOTTOM_RATIO} ${netBottom} L ${rim.x + half} ${rim.y} M ${rim.x - half * 0.9} ${rim.y + rimWidth * 0.3} L ${rim.x + half * 0.9} ${rim.y + rimWidth * 0.3} M ${rim.x - half * 0.8} ${rim.y + rimWidth * 0.6} L ${rim.x + half * 0.8} ${rim.y + rimWidth * 0.6}`,
    });
    // These crossing strands sit in front of the falling ball, but start below
    // the rim plane so they cannot cover it during the approach from above.
    const frontNet = element("path", {
      ...netAttributes, "data-shot-net": "front",
      d: `M ${rim.x - half * 0.5} ${rim.y + stroke} L ${rim.x + half * 0.25} ${netBottom} M ${rim.x + half * 0.5} ${rim.y + stroke} L ${rim.x - half * 0.25} ${netBottom}`,
    });
    const rimAttributes = { fill: "none", stroke: "#dc572e", "stroke-width": stroke * 2, "stroke-linecap": "round" };
    const backRim = element("path", { ...rimAttributes, "data-shot-rim": "back", d: `M ${rim.x - half} ${rim.y} Q ${rim.x} ${rim.y - depth * 2} ${rim.x + half} ${rim.y}` });
    const frontRim = element("path", { ...rimAttributes, "data-shot-rim": "front", d: `M ${rim.x - half} ${rim.y} Q ${rim.x} ${rim.y + depth * 2} ${rim.x + half} ${rim.y}` });
    const ball = element("g", { "data-shot-ball": "" });
    // Keep the stronger outline inside the specified physical radius rather
    // than making the ball larger relative to the rim.
    const ballOutline = ballRadius * 0.28;
    ball.appendChild(element("circle", { r: ballRadius - ballOutline / 2, fill: "#d97627", stroke: "#32180f", "stroke-width": ballOutline }));
    ball.appendChild(element("path", {
      d: `M ${-ballRadius} 0 H ${ballRadius} M 0 ${-ballRadius} V ${ballRadius} M ${-ballRadius * 0.7} ${-ballRadius * 0.7} Q ${ballRadius * 0.5} 0 ${-ballRadius * 0.7} ${ballRadius * 0.7} M ${ballRadius * 0.7} ${-ballRadius * 0.7} Q ${-ballRadius * 0.5} 0 ${ballRadius * 0.7} ${ballRadius * 0.7}`,
      fill: "none", stroke: "#542a17", "stroke-width": ballRadius * 0.09,
    }));
    group.appendChild(shadow);
    group.appendChild(board);
    group.appendChild(target);
    group.appendChild(connector);
    group.appendChild(rearNet);
    group.appendChild(backRim);
    group.appendChild(ball);
    group.appendChild(frontNet);
    group.appendChild(frontRim);
    svg.appendChild(group);

    const animation = { group, frame: null, startedAt: null };
    active = animation;
    // The stylesheet targets only the original left-end circle, not the
    // reflected <use> instance. Never hide the source circle directly.
    svg.setAttribute("data-basketball-shot-active", "");
    // Express the Bezier's terminal velocity in units of the falling phase.
    // Carry it across the join, then damp sideways movement inside the net.
    function position(x, y, rotation) {
      ball.setAttribute("transform", `translate(${x} ${y}) rotate(${rotation})`);
    }
    position(from.x, from.y, 0);
    function tick(timestamp) {
      if (active !== animation) return;
      animation.frame = null;
      if (animation.startedAt === null) animation.startedAt = timestamp;
      const progress = Math.min(1, Math.max(0, (timestamp - animation.startedAt) / durationMs));
      if (prefersReducedMotion() || progress === 1) {
        stop();
        onComplete?.();
        return;
      }
      if (progress < FLIGHT_END) {
        const t = progress / FLIGHT_END;
        const u = 1 - t;
        shadow.setAttribute("cx", from.x * u + rim.x * t);
        shadow.setAttribute("cy", from.y * u + rim.y * t);
        position(u * u * from.x + 2 * u * t * control.x + t * t * rim.x,
          u * u * from.y + 2 * u * t * control.y + t * t * rim.y, progress * 360);
      } else {
        const t = (progress - FLIGHT_END) / (1 - FLIGHT_END);
        shadow.setAttribute("cx", rim.x);
        shadow.setAttribute("cy", rim.y);
        // A monotone rational curve preserves the incoming downward speed and
        // reaches dropY without pausing, even when the supplied arc is steep.
        // Non-descending input still joins continuously before turning downward.
        const fall = entryY > 0
          ? fallDistance * entryY * t / (fallDistance * (1 - t) + entryY * t)
          : entryY * t * (1 - t) ** 2 + fallDistance * t * t * (3 - 2 * t);
        const drift = entryX * t * Math.exp(-sidewaysDamping * t);
        position(rim.x + drift, rim.y + fall, progress * 360);
      }
      schedule();
    }
    function schedule() {
      try {
        animation.frame = requestFrame(tick);
      } catch (error) {
        stop();
        throw error;
      }
    }
    schedule();
    return true;
  }
  return { start, stop };
}
