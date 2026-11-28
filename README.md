[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/lusiana27/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/lusiana27/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed-01

A fast drop-in replacement for makefun-diff 1.0.0: `solve.js` answers every
case with byte-identical output to the reference, only faster. Entry for the
make.fun bounty [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
(referral: [j11vkafs](https://make.fun/?ref=j11vkafs)).

## How it works

- Lines are interned to small integer ids once (one shared `Map`), so the
  whole search and every equality test runs on `Int32Array` values instead
  of strings.
- The common prefix and suffix are trimmed on the ids, then a greedy Myers
  search runs over the middle with makefun-diff 1.0.0's exact rules: a
  deletion wins a tie, no edge diagonal is pruned, a move past either text's
  end is never a candidate, every run of equal lines is followed as far as it
  goes, and the first path to reach both ends is the script.
- The search keeps the furthest x reached on every diagonal for every `d`
  in one flat `Int32Array`, so the script is recovered afterwards by walking
  the stored table backwards — no per-path objects, no linked lists.
- The patch is rendered from the runs with a single array join.

`main.ts` is the driver: it reads every case from `/input/cases.json`,
answers each one alone with `run`, and writes `/output/answers.json`.
It switches V8's incremental marking off before importing `solve.js`,
the same flag the house baseline is timed with.

## Results (practice set, local machine)

- All 4 practice cases byte-identical to the reference
  (`practice/reference/expected.json`).
- 555 differential fuzz pairs against the reference — 0 mismatches. The
  pairs cover empty texts, identical texts, one-sided empty inputs, a
  missing final newline on either side, CRLF lines, `\r` inside lines,
  blank and repeated lines, single-line texts, block moves, doubled lines,
  and full-size 20k–30k-line cases with 1,200–2,000 changed lines.
- About 1.6x faster than the house baseline on the same machine
  (median of 9 interleaved timed rounds: ~1,055 ms vs ~1,697 ms per set
  of 4 cases). Local numbers never compare with board numbers — only the
  ratio against the baseline measured beside it is the signal.

## Verify locally

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

The entry is dependency-free, makes no network calls, keeps no cache
between cases (every case is answered on its own), and is deterministic:
two runs on the same set write byte-identical answers.

## Files

- `solve.js` — the fast implementation (`run(input)` returns the patch as
  one JSON string).
- `main.ts` — the driver.
- `LICENSE` — MIT.
