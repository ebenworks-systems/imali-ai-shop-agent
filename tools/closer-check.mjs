// Runs only the "close the day" step against Nebius Token Factory, many times, on one fixed set of books, and
// writes every reply with the facts the closer was given, so the replies can be graded offline (tools/closer-grade.mjs).
// One variable per arm: the closer model. Needs NEBIUS_API_KEY. Nothing is written into submission/.
//   NEBIUS_API_KEY=... node tools/closer-check.mjs --arm ultra|supervl --runs 20 [--lang en|sn] [--direct] --books FILE --out FILE
// --direct calls the closer's own function with the till count already given, so the router's choice (it sometimes
// answers a Shona closing message itself) does not hide the closer. Without it the whole path runs, router first.
// FILE for --books is the frozen day from tools/day-books.mjs (submission/model-migration-2026-12-11/day-books.json).
// Arm "ultra" is the closer in server/nebius.js before 11 December 2026; "supervl" is the analyst's model
// (nvidia/Nemotron-3.5-Super-VL, thinking on) in the closer's place. Temperature 0.2 as in production; Token Factory takes no seed.

import { readFile, writeFile } from "node:fs/promises";
import { closeDay, runAgent } from "../server/agent.js";
import { createClient, modelsFromEnv, DEFAULT_BASE_URL } from "../server/nebius.js";

const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
const arm = opt("--arm", "ultra");
const runs = Number(opt("--runs", 20));
const lang = opt("--lang", "en");
const direct = args.includes("--direct");
const out = opt("--out");
const booksFile = opt("--books");
if (!out || !booksFile) throw new Error("--out FILE and --books FILE are required");
if (!process.env.NEBIUS_API_KEY) {
  console.error("Set NEBIUS_API_KEY first.");
  process.exit(2);
}

const MESSAGES = {
  en: "Closing up now. I counted $47.30 in the till.",
  sn: "Ndavhara shop zvino. Ndaverenga $47.30 mu till.",
};
const ULTRA = { id: "nvidia/Nemotron-3-Ultra-550b-a55b", label: "Nemotron 3 Ultra", price: [1, 3], extra: {} };
const models = modelsFromEnv();
const closer = arm === "ultra" ? ULTRA : { ...models.analyst };
const armModels = { ...models, closer };

const frozen = JSON.parse(await readFile(booksFile, "utf8"));
const base = createClient({ apiKey: process.env.NEBIUS_API_KEY, baseUrl: process.env.NEBIUS_BASE_URL || DEFAULT_BASE_URL });
const rows = [];
for (let run = 1; run <= runs; run += 1) {
  const calls = [];
  const chat = async (req) => {
    const res = await base(req);
    calls.push({ purpose: req.purpose, modelId: req.model.id, finish: res.finish, user: req.messages.at(-1)?.content, trace: res.trace });
    return res;
  };
  let result;
  let error;
  const started = Date.now();
  try {
    if (direct) {
      const c = await closeDay({ chat, models: armModels, books: { ...structuredClone(frozen.books), now: "2026-10-23T12:00:00.000Z" }, counted: 47.3, ownerWords: MESSAGES[lang] });
      result = c.text ? { reply: c.text, answeredBy: armModels.closer.label, till: { expected: c.count.expected, counted: c.count.counted, diff: c.count.diff } } : { reply: null };
    } else {
      result = await runAgent({ chat, models: armModels, books: frozen.books, history: frozen.history, message: MESSAGES[lang], now: "2026-10-23T12:00:00.000Z" });
    }
  } catch (err) {
    error = err.message;
  }
  const closing = calls.find((c) => c.purpose === "closer");
  rows.push({
    arm,
    lang,
    run,
    ms: Date.now() - started,
    error,
    answeredBy: result?.answeredBy ?? null,
    till: result?.till ?? null,
    reply: result?.reply ?? null,
    closerModelId: closing?.modelId ?? null,
    closerFinish: closing?.finish ?? null,
    closerMs: closing?.trace.ms ?? null,
    closerTokensIn: closing?.trace.tokensIn ?? null,
    closerTokensOut: closing?.trace.tokensOut ?? null,
    closerCost: closing?.trace.cost ?? null,
    facts: closing?.user ?? null,
    totalCost: calls.reduce((a, c) => a + c.trace.cost, 0),
  });
  const r = rows.at(-1);
  console.log(`${arm} ${lang} run ${run}: ${r.error ? `ERROR ${r.error}` : `${r.answeredBy} ${r.closerMs} ms finish=${r.closerFinish} out=${r.closerTokensOut} $${(r.closerCost ?? 0).toFixed(5)}`}`);
}
await writeFile(out, JSON.stringify({ when: new Date().toISOString(), arm, lang, direct, runs, closer: { id: closer.id, label: closer.label, price: closer.price, extra: closer.extra }, message: MESSAGES[lang], rows }, null, 2));
console.log(`wrote ${out}; spent $${rows.reduce((a, r) => a + r.totalCost, 0).toFixed(4)} at list prices`);
