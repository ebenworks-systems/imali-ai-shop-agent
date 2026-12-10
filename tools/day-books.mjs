// Builds one demo day's books for tools/closer-check.mjs: the demo day's first eight messages (tools/eval-live.mjs
// --day), run once on Token Factory with the shipped models, every proposal confirmed. The result is written to a
// file and then frozen, so every arm of the closer comparison starts from the same records. Needs NEBIUS_API_KEY.
//   NEBIUS_API_KEY=... node tools/day-books.mjs --out FILE

import { readFile, writeFile } from "node:fs/promises";
import { runAgent } from "../server/agent.js";
import { createClient, modelsFromEnv, DEFAULT_BASE_URL } from "../server/nebius.js";
import { sampleBooks } from "../public/js/shop.js";
import { applyEntry, applyPrice, balances } from "../public/js/ledger.js";

const args = process.argv.slice(2);
const out = args[args.indexOf("--out") + 1];
if (!out || !process.env.NEBIUS_API_KEY) {
  console.error("Usage: NEBIUS_API_KEY=... node tools/day-books.mjs --out FILE");
  process.exit(2);
}
const STEPS = [
  { message: "Sold 3 bread and 2 cooking oil, cash" },
  { message: "Ndatengesa mazai tray 1 nemukaka 2, ndabhadharwa ne mobile money" },
  { message: "Mai Tendai took 2 sugar and a 10kg mealie meal on credit, she'll pay Friday" },
  { message: "Kudzai Wholesale just delivered this. I will pay them on Friday.", photo: "public/samples/invoice-kudzai-wholesale.jpg" },
  { message: "Paid $5 for electricity and $2 transport to town" },
  { message: "Baba Farai paid back his $4 in cash" },
];
const chat = createClient({ apiKey: process.env.NEBIUS_API_KEY, baseUrl: process.env.NEBIUS_BASE_URL || DEFAULT_BASE_URL });
const models = modelsFromEnv();
let books = sampleBooks("2026-10-23");
const history = [];
let minute = 0;
for (const step of STEPS) {
  const image = step.photo ? `data:image/jpeg;base64,${(await readFile(new URL(`../${step.photo}`, import.meta.url))).toString("base64")}` : undefined;
  const result = await runAgent({ chat, models, books, message: step.message, image, history: history.slice(-6), now: `2026-10-23T${String(9 + Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00.000Z` });
  minute += 20;
  for (const p of result.proposals) {
    if (p.entry) books = applyEntry(books, p.entry);
    else if (p.price) books = applyPrice(books, p.price);
  }
  history.push({ role: "user", content: step.message }, { role: "assistant", content: result.reply || "" });
  console.log(`${step.message.slice(0, 40).padEnd(42)} ${result.proposals.length} proposal(s)`);
}
const cash = balances(books).cash;
await writeFile(out, JSON.stringify({ books, history: history.slice(-6), cashCents: cash }, null, 2));
console.log(`books written to ${out}; expected cash ${(cash / 100).toFixed(2)}`);
