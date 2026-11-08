import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { createBallPlacement } from "../public/field-animation.js";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

function fieldView() {
  function node() {
    const attributes = new Map();
    return {
      children: [], dataset: {}, scrollTop: 0,
      style: { setProperty() {} },
      classList: { toggle() {}, contains() { return false; } },
      setAttribute(key, value) { attributes.set(key, value); },
      getAttribute(key) { return attributes.get(key); },
      removeAttribute(key) { attributes.delete(key); },
      replaceChildren(...children) { this.children = children; },
      append(...children) { this.children.push(...children); },
      prepend(...children) { this.children.unshift(...children); },
      addEventListener(type, handler) { this[type] = handler; },
    };
  }
  const nodes = new Map();
  const querySelector = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, node());
    return nodes.get(selector);
  };
  const markers = source.slice(source.indexOf("function updateBallMarkers("), source.indexOf("// Retain the original storage key"));
  const drives = source.slice(source.indexOf("function renderDrives("), source.indexOf("\nfunction updatePossession("));
  const api = runInNewContext(`
    let driveGameId = null, selectedDriveId = null, renderedDriveId = null, renderedLastPlayId = null;
    let displayedGame = null, replayMode = false;
    const reducedMotion = { matches: false, addEventListener() {} };
    ${markers}
    const ballPlacement = createBallPlacement({ render: updateFootballMarker });
    const updateField = updateBallMarkers;
    ${drives}
    ({ update(game) { displayedGame = game; updateField(game); renderDrives(game); } });
  `, {
    document: { querySelector, createElement: node }, createBallPlacement,
    logoCandidates: () => [], renderFieldDrive: () => null,
    showUpcomingFavorites: () => false, driveSummaryLabel: () => "",
  });
  return { ...api, node: querySelector };
}

const game = {
  id: "game", league: "nfl", state: "live", homeAway: "home", possessionTeamId: "home",
  selectedTeam: { id: "home", abbreviation: "DAL" }, opponent: { id: "away", abbreviation: "PHI" },
  ball: { percent: 85, direction: "right", firstDownPercent: 95, downDistance: "1st & 10", possession: "DAL" },
  drives: [{ id: "previous", team: "PHI", plays: [] }, { id: "current", team: "DAL", plays: [] }],
};

for (const returnVia of ["current button", "drive list"]) {
  test(`historical drives hide every live field marker through refreshes and restore via ${returnVia}`, () => {
    const view = fieldView();
    const selectors = ["#ball-marker", "#football-marker", "#possession-pin", "#first-down-marker", "#redzone-tint"];
    const assertVisibility = (visibility) => {
      for (const selector of selectors) assert.equal(view.node(selector).getAttribute("visibility"), visibility, selector);
    };
    const selectDrive = (id) => view.node("#drive-list").click({
      target: { closest: () => ({ dataset: { driveId: id } }) },
    });

    view.update(game);
    assertVisibility("visible");
    selectDrive("previous");
    assertVisibility("hidden");
    view.update({ ...game, ball: { ...game.ball, percent: 88 } });
    assertVisibility("hidden");

    if (returnVia === "current button") view.node("#drive-current").click();
    else selectDrive("current");
    assertVisibility("visible");
    assert.equal(view.node("#ball-marker").style.transform, `translateX(${104 + 88 * 7.92}px)`);
  });
}
