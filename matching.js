// ---------------------------------------------------------------
// MATCHING ALGORITHM
//
// 1. Score every possible pair of waiting people by how similar their
//    interests are (Jaccard similarity: shared / total different interests).
// 2. Take the best-scoring pair first, lock them in, then move on to the
//    best pair that doesn't use anyone already locked in ("greedy").
// 3. If there's an odd number of people, the leftover person keeps waiting.
//
// People they've been matched with before get a big penalty so a rematch
// (after the week is up) gives them someone new when possible.
// ---------------------------------------------------------------

function similarity(a, b) {
  const shared = a.interests.filter((i) => b.interests.includes(i));
  const total = new Set([...a.interests, ...b.interests]).size;
  return { score: total === 0 ? 0 : shared.length / total, shared };
}

function matchPool(waiting) {
  const candidates = [];
  for (let i = 0; i < waiting.length; i++) {
    for (let j = i + 1; j < waiting.length; j++) {
      const a = waiting[i];
      const b = waiting[j];
      const { score, shared } = similarity(a, b);
      const seenBefore = a.history.has(b.id) || b.history.has(a.id);
      candidates.push({
        a,
        b,
        score,
        shared,
        // rank = score, minus 1 if they've met before, plus a tiny random
        // nudge so ties don't always resolve the same way
        rank: score - (seenBefore ? 1 : 0) + Math.random() * 0.001,
      });
    }
  }
  candidates.sort((x, y) => y.rank - x.rank);

  const used = new Set();
  const matches = [];
  for (const c of candidates) {
    if (used.has(c.a.id) || used.has(c.b.id)) continue;
    matches.push(c);
    used.add(c.a.id);
    used.add(c.b.id);
  }
  const leftover = waiting.filter((u) => !used.has(u.id));
  return { matches, leftover };
}

module.exports = { matchPool, similarity };
