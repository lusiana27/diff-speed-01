// Fast drop-in for makefun-diff 1.0.0.
//
// Idea: lines are interned to small integer ids once (a Map from the line
// string to an id), so the whole Myers search and every equality test runs on
// Int32Array values instead of strings. The common prefix and suffix are
// trimmed on the ids, then a greedy Myers search runs over the middle with
// the exact tie-breaks of makefun-diff 1.0.0 (a deletion wins a tie, no edge
// diagonal is pruned, a move past either text's end is never a candidate,
// every run of equal lines is followed as far as it goes, and the first path
// to reach both ends is the script). The search keeps the furthest x reached
// on every diagonal for every d in one flat Int32Array, so the script is
// recovered afterwards by walking the stored table backwards. The patch is
// then rendered from the runs with a single array join.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

/** Split a text into lines: cut after every "\n"; a last line without one is a line too. */
function splitLines(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  let count = 0;
  for (let i = 0; i < parts.length - 1; i++) lines[count++] = parts[i] + '\n';
  if (parts[parts.length - 1] !== '') lines[count++] = parts[parts.length - 1];
  lines.length = count;
  return lines;
}

/**
 * The edit runs of the middle slices a[0..n) into b[0..m), as [kind, count]
 * pairs in order, following makefun-diff's greedy Myers search exactly.
 * Returns null when both slices are empty (no runs at all).
 */
function myersRuns(a, b, n, m) {
  // Row d of the table starts at flat index d*d and holds 2d+1 entries,
  // entry k at d*d + (k + d); an entry is the furthest old-lines count x
  // reached on that diagonal after following the snake, or -1 for no path.
  let cap = 1024 * 1024; // ints; grows by doubling
  let table = new Int32Array(cap);
  const need = (d) => {
    const end = d * d + 2 * d + 1;
    if (end <= cap) return;
    let next = cap;
    while (next < end) next *= 2;
    const grown = new Int32Array(next);
    grown.set(table);
    table = grown;
    cap = next;
  };

  let finalD = -1;
  let finalK = 0;

  // d = 0: the snake from the very start.
  need(0);
  {
    let x = 0;
    let y = 0;
    while (x < n && y < m && a[x] === b[y]) { x++; y++; }
    table[0] = x;
    if (x >= n && y >= m) { finalD = 0; finalK = 0; }
  }

  for (let d = 1; finalD < 0 && d <= n + m; d++) {
    need(d);
    const base = d * d;
    const prev = (d - 1) * (d - 1);
    // j = k + d runs over 0, 2, ..., 2d; the deletion candidate reads the
    // previous row at j - 2, the insertion candidate at j.
    for (let j = 0; j <= 2 * d; j += 2) {
      const k = j - d;
      const idx = base + j;
      let delX = -1;
      if (j >= 2) {
        const px = table[prev + j - 2];
        if (px >= 0 && px + 1 <= n) delX = px + 1;
      }
      let insX = -1;
      if (j <= 2 * d - 2) {
        const px = table[prev + j];
        if (px >= 0 && px - k <= m) insX = px;
      }
      if (delX < 0 && insX < 0) { table[idx] = -1; continue; }
      // Deletion wins a tie, exactly like the reference.
      let x = delX >= insX ? delX : insX;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      table[idx] = x;
      if (x >= n && y >= m) { finalD = d; finalK = k; break; }
    }
  }
  if (finalD < 0) throw new Error('diff: the search ended without reaching both ends');

  // The first k (ascending) at the final d that reaches both ends.
  if (finalD > 0) {
    const base = finalD * finalD;
    for (let k = -finalD; k <= finalD; k += 2) {
      const x = table[base + (k + finalD)];
      if (x === n && x - k === m) { finalK = k; break; }
    }
  }

  // Walk the table backwards, collecting [kind, count] in reverse order.
  const rev = [];
  let d = finalD;
  let k = finalK;
  let x = n;
  let y = m;
  while (d > 0) {
    const prev = (d - 1) * (d - 1);
    let delX = -1;
    if (k > -d) {
      const px = table[prev + (k + d - 2)];
      if (px >= 0 && px + 1 <= n) delX = px + 1;
    }
    let insX = -1;
    if (k < d) {
      const px = table[prev + (k + d)];
      if (px >= 0 && px - k <= m) insX = px;
    }
    if (delX >= insX) {
      // A deletion: the path came from diagonal k-1, then the snake.
      const px = table[prev + (k + d - 2)];
      const py = px - (k - 1);
      const kept = x - (px + 1);
      if (kept > 0) rev.push([KEEP, kept]);
      rev.push([DELETE, 1]);
      x = px;
      y = py;
      k = k - 1;
    } else {
      // An insertion: the path came from diagonal k+1, then the snake.
      const px = table[prev + (k + d)];
      const py = px - (k + 1);
      const kept = x - px;
      if (kept > 0) rev.push([KEEP, kept]);
      rev.push([INSERT, 1]);
      x = px;
      y = py;
      k = k + 1;
    }
    d--;
  }
  if (x > 0) rev.push([KEEP, x]);

  // Reverse into chronological order, merging neighbours of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const [kind, count] = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = splitLines(input.old);
  const b = splitLines(input.new);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const midN = n - prefix - suffix;
  const midM = m - prefix - suffix;

  // Intern the middle lines to integer ids (one shared dictionary).
  const ids = new Map();
  let nextId = 1;
  const ai = new Int32Array(midN);
  for (let i = 0; i < midN; i++) {
    const s = a[prefix + i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    ai[i] = id;
  }
  const bi = new Int32Array(midM);
  for (let i = 0; i < midM; i++) {
    const s = b[prefix + i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    bi[i] = id;
  }

  const midRuns = (midN === 0 && midM === 0) ? [] : myersRuns(ai, bi, midN, midM);

  // The full runs: prefix kept, the middle script, suffix kept.
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (const r of midRuns) runs.push(r);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: stretches of deletions and insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) { o += count; p += count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) { c.dels += count; o += count; deleted += count; }
    else { c.ins += count; p += count; inserted += count; }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) pushLine(out, '=', a[at], at === n - 1);
      for (let i = 0; i < c.dels; i++) pushLine(out, '-', a[c.o + i], c.o + i === n - 1);
      for (let i = 0; i < c.ins; i++) pushLine(out, '+', b[c.p + i], c.p + i === m - 1);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushLine(out, '=', a[at], at === n - 1);
  }
  return out.join('');
}

/** One patch line: the op, the line itself, and "%" on its own line when the line had no newline. */
function pushLine(out, op, line, isLast) {
  if (!isLast || line.charCodeAt(line.length - 1) === 10) {
    out.push(op, line);
  } else {
    out.push(op, line, '\n%\n');
  }
}
