// Run with Node 24: node reachability.mjs
// Abstract live rendezvous for a pair that already knows each other.
// One helper at most per path. No packets, stored messages or multi-hop search.
import assert from 'node:assert/strict';

export function availability(a, b, peers, {direct = false, metElsewhere = false} = {}) {
  const none = {meeting: 'none', path: 'none'};
  if (!a.online || !b.online) return none;

  // Each endpoint must know where to ask and be able to reach the same
  // volunteer. Reachability here is two-way and supplied by the scenario.
  const canUse = (person, id) => person.knows.includes(id) && person.reaches.includes(id);
  const shared = peers.filter(h => h.online && canUse(a, h.id) && canUse(b, h.id));
  const canMeet = a.ask && b.ask && shared.some(h => h.offersMeeting);
  if (!metElsewhere && !canMeet) return none;
  const meeting = metElsewhere ? 'elsewhere' : 'helper';

  // Finding each other grants no authority to exchange posts. A possible
  // path is not proof a message was sent, saved or read.
  if (!a.approve || !b.approve) return {meeting, path: 'none'};
  if (direct) return {meeting, path: 'direct'};
  const via = a.allowRelay && b.allowRelay &&
    shared.some(h => h.offersRelay && (metElsewhere || h.offersMeeting));
  return {meeting, path: via ? 'relay' : 'none'};
}

function run() {
  const ids = [0, 1, 2];
  const user = {online: true, knows: ids, reaches: ids, ask: true, approve: true, allowRelay: true};
  const peers = ids.map(id => ({id, online: true, offersMeeting: true, offersRelay: true}));
  const [h] = peers;
  const check = (name, a, b, available, options, meeting, path) => {
    const result = availability({...user, ...a}, {...user, ...b}, available, options);
    assert.deepEqual(result, {meeting, path}, name);
    console.log(name, ' | ', result.meeting, ' | ', result.path);
  };

  console.log('Scenario | Meeting route | Permitted live path');
  check('No helpers', {}, {}, [], {}, 'none', 'none');
  check('Independent introduction', {}, {}, [], {direct:true, metElsewhere:true}, 'elsewhere', 'direct');
  check('Already met but no route', {}, {}, [], {metElsewhere:true}, 'elsewhere', 'none');
  check('All active but unknown', {knows:[]}, {}, peers, {}, 'none', 'none');
  check('Different helpers known', {knows:[0]}, {knows:[1]}, peers, {}, 'none', 'none');
  check('No shared reach', {reaches:[0]}, {reaches:[1]}, peers, {}, 'none', 'none');
  check('One cannot meet now', {}, {online:false}, peers, {direct:true}, 'none', 'none');
  check('No permission to ask', {ask:false}, {}, peers, {}, 'none', 'none');
  check('No session approval', {}, {approve:false}, peers, {direct:true}, 'helper', 'none');
  check('No relay permission', {allowRelay:false}, {}, peers, {}, 'helper', 'none');
  check('Volunteer declines', {}, {}, [{...h, offersMeeting:false, offersRelay:false}], {}, 'none', 'none');
  check('Meeting only, direct blocked', {}, {}, [{...h, offersRelay:false}], {}, 'helper', 'none');
  check('Meeting only, direct works', {}, {}, [{...h, offersRelay:false}], {direct:true}, 'helper', 'direct');
  check('One shared relay, direct blocked', {}, {}, [h], {}, 'helper', 'relay');
  check('Both routes work', {}, {}, [h], {direct:true}, 'helper', 'direct');

  // Exact enumeration, no random samples. Each helper can be up or down.
  // An optional shared outage also takes every helper at that site down.
  // Both endpoints are online and willing. Direct traffic is blocked.
  console.log('\nToy availability states, not measured probabilities');
  console.log('Scenario | Meetings / states | Permitted relay paths / states');
  function states(name, helpers, sites, expectedMeetings, expectedPaths) {
    const count = new Set(sites).size;
    const total = 2 ** (helpers.length + count);
    let meetings = 0, paths = 0;
    for (let mask = 0; mask < total; ++mask) {
      const up = bit => Boolean(mask & (1 << bit));
      const now = helpers.map((peer, i) => ({
        ...peer, online: up(i) && (!count || up(helpers.length + sites[i]))
      }));
      const result = availability(user, user, now);
      if (result.meeting !== 'none') meetings++;
      if (result.path === 'relay') paths++;
    }
    assert.deepEqual([meetings, paths], [expectedMeetings, expectedPaths], name);
    console.log(name, '|', meetings + '/' + total, '|', paths + '/' + total);
  }
  states('One helper', [h], [], 1, 1);
  states('Three helpers, only one relays',
    peers.map(p => ({...p, offersRelay:p.id === 0})), [], 7, 4);
  states('Three independent helpers', peers, [], 7, 7);
  states('Three helpers sharing one site', peers, [0, 0, 0], 7, 7);
  states('Three helpers at separate sites', peers, [0, 1, 2], 37, 37);

  // Repeated joins, departures and a helper change. Each step is a new
  // opportunity, with no assumption that earlier approval stays valid.
  const schedule = [
    [true, false, [0]], [false, true, [0]], [true, true, []],
    [true, true, [0]], [true, true, []], [true, true, [1]]
  ];
  const paths = schedule.map(([a, b, active]) =>
    availability({...user, online:a}, {...user, online:b}, peers.filter(p => active.includes(p.id))).path);
  assert.deepEqual(paths, ['none', 'none', 'none', 'relay', 'none', 'relay']);
  console.log('PASS nonoverlapping visits, lost helper and return through a different helper');
}

if (import.meta.main) run();
