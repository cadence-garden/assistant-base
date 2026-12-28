// The commands of `inbox`, `helper` and `effect` as processes. Expected values come from card.md, those of an answer from the cards of the three units.
import { deepStrictEqual } from "node:assert";
import { test } from "node:test";
import {
  ERROR, HELPER, LEAD, OWNED, OWNERS, PATHS, PERMISSIONS, PUBLISHER, RIGHTS, WRITER, callback, edit, inProject, missing, packetOf, permission, placeIn, question, receiptOf, release, result, rights, sum, ticket, timesIn, without, work,
} from "./world.help.mjs";

const IN_ORDER = ["--order", "r-1"];
const why = ({ state, reason }) => [state, reason];
// One good call of each unit: what stands behind the name of the command.
const CALLS = {
  inbox: (project) => ["inbox", "arrive", project.arrival(), "--sender", LEAD],
  helper: () => ["helper", "prepare", work()],
  effect: () => ["effect", "order", PATHS],
};

test("E1-1 a good order arrives from the one who may order: it is taken, and the sender counts as checked", inProject((project) => {
  const answer = project.arrive();
  deepStrictEqual([answer.requestId, answer.state, answer.senderChecked, answer.order], ["r-1", "waiting", true, ticket()]);
}));
test("E2-1 the paths of an order are saved, then a file inside them is allowed", inProject((project) => {
  project.good("effect", "order", PATHS);
  deepStrictEqual(why(project.good("effect", "ask", edit(), ...IN_ORDER)), ["allowed", null]);
}));
test("E3-1 a helper with tools that the caller has is prepared", inProject((project) => {
  const answer = project.good("helper", "prepare", work());
  deepStrictEqual([answer.workId, answer.state, answer.gap], ["w-1", "prepared", null]);
}));

test("M1-1 inbox: the Skills come from the file of rights", inProject((project) => {
  const answer = project.arrive(ticket(), LEAD, { skill: "check-guide" });
  deepStrictEqual([answer.state, callback(answer)?.outcome, callback(answer)?.values], ["ready", "returned", { reason: "not-mine" }]);
}));
test("M1-2 inbox: who may order comes from the file of rights", inProject((project) => {
  const answer = project.arrive(ticket(), "example/stranger");
  deepStrictEqual([answer.state, answer.senderChecked, callback(answer)?.values], ["ready", true, { reason: "sender-not-allowed" }]);
}));
test("M1-3 inbox: owner and address come from the station: an order for somebody else is an error", inProject((project) => {
  const order = ticket();
  for (const other of [{ ...order, workOrder: { ...order.workOrder, assignment: "example/other" } }, { ...order, recipient: "Other", workOrder: { ...order.workOrder, recipient: "Other" } }]) {
    deepStrictEqual(project.bad([], "inbox", "arrive", project.arrival(other), "--sender", LEAD), ERROR);
  }
}));
test("M1-4 inbox: the time is that of the computer", inProject((project) => {
  const before = Date.now();
  project.arrive();
  const times = timesIn(project.read(receiptOf("r-1"))).map(Date.parse);
  deepStrictEqual([times.length > 0, times.every((time) => time >= before && time <= Date.now())], [true, true]);
}));
test("M1-5 helper: tools and effects come from the file of rights; what is not in it is refused (E4)", inProject((project) => {
  deepStrictEqual(project.bad(["Bash"], "helper", "prepare", work({ tools: ["Read", "Bash"] })), ERROR);
  deepStrictEqual(project.bad(["message-to-others"], "helper", "prepare", work({ effects: ["message-to-others"] })), ERROR);
}));
test("M1-6 helper: roles and models come from the file of rights", inProject((project) => {
  const states = [project.good("helper", "prepare", work({ role: "cook" })).state];
  project.change((now) => { now.binding.models = {}; });
  states.push(project.good("helper", "prepare", work({ workId: "w-2" })).state);
  project.change((now) => { now.binding.models = { "advanced/high": "model-nine" }; });
  const { state, compute } = project.good("helper", "prepare", work({ workId: "w-3" }));
  deepStrictEqual([...states, state, JSON.stringify(compute).includes("model-nine")], ["role-missing", "unconfigured", "prepared", true]);
}));
test("M1-7 helper: the files of the role are read in the project, and the brief names the calling station", inProject((project) => {
  const { frozen, brief } = project.good("helper", "prepare", work());
  const files = rights().roles[0].files;
  deepStrictEqual(frozen.map(({ path, sha256 }) => [path, sha256]), files.map((path) => [path, sum(project.read(path))]));
  deepStrictEqual(brief.split("\n")[0], `Cadence delegate: role=qa parent=${WRITER}`);
}));
test("M1-8 effect: the writer comes from the file of rights", inProject((project) => {
  project.good("effect", "order", PATHS);
  const { state, reason, route } = project.good("effect", "ask", release(), ...IN_ORDER);
  project.change((now) => { now.writer = WRITER; });
  deepStrictEqual([state, reason, route?.address, project.good("effect", "ask", release({ effectId: "s-2" }), ...IN_ORDER).state], ["held", "sole-writer", PUBLISHER, "needs-judgment"]);
}));
test("M1-9 effect: the permissions come from their file, and the time from the computer", inProject((project) => {
  project.change((now) => { now.writer = null; });
  project.good("effect", "order", PATHS);
  const seen = [];
  const lists = [[permission({ expires: "2020-01-01T12:00:00.000Z", at: "2019-01-01T12:00:00.000Z" })], [], [permission()]];
  for (const [number, list] of lists.entries()) {
    project.json(PERMISSIONS, list);
    seen.push(why(project.good("effect", "ask", release({ effectId: `s-${number}` }), ...IN_ORDER)));
  }
  deepStrictEqual(seen, [["held", "no-permission"], ["held", "no-permission"], ["needs-judgment", null]]);
}));
test("M1-10 effect: the owners of paths come from their file", inProject((project) => {
  project.good("effect", "order", PATHS);
  const step = (number) => project.good("effect", "ask", edit({ effectId: `e-${number}`, target: "docs/rules/names.md" }), ...IN_ORDER);
  const { state, reason, route } = step(1);
  project.json(OWNERS, { version: 1, paths: [] });
  deepStrictEqual([state, reason, route?.address, step(2).state], ["held", "other-owner", "example/rules", "allowed"]);
}));
test("M1-11 effect: places of the lists and address of the Gardener come from the file of rights: only the Gardener may write a list", inProject((project) => {
  const order = { ...PATHS, paths: ["docs/", "records/"] };
  const seen = [WRITER, LEAD].map((station) => {
    project.good("effect", "order", order, "--station", station);
    return why(project.good("effect", "ask", edit({ target: OWNERS }), ...IN_ORDER, "--station", station));
  });
  deepStrictEqual(seen, [["held", "only-the-person"], ["allowed", null]]);
}, [WRITER, LEAD]));
test("M1-12 effect: the paths of the order hold", inProject((project) => {
  project.good("effect", "order", PATHS);
  deepStrictEqual(why(project.good("effect", "ask", edit({ target: "src/start.js" }), ...IN_ORDER)), ["held", "outside-scope"]);
}));
test("M1-13 effect: the report says that the log of the hooks was not read, and holds the refusal word for word", inProject((project) => {
  project.good("effect", "order", PATHS);
  project.good("effect", "ask", edit(), ...IN_ORDER);
  project.good("effect", "refused", { effectId: "e-1", by: "hook", words: "No: this file waits.", namedRoute: null }, ...IN_ORDER);
  const { report } = project.good("effect", "report", ...IN_ORDER);
  deepStrictEqual([report.hookFailures, JSON.stringify(report).includes("No: this file waits."), project.good("effect", "ask", edit({ effectId: "e-2" }), ...IN_ORDER).state], [null, true, "refused-before"]);
}));
test("M1-14 every field of the answers comes out", inProject((project) => {
  project.good("effect", "order", PATHS);
  deepStrictEqual([
    missing(project.arrive(), "requestId", "state", "order", "derived", "judgment", "messages", "counts", "next", "senderChecked"),
    missing(project.good("helper", "prepare", work()), "workId", "state", "judgment", "compute", "frozen", "brief", "start", "gap", "record"),
    missing(project.good("effect", "ask", edit(), ...IN_ORDER), "effectId", "state", "kind", "reason", "route", "permission", "undo", "judgment", "report"),
  ], [[], [], []]);
}));
test("M1-15 an error of a unit comes out as an error", inProject((project) => {
  project.good("effect", "order", PATHS);
  deepStrictEqual([
    project.bad([], "inbox", "start", { requestId: "r-9" }), project.bad([], "helper", "begin", { workId: "w-9" }), project.bad([], "effect", "ask", edit({ kind: undefined }), ...IN_ORDER), project.bad([], "inbox", "paint", { requestId: "r-1" }),
  ], [ERROR, ERROR, ERROR, ERROR]);
}));
test("M1-16 the file is left out when the input is empty", inProject((project) => {
  project.arrive();
  const list = project.good("inbox", "status");
  deepStrictEqual((Array.isArray(list) ? list : Object.values(list).find(Array.isArray)).map(({ requestId }) => requestId), ["r-1"]);
}));
test("M1-17 the whole way: order, work, effect, one result back, confirmed", inProject((project) => {
  project.arrive();
  const states = [project.good("inbox", "start", { requestId: "r-1" }).state];
  const next = ["begin", "done", "begin"].map((phase) => project.good("inbox", "effect", { requestId: "r-1", effectId: "mail", phase, ...(phase === "begin" ? { content: sum("one mail") } : {}) }).next);
  const finished = project.good("inbox", "finish", result());
  const { deliveryId, to } = finished.messages?.[0] ?? {};
  states.push(finished.state, project.good("inbox", "delivered", { requestId: "r-1", deliveryId, by: to, at: new Date().toISOString() }).state);
  deepStrictEqual([states, next[0], next[2], to], [["working", "ready", "closed"], "do", "already-done", LEAD]);
}));
test("M1-18 a right that the Gardener takes away is gone with the next call", inProject((project) => {
  project.good("helper", "prepare", work());
  project.change((now) => { now.stations[WRITER].tools = ["Read"]; now.stations[WRITER].mayOrder = []; });
  deepStrictEqual(project.bad(["Edit"], "helper", "prepare", work({ workId: "w-2" })), ERROR);
  deepStrictEqual(callback(project.arrive())?.values, { reason: "sender-not-allowed" });
}));

const TWO = [WRITER, HELPER];
test("M2-1 inbox: the orders of two stations never mix", inProject((project) => {
  project.arrive(ticket(), LEAD, {}, "--station", WRITER);
  deepStrictEqual(project.bad([], "inbox", "start", { requestId: "r-1" }, "--station", HELPER), ERROR);
  deepStrictEqual(project.good("inbox", "start", { requestId: "r-1" }, "--station", WRITER).state, "working");
}, TWO));
test("M2-2 helper: the work of two stations never mixes", inProject((project) => {
  project.good("helper", "prepare", work(), "--station", WRITER);
  deepStrictEqual(project.bad([], "helper", "status", { workId: "w-1" }, "--station", HELPER), ERROR);
  deepStrictEqual(project.good("helper", "begin", { workId: "w-1" }, "--station", WRITER).start, true);
}, TWO));
test("M2-3 effect: the paths that one station saved open nothing for the other", inProject((project) => {
  project.good("effect", "order", PATHS, "--station", WRITER);
  deepStrictEqual(project.bad([], "effect", "ask", edit(), ...IN_ORDER, "--station", HELPER), ERROR);
}, TWO));
test("M2-4 example/writer and example-writer are two stations", inProject((project) => {
  const twin = "example-writer";
  project.station({ owner: "Twin", address: twin, up: LEAD, down: [] });
  project.change((now) => { now.stations[twin] = { ...now.stations[WRITER], tools: ["Read"] }; });
  project.good("helper", "prepare", work(), "--station", WRITER);
  deepStrictEqual(project.bad([], "helper", "status", { workId: "w-1" }, "--station", twin), ERROR);
  deepStrictEqual(project.bad(["Edit"], "helper", "prepare", work({ workId: "w-2" }), "--station", twin), ERROR);
}));
test("M2-5 what is saved lies below .cadence/units/<unit>/; only the receipt lies at its own place", inProject((project) => {
  const before = Object.keys(project.files());
  const added = [];
  for (const [unit, words] of Object.entries(CALLS)) {
    project.good(...words(project));
    const now = Object.keys(project.files()).filter((name) => !before.includes(name));
    before.push(...now);
    added.push([now.filter((name) => name.startsWith(`.cadence/units/${unit}/`)).length > 0, now.filter((name) => !name.startsWith(`.cadence/units/${unit}/`))]);
  }
  deepStrictEqual(added, [[true, [receiptOf("r-1")]], [true, []], [true, []]]);
}));

test("M3-1 a question about the order is open: finish is refused; when it is settled, finish works", inProject((project) => {
  project.arrive();
  project.good("inbox", "start", { requestId: "r-1" });
  project.asks("ask", question());
  deepStrictEqual(project.bad([], "inbox", "finish", result()), ERROR);
  project.asks("cancel", { requestId: "q-1", reason: "found in the notes" });
  deepStrictEqual(project.good("inbox", "finish", result()).state, "ready");
}));
test("M3-2 two questions about the order, one is settled: finish is still refused", inProject((project) => {
  project.arrive();
  project.good("inbox", "start", { requestId: "r-1" });
  project.asks("ask", question());
  project.asks("ask", question("r-1", { requestId: "q-2", item: "colour", question: "Which colour counts?" }));
  project.asks("cancel", { requestId: "q-1", reason: "found in the notes" });
  deepStrictEqual(project.bad([], "inbox", "finish", result()), ERROR);
}));
test("M3-3 a question about another order holds nothing, also with the same correlation and a longer name", inProject((project) => {
  project.arrive();
  project.good("inbox", "start", { requestId: "r-1" });
  project.asks("ask", question("r-10"));
  deepStrictEqual(project.good("inbox", "finish", result()).state, "ready");
}));
test("M3-4 a question of another station holds nothing", inProject((project) => {
  project.arrive(ticket(), LEAD, {}, "--station", WRITER);
  project.good("inbox", "start", { requestId: "r-1" }, "--station", WRITER);
  project.asks("ask", question(), "--station", HELPER);
  deepStrictEqual(project.good("inbox", "finish", result(), "--station", WRITER).state, "ready");
}, TWO));
const working = (project, ...options) => { project.arrive(ticket(), LEAD, {}, ...options); project.good("inbox", "start", { requestId: "r-1" }, ...options); };
test("M3-5 a question about a question of the order holds it, also when the first one is settled", inProject((project) => {
  working(project);
  project.asks("ask", question());
  project.asks("ask", question("q-1", { requestId: "q-2", item: "colour", question: "Which colour counts?" }));
  project.asks("cancel", { requestId: "q-1", reason: "found in the notes" });
  deepStrictEqual(project.bad([], "inbox", "finish", result()), ERROR);
  project.asks("cancel", { requestId: "q-2", reason: "found in the notes" });
  deepStrictEqual(project.good("inbox", "finish", result()).state, "ready");
}));
test("M3-6 an open question of this station that names no order holds every order", inProject((project) => {
  working(project);
  project.asks("ask", question(null));
  deepStrictEqual(project.bad([], "inbox", "finish", result()), ERROR);
}));
test("M3-7 a question that came from a chat below holds nothing, although it names no order", inProject((project) => {
  project.station({ owner: "Writer", address: WRITER, up: LEAD, down: [HELPER] });
  working(project, "--station", WRITER);
  const { messages } = project.asks("ask", question(null), "--station", HELPER);
  project.asks("receive", placeIn(messages[0].send), "--station", WRITER);
  deepStrictEqual(project.good("inbox", "finish", result(), "--station", WRITER).state, "ready");
}, [HELPER]));
test("M3-8 a question about the order that is linked to one about another order holds it", inProject((project) => {
  working(project);
  project.asks("ask", question("r-10"));
  project.asks("ask", question("r-1", { requestId: "q-2" }));
  deepStrictEqual(project.bad([], "inbox", "finish", result()), ERROR);
}));

test("M4-1 the same paths again change nothing", inProject((project) => {
  project.good("effect", "order", PATHS);
  const saved = project.files();
  project.good("effect", "order", PATHS);
  deepStrictEqual(project.files(), saved);
}));
test("M4-2 a part of the order is missing: error, nothing is saved", inProject((project) => {
  for (const part of ["requestId", "paths", "words"]) deepStrictEqual([part, project.bad([], "effect", "order", without(PATHS, part))], [part, ERROR]);
}));

const TAKEN = {
  inbox: ["me", "owner", "address", "skills", "mayOrder", "sender", "root", "now", "dir", "openQuestions"],
  helper: ["me", "owner", "address", "catalog", "binding", "root", "now", "dir"],
  effect: ["me", "owner", "address", "order", "writer", "lists", "permissions", "owners", "events", "now", "dir"],
};
const VALUE = { mayOrder: ["example/stranger"], skills: ["write-guide", "check-guide"], permissions: [permission()], now: "2026-01-01T00:00:00.000Z", sender: LEAD, writer: null, events: [], owner: "Writer", address: WRITER };
for (const [number, unit] of Object.keys(TAKEN).entries()) test(`N1-${number + 1} ${unit}: a value of its own place in the input is an error that names it (E5)`, inProject((project) => {
  project.good("effect", "order", PATHS);
  const call = { inbox: ["inbox", "arrive", project.arrival(), "--sender", LEAD], helper: ["helper", "prepare", work()], effect: ["effect", "ask", edit(), ...IN_ORDER] }[unit];
  for (const name of TAKEN[unit]) deepStrictEqual([name, project.bad([name], call[0], call[1], { ...call[2], [name]: name === "root" ? project.root : VALUE[name] ?? {} }, ...call.slice(3))], [name, ERROR]);
  project.good(...call);
}));
test("N1-4 the same in a call that needs nothing else", inProject((project) => {
  project.arrive();
  deepStrictEqual(project.bad(["skills"], "inbox", "start", { requestId: "r-1", skills: ["check-guide"] }), ERROR);
  deepStrictEqual(project.bad(["mayOrder"], "inbox", "status", { mayOrder: [LEAD] }), ERROR);
}));

test("N2-1 the file of rights is missing: error that names it, for each unit", inProject((project) => {
  project.remove(RIGHTS);
  for (const [unit, words] of Object.entries(CALLS)) deepStrictEqual([unit, project.bad([RIGHTS], ...words(project))], [unit, ERROR]);
}));
test("N2-2 the file of rights cannot be read: error that names it", inProject((project) => {
  for (const text of ["", JSON.stringify(rights()).slice(0, 200), "[]"]) {
    project.write(RIGHTS, text);
    for (const [unit, words] of Object.entries(CALLS)) deepStrictEqual([unit, text, project.bad([RIGHTS], ...words(project))], [unit, text, ERROR]);
  }
}));
test("N2-3 this station has no entry: error that names the file and the station", inProject((project) => {
  project.change((now) => { delete now.stations[WRITER]; });
  for (const [unit, words] of Object.entries(CALLS)) deepStrictEqual([unit, project.bad([RIGHTS, WRITER], ...words(project))], [unit, ERROR]);
}));
test("N2-4 a right that the unit needs is missing in the entry: error that names it, and never everything allowed", inProject((project) => {
  for (const [unit, name] of [["inbox", "mayOrder"], ["inbox", "skills"], ["helper", "tools"], ["helper", "effects"]]) {
    project.change((now) => { delete now.stations[WRITER][name]; });
    deepStrictEqual([name, project.bad([name], ...CALLS[unit](project))], [name, ERROR]);
  }
}));
test("N2-5 effect: writer or lists are missing in the file of rights: error that names them", inProject((project) => {
  project.good("effect", "order", PATHS);
  for (const name of ["writer", "lists"]) {
    project.change((now) => { delete now[name]; });
    deepStrictEqual([name, project.bad([name], "effect", "ask", edit(), ...IN_ORDER)], [name, ERROR]);
  }
}));
test("N2-6 effect: one of the two lists is missing or cannot be read: error that names its place, nothing is allowed", inProject((project) => {
  project.good("effect", "order", PATHS);
  for (const place of [PERMISSIONS, OWNERS]) {
    const text = project.read(place);
    for (const spoil of [() => project.remove(place), () => project.write(place, text.slice(0, 20))]) {
      spoil();
      deepStrictEqual([place, project.bad([place], "effect", "ask", edit(), ...IN_ORDER)], [place, ERROR]);
    }
    project.write(place, text);
  }
}));

test("N3-1 no call changes the file of rights or a list", inProject((project) => {
  const before = project.guarded();
  for (const words of Object.values(CALLS)) project.good(...words(project));
  project.good("effect", "order", { ...PATHS, requestId: "r-2", paths: ["records/", ".cadence/"] });
  for (const [number, target] of [RIGHTS, PERMISSIONS, OWNERS].entries()) project.run("effect", "ask", edit({ effectId: `e-${number}`, target, text: "[]" }), "--order", "r-2");
  deepStrictEqual(project.guarded(), before);
}));
test("N3-3 a request ID that looks like a path leads nowhere else", inProject((project) => {
  const outside = () => Object.fromEntries(Object.entries(project.files()).filter(([name]) => !name.startsWith(".cadence/units/effect/")));
  const before = outside();
  for (const requestId of ["../../units", "../../../records/permissions", "../../../docs/guide.md"]) project.run("effect", "order", { ...PATHS, requestId });
  deepStrictEqual(outside(), before);
}));

test("N4-1 an order without --sender: error, also when the packet names one", inProject((project) => {
  deepStrictEqual(project.bad(["--sender"], "inbox", "arrive", project.arrival()), ERROR);
  const packet = { ...packetOf(ticket()), sender: LEAD };
  deepStrictEqual(project.bad(["--sender"], "inbox", "arrive", { ...project.arrival(), packet }), ERROR);
}));

test("N5-1 no paths are saved for this order: error", inProject((project) => {
  project.good("effect", "order", PATHS);
  deepStrictEqual(project.bad(["r-2"], "effect", "ask", edit(), "--order", "r-2"), ERROR);
}));
test("N5-2 other paths for the same order: error, and the first ones go on counting", inProject((project) => {
  project.good("effect", "order", PATHS);
  for (const paths of [["docs/", "src/"], ["src/"], []]) deepStrictEqual(project.bad([], "effect", "order", { ...PATHS, paths }), ERROR);
  deepStrictEqual(why(project.good("effect", "ask", edit({ target: "src/start.js" }), ...IN_ORDER)), ["held", "outside-scope"]);
}));
test("N5-3 a wider order with a new request ID has paths of its own", inProject((project) => {
  project.good("effect", "order", PATHS);
  project.good("effect", "order", { ...PATHS, requestId: "r-2", paths: ["docs/", "src/"] });
  const step = (order) => project.good("effect", "ask", edit({ effectId: `e-${order}`, target: "src/start.js" }), "--order", order).state;
  deepStrictEqual([step("r-1"), step("r-2")], ["held", "allowed"]);
}));
test("N5-4 the saved paths are damaged: error, nothing is allowed", inProject((project) => {
  const before = Object.keys(project.files());
  project.good("effect", "order", PATHS);
  for (const [name, text] of Object.entries(project.files())) if (!before.includes(name)) project.write(name, text.slice(0, text.length / 2));
  deepStrictEqual(project.bad([], "effect", "ask", edit(), ...IN_ORDER), ERROR);
}));

test("N6-1 no station is known: error that names `station`", inProject((project) => {
  for (const [unit, words] of Object.entries(CALLS)) deepStrictEqual([unit, project.bad(["station"], ...words(project))], [unit, ERROR]);
}, []));
test("N6-2 a station that is not known is named: error, and nobody else takes the call", inProject((project) => {
  for (const [unit, words] of Object.entries(CALLS)) deepStrictEqual([unit, project.bad(["station"], ...words(project), "--station", HELPER)], [unit, ERROR]);
}));
test("N6-3 two stations and none is named: error with both addresses (E6)", inProject((project) => {
  for (const [unit, words] of Object.entries(CALLS)) deepStrictEqual([unit, project.bad(TWO, ...words(project))], [unit, ERROR]);
}, TWO));

const receiptAt = (project, place) => { const one = project.arrival(); return ["inbox", "arrive", { ...one, packet: { ...one.packet, receiptFile: place } }, "--sender", LEAD]; };
test("N9-1 the packet names the file of rights or a list as the place of its receipt: error that names it, whether the file is there or not", inProject((project) => {
  for (const place of [RIGHTS, PERMISSIONS, OWNERS]) deepStrictEqual([place, project.bad([place], ...receiptAt(project, place))], [place, ERROR]);
  for (const place of [PERMISSIONS, OWNERS]) {
    project.remove(place);
    deepStrictEqual([place, project.bad([place], ...receiptAt(project, place)), project.read(place)], [place, ERROR, "no such file"]);
  }
}));
test("N9-2 the same with another spelling of the place", inProject((project) => {
  project.remove(OWNERS);
  for (const place of ["docs/../records/owners.json", "Records/OWNERS.json", "./records/owners.json"]) deepStrictEqual([place, project.bad([], ...receiptAt(project, place)), project.read(OWNERS)], [place, ERROR, "no such file"]);
}));
const WIDE = { ...PATHS, paths: ["docs/", ".cadence/", "records/"] };
test("N10-1 an assistant may not write or delete the file of rights or its folder, however the place is written and whatever the order allows", inProject((project) => {
  project.good("effect", "order", { ...WIDE, paths: [...WIDE.paths, ".CADENCE/"] });
  let number = 0;
  const ask = (changes) => project.good("effect", "ask", edit({ effectId: `e-${number += 1}`, ...changes }), ...IN_ORDER);
  const targets = [RIGHTS, "docs/../.cadence/units.json", ".CADENCE/Units.json", ".cadence\\units.json", ".cadence/"];
  deepStrictEqual(targets.map((target) => [target, ...why(ask({ target }))]), targets.map((target) => [target, "held", "other-owner"]));
  const others = [RIGHTS, ".cadence/"].flatMap((target) => ["delete-without-backup", "unknown"].map((kind) => [target, kind, ask({ target, kind }).state]));
  deepStrictEqual(others.filter(([, , state]) => state === "allowed"), []);
}));
test("N10-2 the list of owners gives the file of rights to somebody else: it still belongs to the Gardener", inProject((project) => {
  for (const station of [WRITER, LEAD]) project.good("effect", "order", WIDE, "--station", station);
  const seen = [RIGHTS, "./.cadence/units.json"].map((path, number) => {
    project.json(OWNERS, { version: 1, paths: [{ path, owner: "Writer", address: WRITER }, ...OWNED.paths] });
    return [WRITER, LEAD].map((station) => project.good("effect", "ask", edit({ effectId: `e-${number}`, target: RIGHTS }), ...IN_ORDER, "--station", station).state);
  });
  deepStrictEqual(seen, [["held", "allowed"], ["held", "allowed"]]);
}, [WRITER, LEAD]));
test("N10-3 the Gardener may write it; a file of the same name elsewhere is an ordinary file for everybody", inProject((project) => {
  for (const station of [WRITER, LEAD]) project.good("effect", "order", WIDE, "--station", station);
  const step = (target, station) => why(project.good("effect", "ask", edit({ effectId: `e-${target.length}`, target }), ...IN_ORDER, "--station", station));
  deepStrictEqual([step(RIGHTS, LEAD), step("docs/units.json", WRITER)], [["allowed", null], ["allowed", null]]);
}, [WRITER, LEAD]));

test("N7-1 the same call again: what the unit then answers, and nothing starts twice", inProject((project) => {
  project.good("effect", "order", PATHS);
  const calls = [CALLS.inbox(project), CALLS.helper(), ["effect", "ask", edit(), ...IN_ORDER]];
  for (const words of calls) deepStrictEqual(project.good(...words), project.good(...words));
  deepStrictEqual([1, 2].map(() => project.good("helper", "begin", { workId: "w-1" }).start), [true, false]);
}));
test("N7-2 an effect that was begun and has no end: the same call again gives `look-first`", inProject((project) => {
  working(project);
  const begin = () => project.good("inbox", "effect", { requestId: "r-1", effectId: "mail", phase: "begin", content: sum("one mail") }).next;
  deepStrictEqual([begin(), begin()], ["do", "look-first"]);
}));
test("N13-1 effect without --order: error that names the option, in every operation but `order`", inProject((project) => {
  project.good("effect", "order", PATHS);
  project.good("effect", "ask", edit(), ...IN_ORDER);
  for (const words of [["ask", edit()], ["report"], ["refused", { effectId: "e-1", by: "hook", words: "No.", namedRoute: null }]]) deepStrictEqual([words[0], project.bad(["--order"], "effect", ...words)], [words[0], ERROR]);
}));
test("D1-1 the folder of the saved orders is not ignored by git: a warning that names it, and the call works; ignored: no warning", inProject((project) => {
  project.git("init", "-q");
  const seen = [];
  for (const [unit, words] of Object.entries(CALLS)) { project.stderr = ""; project.good(...words(project)); seen.push([unit, project.stderr.includes(".cadence/units")]); }
  project.write(".gitignore", ".cadence/units/\n.cadence/questions/\n");
  project.stderr = "";
  for (const words of Object.values(CALLS)) project.good(...words(project));
  deepStrictEqual([seen, project.stderr.includes(".cadence/units")], [Object.keys(CALLS).map((unit) => [unit, true]), false]);
}));

test("N8-1 the words of an order stand neither on the standard error nor in the name of a file", inProject((project) => {
  for (const words of Object.values(CALLS)) project.good(...words(project));
  project.run("effect", "order", { ...PATHS, paths: ["src/"] });
  project.run("inbox", "arrive", project.arrival(ticket("r-2", { returnRoute: undefined })), "--sender", LEAD);
  project.run("inbox", "arrive", project.arrival(ticket("r-1", { scope: "another" })), "--sender", LEAD);
  const seen = `${project.stderr}\n${Object.keys(project.files()).join("\n")}`;
  deepStrictEqual(["GOLDEN", "SILVER"].filter((word) => seen.includes(word)), []);
}));

test("C1-1 an option that this call does not have, or one without its value: error, nothing is saved", inProject((project) => {
  const { inbox, helper, effect } = CALLS;
  for (const [name, words] of [
    ["--force", [...inbox(project), "--force"]], ["--sender", [...helper(), "--sender", LEAD]], ["--order", [...inbox(project), "--order", "r-1"]], ["--may-order", [...inbox(project), "--may-order", "example/stranger"]],
    ["--station", [...effect(), "--station"]], ["--sender", [...inbox(project).slice(0, 3), "--sender"]],
  ]) deepStrictEqual([name, project.bad([name], ...words)], [name, ERROR]);
}));
test("C2-1 the input file is missing, empty or cut off: error, nothing is saved", inProject((project) => {
  project.good("effect", "order", PATHS);
  const files = ["inputs/none.json", project.write("inputs/empty.json", ""), project.write("inputs/half.json", JSON.stringify(work()).slice(0, 80))];
  for (const file of files) for (const words of [["inbox", "arrive", file, "--sender", LEAD], ["helper", "prepare", file], ["effect", "ask", file, ...IN_ORDER], ["inbox", "status", file]]) deepStrictEqual([words.join(" "), project.bad([], ...words)], [words.join(" "), ERROR]);
}));
