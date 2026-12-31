"use strict";
const assert = require("assert");
const C = require("./core.js");
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m + ` (${a} !== ${b})`); n++; };

// parseNames: lines, paths, dup, quoted
let r = C.parseNames("迎亲_IMG_1001.JPG\nD:\\客片\\仪式_IMG_2045.JPG\n迎亲_IMG_1001.JPG\n\"外景_IMG_3102.JPG\"");
eq(r.added.length, 3, "parse 3"); eq(r.dup, 1, "dup 1");
eq(r.added[1].name, "仪式_IMG_2045.JPG", "path stripped");
eq(r.added[0].scene, "迎亲", "scene"); eq(C.seqOf("IMG_2045.JPG"), 2045, "seq");
r = C.parseNames("A_001.JPG B_002.JPG C_003.JPG");
eq(r.added.length, 3, "space separated");
r = C.parseNames("", []); eq(r.added.length, 0, "empty");
r = C.parseNames("x_001.jpg", [{ name: "X_001.JPG" }]); eq(r.added.length, 0, "case dup"); eq(r.dup, 1, "case dup count");

// extraCost tiered
const meta = { title: "t", included: 30, extraPrice: 50, tierAt: 10, tierPrice: 35 };
eq(C.extraCost(meta, 0), 0, "cost0"); eq(C.extraCost(meta, 5), 250, "cost5");
eq(C.extraCost(meta, 10), 500, "cost10"); eq(C.extraCost(meta, 14), 500 + 140, "cost14 tier");
eq(C.extraCost({ extraPrice: 50, tierAt: 0, tierPrice: 35 }, 14), 700, "no tier");
eq(C.extraCost({ extraPrice: 33.333, tierAt: 0 }, 3), 100, "money round");

// summarize + confirm guard
const s0 = C.sample();
eq(s0.photos.length, 36, "sample 36");
let s = C.summarize(s0.meta, s0.photos);
ok(s.pick > 0 && s.undecided > 0, "sample mixed");
let chk = C.confirmCheck(s0.meta, s0.photos, { ackExtra: true });
ok(!chk.ok && chk.blockers.some(b => b.includes("未定")), "undecided blocks");
s0.photos.forEach(p => { if (p.status === "undecided") p.status = "reject"; });
chk = C.confirmCheck(s0.meta, s0.photos, { ackExtra: true });
s = C.summarize(s0.meta, s0.photos);
if (s.extra > 0) { ok(chk.ok, "ack extra passes"); ok(!C.confirmCheck(s0.meta, s0.photos, {}).ok, "no ack blocks"); }
else ok(chk.ok, "within quota passes");
chk = C.confirmCheck({ included: 1, extraPrice: 10 }, [], {});
ok(!chk.ok, "empty blocks");

// fingerprint stability + sensitivity
const fp1 = C.fingerprint(s0.meta, s0.photos);
eq(fp1, C.fingerprint(s0.meta, [...s0.photos].reverse()), "fp order independent");
ok(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(fp1), "fp format " + fp1);
const changed = s0.photos.map(p => ({ ...p }));
changed.find(p => p.status === "reject").status = "pick";
ok(C.fingerprint(s0.meta, changed) !== fp1, "fp changes on pick change");

// burst groups
const burst = [1001, 1002, 1003, 1010, 2001, 2002].map((q, i) => ({ id: "" + i, name: `仪式_IMG_${q}.JPG`, scene: "仪式", status: i < 3 ? "pick" : "reject", star: 0, note: "", cover: false }));
const bg = C.burstGroups(burst);
eq(bg.length, 1, "one burst"); eq(bg[0].picks, 3, "burst picks");

// exports + CSV injection
const evil = [{ id: "1", name: "=cmd.JPG", scene: "x", status: "pick", star: 5, note: "=1+1", cover: true }];
const csv = C.toCSV(meta, evil);
ok(csv.includes("'=cmd.JPG") && csv.includes("'=1+1"), "csv injection guard");
ok(C.lightroomList(evil) === "=cmd", "lr strips ext");
ok(C.retouchOrder(meta, evil, "ABCD-EFGH").includes("确认码 ABCD-EFGH"), "order fp");
ok(C.clientMessage(meta, evil, "ABCD-EFGH").includes("ABCD-EFGH"), "msg fp");

// sanitize hostile state
const san = C.sanitizeState({ meta: { title: "x".repeat(500), included: "abc", locked: "yes" }, photos: [{ name: "a_001.JPG", status: "hacked", star: 99, note: "n".repeat(500) }, { name: "A_001.JPG" }, null, { name: "" }] });
eq(san.photos.length, 1, "san dedupe/drop");
eq(san.photos[0].status, "undecided", "san status");
eq(san.photos[0].star, 5, "san star clamp");
ok(san.meta.title.length <= 80, "san title cap");
eq(C.sanitizeState(null).photos.length, 0, "san null");

// fuzz: random states, invariants
let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let round = 0; round < 500; round++) {
  const count = Math.floor(rnd() * 80);
  const photos = Array.from({ length: count }, (_, i) => ({
    id: "" + i, name: `场景${i % 4}_IMG_${1000 + i * (1 + Math.floor(rnd() * 3))}.JPG`, scene: "场景" + (i % 4),
    status: C.STATUSES[Math.floor(rnd() * 4)], star: Math.floor(rnd() * 6), note: rnd() > .7 ? "备注" : "", cover: rnd() > .9,
  }));
  const m = { title: "fuzz", included: Math.floor(rnd() * 40), extraPrice: Math.floor(rnd() * 100), tierAt: Math.floor(rnd() * 15), tierPrice: Math.floor(rnd() * 60) };
  const sm = C.summarize(m, photos);
  ok(sm.pick + sm.like + sm.reject + sm.undecided === sm.total, "fuzz counts");
  ok(sm.extra === Math.max(0, sm.pick - m.included), "fuzz extra");
  ok(sm.cost >= 0 && Number.isFinite(sm.cost), "fuzz cost");
  ok(sm.progress >= 0 && sm.progress <= 100, "fuzz progress");
  const ck = C.confirmCheck(m, photos, { ackExtra: rnd() > .5 });
  if (ck.ok) ok(sm.undecided === 0 && sm.pick > 0, "fuzz confirm invariant");
  ok(typeof C.fingerprint(m, photos) === "string", "fuzz fp");
  ok(C.toCSV(m, photos).split("\r\n").length === count + 1, "fuzz csv rows");
}
console.log(`ALL PASS ${n} assertions`);
