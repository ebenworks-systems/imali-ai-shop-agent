# Closer model migration, 11 December 2026

Nebius retires `nvidia/Nemotron-3-Ultra-550b-a55b` from Token Factory Serverless on 21 December 2026 and names
`nvidia/Nemotron-3.5-Super-VL` as the replacement (docs.tokenfactory.nebius.com/model-deprecations-december-2026,
read 11 December). Super VL already reads photos and answers the analyst's questions here. Its list price is $0.30 in
and $0.90 out per million tokens, against $1 and $3 for Ultra. Since 11 December `MODELS.closer` in `server/nebius.js`
is Super VL, with reasoning on, as it is for the analyst.

One variable per comparison: the model that closes the day. Everything else (router, prompt, books, temperature 0.2)
is the same, and Token Factory takes no seed, so the variation below is between repeated calls.

## The closer alone, 20 calls per arm

`tools/closer-check.mjs` runs the demo day's first six messages once to build the books (`tools/day-books.mjs`, frozen
in `day-books.json`, $47.30 counted against $49.30 expected), then asks the closer to close that same day 20 times.
`tools/closer-grade.mjs` applies seven checks taken from the closer's own prompt: the closer answered and finished;
at most 120 words; plain text with no markdown or emoji; the $2.00 gap is stated; every figure is in the facts it
was given; at least one low-stock item is named for the reorder; the reply is in the owner's language.

| Arm | English, router then closer | Shona, closer called directly |
| --- | --- | --- |
| Nemotron 3 Ultra | 20 of 20 pass all seven checks | 18 of 20 (one reply mostly in English, one without the gap) |
| Nemotron 3.5 Super VL | 20 of 20 | 20 of 20 |
| Median and 90th percentile of one closer call, Ultra then Super VL | 3.2 s and 3.7 s, then 4.1 s and 4.5 s | 3.6 s and 4.1 s, then 5.6 s and 7.0 s |
| Output tokens a call, Ultra then Super VL | 1,082 then 1,793 | 1,108 then 2,436 |
| Cost a call at list price, Ultra then Super VL | $0.0039 then $0.0018 | $0.0040 then $0.0024 |

The checks look at form, the stated gap, figures and language. They do not grade how good the reasons for the gap are,
and a fixed template would also pass them, so they show that Super VL does the job as Ultra did and nothing more.
The Shona column grades the language by the share of English function words; the Shona itself was not checked by a
Shona reader. Files: `closer-*-en.json`, `direct-*-sn.json`.

## The whole demo day, 3 runs per arm

`tools/eval-live.mjs --day --runs 3`, Tavily switched off in every arm, so the rate step ("paid in ZiG") fails in all of
them, as it did on 30 October.

| Arm | Steps passed per run, of 9 | Closing step |
| --- | --- | --- |
| Ultra (commit `ecdd3c4`, the default before this change) | 8, 6, 8 (7.33 ± 1.15) | 2 of 3: in run 2 the router's answer to the two-costs message also proposed two owner withdrawals, so the till read $5.00 over, not $2.00 short |
| Super VL by `NEBIUS_CLOSER_MODEL` (same code) | 8, 8, 8 (8.00 ± 0.00) | 3 of 3 |
| Super VL as the shipped default (this commit) | 8, 8, 8 (8.00 ± 0.00) | 3 of 3, 4.0 s median, $0.0018 a call |

With three runs the 8 against 7.33 is within the run-to-run spread; the claim is no regression, not an improvement. The
second arm's trace still labels the closer "Nemotron 3 Ultra" and prices it as Ultra, because the override changes the
id only; the third arm is priced and labelled correctly. Files: `day-ultra.json`, `day-supervl-override.json`,
`day-new-default.json` and their logs.

## Cost of this check

About $0.35 at list prices in all, on the account's free Token Factory credits.
