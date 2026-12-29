import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { copyDeploys, missing, recordOf, utc } from "./coolify-deploys.mjs";

const SHA = "a".repeat(40);
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const deploy = (id, status, min, over = {}) => ({ deployment_uuid: id, status, commit: SHA, pull_request_id: 0, created_at: ago(min), updated_at: ago(min - 5), ...over });

test("times without a zone are UTC", () => {
  assert.equal(utc("2026-12-29 00:45:24"), Date.UTC(2026, 11, 29, 0, 45, 24));
  assert.equal(utc("2026-12-29T02:45:24+02:00"), Date.UTC(2026, 11, 29, 0, 45, 24));
});

test("only finished deploys of the live app are recorded", () => {
  assert.equal(recordOf(deploy("a", "finished", 60)).state, "success");
  assert.equal(recordOf(deploy("a", "failed", 60)).state, "failure");
  for (const status of ["queued", "in_progress", "cancelled-by-user", "skipped"]) assert.equal(recordOf(deploy("a", status, 60)), null);
  assert.equal(recordOf(deploy("a", "finished", 60, { pull_request_id: 4 })), null);
  assert.equal(recordOf(deploy("a", "finished", 60, { restart_only: true })), null);
  assert.equal(recordOf(deploy("a", "finished", 60, { commit: "HEAD" })).ref, null);
});

test("what is on GitHub already, or too old, is left out, and the oldest comes first", () => {
  const rows = [deploy("new", "finished", 10), deploy("old", "failed", 90), deploy("known", "finished", 50), deploy("ancient", "finished", 60 * 24 * 200)];
  assert.deepEqual(missing(rows, [{ payload: { coolify: "known" } }, { payload: "" }, { payload: "text" }]).map((r) => r.id), ["old", "new"]);
});

/** A stand-in for both servers. */
async function servers(t, { failStatus = false } = {}) {
  const made = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const url = new URL(req.url, "http://x");
    const send = (code, d) => res.writeHead(code, { "content-type": "application/json" }).end(code === 204 ? undefined : JSON.stringify(d));
    if (url.pathname.startsWith("/api/v1/")) {
      if (req.headers.authorization !== "Bearer read") return send(401, { message: "secret detail" });
      const rows = url.pathname.endsWith("/web") ? [deploy("w2", "finished", 20), deploy("w1", "failed", 80, { commit: "b".repeat(40) })] : [];
      return send(200, { count: rows.length, deployments: rows });
    }
    const id = Number(url.pathname.split("/")[5]);
    if (req.method === "GET") return send(200, made.filter((d) => d.environment === url.searchParams.get("environment")));
    if (req.method === "DELETE") return made.splice(made.findIndex((d) => d.id === id), 1), send(204);
    const data = JSON.parse(body);
    if (url.pathname.endsWith("/statuses")) {
      if (failStatus) return send(500, {});
      made.find((d) => d.id === id).state = data.state;
      return send(201, {});
    }
    if (data.ref.startsWith("b")) return send(422, {});
    made.push({ id: made.length + 1, ...data });
    send(201, made.at(-1));
  });
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const run = (token = "read") =>
    copyDeploys({ apps: [{ environment: "coolify-web", uuid: "web" }, { environment: "coolify-api", uuid: "api" }], coolifyUrl: `${base}/`, coolifyToken: token, githubApi: base, githubToken: "g", repo: "o/r", branch: "main" });
  return { made, run };
}

test("each deploy is copied once, with its real times", async (t) => {
  const { made, run } = await servers(t);
  assert.deepEqual(await run(), { "coolify-web": 2, "coolify-api": 0 });
  assert.deepEqual(made.map((d) => [d.payload.coolify, d.state, d.ref]), [["w1", "failure", "main"], ["w2", "success", SHA]]);
  assert.ok(Date.parse(made[0].payload.finishedAt) < Date.now() - 60 * 60_000);
  assert.deepEqual(await run(), { "coolify-web": 0, "coolify-api": 0 });
});

test("a record whose result can't be saved is taken back, so the next run tries again", async (t) => {
  const { made, run } = await servers(t, { failStatus: true });
  await assert.rejects(run(), /GitHub answered 500/);
  assert.equal(made.length, 0);
});

test("an error says who failed, never what Coolify answered or where it is", async (t) => {
  const { run } = await servers(t);
  await assert.rejects(run("wrong"), { message: "Coolify answered 401." });
});
