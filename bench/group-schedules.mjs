// Availability model only. No application processes, signatures, users,
// network connections or file I/O. Run with node bench/group-schedules.mjs.
// Assume verified contacts at hour zero, all three want to join, delivery
// succeeds and a visit lasts one hour. Each participant checks twice per day.
const horizon = 14 * 24;
const count = 1000;
// Direct meetings assume instant approval and enough time for multiple
// actions in one shared hour. For manual files each person checks their
// inbox once on each visit. These are contrasting scenarios, not a forecast.
const invariant = ok => { if (!ok) throw Error('Invalid consent transition'); };

function visits(plan, seed) {
  const slots = Array(horizon).fill(0);
  let state = seed;
  const hour = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state * 24 / 4294967296);
  };
  for (let d = 0; d < horizon; d += 24) {
    for (let person = 0; person < 3; person++) {
      let a = 0, b = 12;
      if (plan === 'separate') {
        a += person * 4;
        b += person * 4;
      } else if (plan === 'variable') {
        a = (d || person) ? hour() : 0;
        do { b = hour(); } while (a === b);
      }
      slots[d + a] |= (1 << person);
      slots[d + b] |= (1 << person);
    }
  }
  invariant(slots[0] & 1);
  return slots;
}

function run(slots, files) {
  // Per guest: 0 offer pending, 1 waiting to introduce, 2 intro sent,
  // 3 intro received, 4 roster sent, 5 join sent, 6 join received,
  // 7 final agreement sent, 8 open. Only the host sees both decisions.
  // Direct connections exchange all available records in one visit, even
  // if the organizer needs to switch between guests within the hour.
  const phase = [0, 0];
  let transfers = 0;
  for (const [time, present] of slots.entries()) {
    const host = present & 1;
    const before = phase.slice();
    for (let i = 0; i < 2; i++) {
      if (phase[i] === 8 || !(present & (2 << i)) || !(host || files)) continue;
      if (!files) phase[i] = Math.max(phase[i], 3);
      else if (phase[i] === 1 || phase[i] === 4) {
        phase[i]++;
        transfers++;
      } else if (phase[i] === 7) phase[i] = 8;
    }
    if (host && files) {
      // Only replies already sent before this visit have arrived.
      for (let i = 0; i < 2; i++) {
        if (before[i] === 2 || before[i] === 5) phase[i]++;
      }
      const allIntroduced = phase.every(n => n >= 3);
      const allJoined = phase.every(n => n >= 6);
      for (let i = 0; i < 2; i++) {
        if (phase[i] === 0 || (phase[i] === 3 && allIntroduced) || (phase[i] === 6 && allJoined)) {
          phase[i]++;
          transfers++;
        }
      }
    } else if (host && phase.every(n => n >= 3)) {
      // Both guests can now review the full roster. A guest present when
      // the last decision arrives immediately receives the final agreement.
      for (let i = 0; i < 2; i++) if ((present & (2 << i)) && phase[i] < 6) phase[i] = 6;
      if (phase.every(n => n >= 6)) {
        for (let i = 0; i < 2; i++) if (present & (2 << i)) phase[i] = 8;
      }
    }
    invariant(phase.every((n, i) => n >= before[i] && n <= 8));
    if (phase.some(n => n >= 4)) invariant(phase.every(n => n >= 3));
    if (phase.some(n => n >= 7)) invariant(phase.every(n => n >= 6));
    if (phase.every(n => n === 8)) {
      invariant(transfers === (files ? 10 : 0));
      return time;
    }
  }
  return null;
}

// Sequential files: give one guest the roster, then wait to include their
// decision in the other guest's roster. Only the first guest needs a final
// copy. The last guest still has to return their decision to the organizer.
// With a single inbox check, each arrival must be after the previous visit.
function sequential(slots, first) {
  const second = first === 2 ? 4 : 2;
  const next = (bit, time) => {
    if (time === null) return null;
    const result = slots.findIndex((mask, i) => i > time && (mask & bit));
    return result < 0 ? null : result;
  };
  const a = next(first, 0), b = next(second, 0);
  if (a === null || b === null) return null;
  const bothIntroduced = next(1, Math.max(a, b));
  const firstJoined = next(1, next(first, bothIntroduced));
  const bothJoined = next(1, next(second, firstJoined));
  return next(first, bothJoined);
}

const simultaneous = visits('same', 1);
const staggered = visits('separate', 1);
invariant(run(simultaneous, false) === 0);
invariant(run(simultaneous, true) === 60);
invariant(run(staggered, false) === null);
invariant(run(staggered, true) === 32);
invariant(sequential(simultaneous, 2) === 84);
invariant(sequential(staggered, 2) === 40);
invariant(sequential(staggered, 4) === 44);
invariant(sequential([1, 6, 1, 2, 1, 4, 1], 2) === null);
invariant(sequential([1, 6, 1, 2, 1, 4, 1, 2], 2) === 7);

const pairs = Array.from({length: count}, (_, i) => {
  const slots = visits('variable', (20260101 + Math.imul(i, 2654435761)) >>> 0);
  return [run(slots, false), run(slots, true), sequential(slots, 2), sequential(slots, 4)];
});
function summary(route) {
  const times = pairs.map(pair => pair[route]).filter(t => t !== null).sort((a, b) => a - b);
  const percentile = q => times[Math.ceil(times.length * q) - 1] ?? null;
  return {groups: count, completed: times.length, medianCompletedHours: percentile(.5),
    p90CompletedHours: percentile(.9)};
}
function compare(route) {
  const both = pairs.filter(row => row[1] !== null && row[route] !== null);
  return {...summary(route), comparedToParallel: {
    earlier: both.filter(row => row[route] < row[1]).length,
    same: both.filter(row => row[route] === row[1]).length,
    later: both.filter(row => row[route] > row[1]).length
  }};
}
console.log(JSON.stringify({days: horizon / 24, sameHours: [0, 60], separateHours: [null, 32],
  variable: {direct: summary(0), files: summary(1), sequentialAFirst: compare(2),
    sequentialBFirst: compare(3)}}, null, 2));
