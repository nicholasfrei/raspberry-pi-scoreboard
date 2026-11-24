import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

test("HTTP startup failures expose retry deadlines; recovery and later stale fallbacks share cooldowns", { timeout: 15_000 }, async (t) => {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const preload = `
    let clock = Date.parse('2026-11-08T18:00:00Z'), calls = 0, offline = true;
    Date.now = () => clock;
    const team = { id: '6', name: 'Cowboys', location: 'Dallas', displayName: 'Dallas Cowboys' };
    const event = { id: '123', date: '2026-11-08T17:00:00Z', competitions: [{
      status: { period: 3, displayClock: '10:00', type: { state: 'in', detail: 'Live' } },
      competitors: [{ homeAway: 'home', team, score: '14' },
        { homeAway: 'away', team: { ...team, id: '1', displayName: 'Opponent' }, score: '7' }]
    }] };
    globalThis.fetch = async () => {
      calls++;
      if (offline) throw new Error('Injected upstream outage');
      return { ok: true, json: async () => ({ team, events: [event], header: event }) };
    };
    process.on('message', message => {
      if (message.now !== undefined) clock = message.now;
      if (message.offline !== undefined) offline = message.offline;
      process.send({ id: message.id, calls, now: clock });
    });
  `;
  const child = fork(fileURLToPath(new URL("../server.js", import.meta.url)), [], {
    cwd: new URL("../", import.meta.url),
    execArgv: ["--import", `data:text/javascript,${encodeURIComponent(preload)}`],
    env: { ...process.env, PORT: String(port), SCOREBOARD_CONFIG: fileURLToPath(new URL("./fixtures/static-assets-config.json", import.meta.url)) },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  t.after(async () => { const exit = once(child, "exit"); child.kill(); await exit; });
  await once(child.stdout, "data");
  let nextId = 0;
  async function control(state = {}) {
    const id = ++nextId;
    const result = new Promise((resolve) => {
      const listener = (message) => { if (message.id === id) { child.off("message", listener); resolve(message); } };
      child.on("message", listener);
    });
    child.send({ ...state, id });
    return result;
  }
  const request = () => fetch(`http://127.0.0.1:${port}/api/scoreboard`);
  const first = await request();
  assert.equal(first.status, 503);
  assert.match(first.headers.get("retry-after"), /^[1-6]$/);
  const failure = await first.json();
  const before = await control();
  await Promise.all([request(), request(), request()]);
  assert.equal((await control()).calls, before.calls);
  await control({ now: failure.retryAt, offline: false });
  const recovered = await request();
  assert.equal(recovered.status, 200);
  const fresh = await recovered.json();
  assert.equal(fresh.stale, false);
  assert.equal(fresh.spotlight.id, "123");
  assert.equal(fresh.gamecastUnavailable, undefined);
  await control({ now: failure.retryAt + 10_000, offline: true });
  const stale = await (await request()).json();
  assert.equal(stale.stale, true);
  assert.equal(stale.refreshedAt, fresh.refreshedAt);
  const attempts = (await control()).calls;
  assert.equal((await (await request()).json()).retryAt, stale.retryAt);
  assert.equal((await control()).calls, attempts);
});
