import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");

test("basketball court does not paint away/home abbreviation labels", () => {
  for (const side of ["away", "home"]) {
    assert.doesNotMatch(html, new RegExp(`id="court-${side}-label"`));
    assert.doesNotMatch(app, new RegExp(`#court-${side}-label`));
    assert.doesNotMatch(css, new RegExp(`#court-${side}-label`));
  }
});
