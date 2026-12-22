import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { routes, resolveCommand, requestPages } from "../dist/commands.js";
import { parseCliArgs } from "../dist/args.js";
const spec = JSON.parse(readFileSync(new URL("../contracts/control-api.openapi.json",import.meta.url)));
const canonical = path => path.replace(/\{[^}]+\}|:\w+/g, "{}");
const grant = "x-fasthook-required-role";

test("every named resource command matches a project key route, method and access level", () => {
  for (const [resource, commands] of Object.entries(routes)) {
    for (const [action, route] of Object.entries(commands)) {
      if (resource === "auth") {
        assert.deepEqual([action,route.method,route.path],["me","GET","/auth/me"]);
        continue;
      }
      const path = Object.keys(spec.paths).find(p=>canonical(p)===canonical("/v1"+route.path));
      const op = spec.paths[path]?.[route.method.toLowerCase()];
      assert.ok(op, route.path);
      assert.ok(op.security.some(s => s.ProjectApiKeyBearer), route.path);
      assert.ok(op[grant].endsWith(route.method==="GET" ? "_read" : "_execute"), route.path);
      if (route.paged) assert.ok(op.parameters.some(p=>p.name==="cursor"));
    }
  }
});

test("incompatible legacy commands and missing arguments fail locally", () => {
  for(const name of ["destinations create","connections disable","events retry","events bulk-operations cancel","transformations update","project-secrets get","sources list","workflows retry wfl","workflows runs unexpected","events get ../x","constructor toString"]) {
    const [resource,...args]=name.split(" ");
    assert.throws(()=>resolveCommand(resource,args));
  }
  assert.equal(resolveCommand("workflows",["retry","wfl","run"]).path,"/workflows/wfl/runs/run/retry");
  assert.equal(resolveCommand("source-providers",["operation","demo","demo.created"]).path,"/source-providers/demo/operations/demo.created");
  assert.equal(parseCliArgs(["workflows","runs","--cursor=opaque=="]).flags.cursor,"opaque==");
});

test("CLI follows opaque cursors with filters and never resends writes", async t => {
  const calls = [];
  t.mock.method(globalThis,"fetch", async (url,init)=>{
    assert.equal(init.redirect,"error");
    assert.equal(init.headers.Authorization,"Bearer test-only");
    assert.equal(url.searchParams.get("q"),"night shift");
    calls.push(url.searchParams.get("cursor"));
    return Response.json({models:[{id:calls.length}],next_cursor:calls.length===1?"opaque+==":null});
  });
  const result=[];
  for await(const row of requestPages(routes.workflows.runs,{apiKey:"test-only",query:{q:"night shift"}},true)) result.push(row.id);
  assert.deepEqual(calls,[null,"opaque+=="]);
  assert.deepEqual(result,[1,2]);
  await assert.rejects(requestPages(routes.workflows.retry,{apiKey:"test-only"},true).next(),/--all/);
  assert.equal(calls.length,2);
});
test("reject malformed or repeating cursors without looping", async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({models:[],next_cursor:"again"}));
  await assert.rejects(requestPages(routes["action-providers"].list,{apiKey:"test-only"},true).next(),/repeated/);
});
test("help and version are consistent with the distributed package",()=>{
 const run=(flag)=>spawnSync(process.execPath,["dist/index.js",flag],{encoding:"utf8"}).stdout;
 assert.equal(run("--version").trim(),JSON.parse(readFileSync("package.json")).version);
 assert.match(run("--help"),/workflows runs/);
 assert.doesNotMatch(run("--help"),/fasthook (destinations|connections|project-secrets) /);
});
