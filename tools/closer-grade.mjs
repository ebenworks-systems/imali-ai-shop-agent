// Grades the files written by tools/closer-check.mjs with checks taken from the closer's own prompt (server/agent.js,
// closeDay). The checks were fixed before the first live run. No model is called.
//   node tools/closer-grade.mjs FILE [FILE ...]            one table row per file
//   node tools/closer-grade.mjs --sheet SEED FILE [FILE ...] prints the first 10 replies of each file shuffled, arm hidden, for a blind read

import { readFile } from "node:fs/promises";

const argv = process.argv.slice(2);
const sheet = argv[0] === "--sheet";
const seed = sheet ? Number(argv[1]) : 0;
const files = sheet ? argv.slice(2) : argv;

const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const MARKDOWN = /[*#`_]|^\s*(?:[-•]|\d+[.)])\s/m;
const EMOJI = /\p{Extended_Pictographic}/u;
const THINK = /<\/?think|reasoning:|^\s*thinking/im;
const EN_STOP = new Set("the a an and of to in for is are was were be been it this that on at as by with from or but not no your you i we they there their then than so if".split(" "));
const stopShare = (t) => {
  const w = t.toLowerCase().match(/[a-z']+/g) || [];
  return w.length ? w.filter((x) => EN_STOP.has(x)).length / w.length : 0;
};
const numbersOf = (t) => [...t.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", "")));

function grade(row, lang) {
  const reply = row.reply ?? "";
  const facts = row.facts ?? "";
  const allowed = new Set(numbersOf(facts));
  const lowStock = (facts.match(/"low_stock":\[(.*?)\]/)?.[1] ?? "").split('","').map((s) => s.replace(/["\[\]]/g, "").split(/[:,]/)[0].trim().toLowerCase()).filter(Boolean);
  const ungrounded = numbersOf(reply).filter((n) => !allowed.has(n) && !(Number.isInteger(n) && n <= 3));
  return {
    answered: !row.error && row.closerFinish === "stop" && Boolean(row.answeredBy) && row.answeredBy === row.armLabel,
    within120: words(reply) <= 120 && words(reply) > 0,
    plain: !MARKDOWN.test(reply) && !EMOJI.test(reply) && !THINK.test(reply),
    gap: /\b2(?:\.00?)?\b/.test(reply) && (lang === "sn" || /short|less|under|missing|below/i.test(reply)),
    grounded: ungrounded.length === 0,
    reorder: lowStock.some((s) => reply.toLowerCase().includes(s.split(" ")[0])),
    language: lang === "en" ? stopShare(reply) >= 0.2 : stopShare(reply) <= 0.12,
    _ungrounded: ungrounded,
    _words: words(reply),
  };
}
const q = (xs, f) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * f))];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

const loaded = [];
for (const f of files) {
  const d = JSON.parse(await readFile(f, "utf8"));
  for (const r of d.rows) r.armLabel = d.closer.label;
  loaded.push({ f, d });
}

if (sheet) {
  let state = seed || 1;
  const rnd = () => ((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const items = loaded.flatMap(({ d }) => d.rows.slice(0, 10).map((r) => ({ arm: d.arm, run: r.run, reply: r.reply })));
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  items.forEach((it, i) => console.log(`#${String(i + 1).padStart(2, "0")} ${it.reply}\n`));
  console.log("KEY (read only after grading)");
  items.forEach((it, i) => console.log(`#${String(i + 1).padStart(2, "0")} ${it.arm} run ${it.run}`));
  process.exit(0);
}

for (const { f, d } of loaded) {
  const gs = d.rows.map((r) => ({ r, g: grade(r, d.lang) }));
  const n = gs.length;
  const count = (k) => gs.filter(({ g }) => g[k]).length;
  const all = gs.filter(({ g }) => ["answered", "within120", "plain", "gap", "grounded", "reorder", "language"].every((k) => g[k])).length;
  const ok = gs.filter(({ r }) => !r.error && r.closerMs != null);
  console.log(`\n${f}\n  ${d.arm} / ${d.closer.id} / lang ${d.lang} / ${n} runs / ${d.when}`);
  console.log(`  answered by the closer, finished ${count("answered")}/${n}; ≤120 words ${count("within120")}/${n}; plain ${count("plain")}/${n}; states the $2 gap ${count("gap")}/${n}; figures grounded ${count("grounded")}/${n}; names a low-stock item ${count("reorder")}/${n}; right language ${count("language")}/${n}`);
  console.log(`  all seven checks ${all}/${n}; errors ${gs.filter(({ r }) => r.error).length}; words mean ${mean(gs.map(({ g }) => g._words)).toFixed(0)}`);
  console.log(`  closer call: median ${q(ok.map(({ r }) => r.closerMs), 0.5)} ms, p90 ${q(ok.map(({ r }) => r.closerMs), 0.9)} ms, tokens out mean ${mean(ok.map(({ r }) => r.closerTokensOut)).toFixed(0)}, cost mean $${mean(ok.map(({ r }) => r.closerCost)).toFixed(5)} at list`);
  for (const { r, g } of gs) {
    const failed = Object.entries(g).filter(([k, v]) => !k.startsWith("_") && !v).map(([k]) => k);
    if (failed.length) console.log(`  run ${r.run} fails ${failed.join(", ")}${g._ungrounded.length ? ` (figures not in the facts: ${g._ungrounded.join(", ")})` : ""}${r.error ? ` ERROR ${r.error}` : ""}`);
  }
}
