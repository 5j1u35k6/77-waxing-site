// Controlled fixtures only: no live identities, bookings, settings or writes.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = path.resolve(process.env.PUBLIC_BUG_TEST_ROOT || path.join(__dirname, '..'));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function part(file, start, end) {
  const source = read(file), a = source.indexOf(start), b = end ? source.indexOf(end, a + start.length) : source.length;
  assert.ok(a >= 0 && b > a, file + ': extraction boundaries');
  return source.slice(a, b);
}
const silent = { error() {}, warn() {}, log() {} };
function context(code, values = {}) {
  const state = vm.createContext({ console: silent, Promise, Map, Set, Date, Intl, URL, URLSearchParams, Error, setTimeout, clearTimeout, ...values });
  vm.runInContext(code, state); return state;
}
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const snapshot = value => ({ exists: () => value != null, data: () => value });
const { bookingWindow, bookingWindowText, lastBookableDate } = context(read('assets/booking-window.js').replace(/^export /gm, '') + ';Object.assign(this,{bookingWindow,bookingWindowText,lastBookableDate});');
const escaped = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tests = [];
const test = (name, run) => tests.push({ name, run });

test('Booking mounts once while catalog is pending and retries only when requested', async () => {
  const code = part('assets/booking-core.js', 'async function mount(root) {', '  const earliestDate =') + '\n}';
  let calls = 0, writes = 0; const pending = deferred(), retry = {};
  const node = { isConnected: true, dataset: {}, querySelector: () => retry, set innerHTML(value) { writes++; } };
  const state = context(code, { firebaseConfigured: true, dynamicCatalog: () => { calls++; return pending.promise; }, splitFullHalf: catalog => catalog, bookingMarkup: () => 'fixture' });
  const first = state.mount(node), duplicate = state.mount(node);
  assert.equal(calls, 1); pending.resolve([]); await Promise.all([first, duplicate]); assert.equal(writes, 1);
  const disconnected = { isConnected: false, dataset: {}, set innerHTML(value) { throw Error('Detached booking rewritten'); } };
  await state.mount(disconnected);
  delete node.dataset.bookingV3Mounted; state.dynamicCatalog = async () => { calls++; throw Error('offline'); };
  await state.mount(node); const failedCalls = calls; await state.mount(node); assert.equal(calls, failedCalls, 'DOM observation must not repeatedly retry a failed read');
  assert.equal(typeof retry.onclick, 'function'); state.dynamicCatalog = async () => { calls++; return []; }; retry.onclick(); await tick(); assert.equal(calls, failedCalls + 1);
});

test('Latest availability request wins and old slots cannot be selected while reading', async () => {
  const reads = new Map(), sync = { textContent: '', classList: { add() {}, remove() {} } }; let cleared = 0;
  const state = context('let selectedItem={},availability={},availabilityRequest=0,anchorDate="2026-11-01",prefetchedLocks=null;'
    + part('assets/booking-core.js', '  async function refreshAvailability()', '\n  root.querySelector("[data-month-prev]")')
    + ';this.setAnchor=value=>{anchorDate=value};this.getAvailability=()=>availability;', {
    root: { isConnected: true, querySelector: selector => selector === '[data-dayrail]' ? { replaceChildren() { cleared++; } } : sync },
    loadLocks: date => { const pending = deferred(); reads.set(date, pending); return pending.promise; }, drawCalendar() {}, drawRail() {}, shortDate: date => ({ label: date }),
  });
  const first = state.refreshAvailability(); state.setAnchor('2026-11-08'); const latest = state.refreshAvailability();
  const data = date => ({ windowDates: Array(7).fill(date), locksByDate: new Map() });
  reads.get('2026-11-08').resolve(data('2026-11-08')); await latest;
  reads.get('2026-11-01').resolve(data('2026-11-01')); await first;
  assert.equal(state.getAvailability().windowDates[0], '2026-11-08');
  assert.equal(cleared, 2);
});

const slotRules = context(read('assets/slot-overlap.js').replace(/^export /gm, '') + part('assets/booking-core.js', 'const endsSameDay =', '\nasync function loadLocks').replace(/timeMinutes/g, 'minutesOf') + ';Object.assign(this,{closedFor,extraTimesOf,nearbyLockTimes,endsSameDay});');
function bookingTransaction(general = {}, manual = {}, locks = {}, overrides = {}) {
  const writes = [], reads = [];
  const state = context(part('assets/booking-core.js', '      const writeBooking = async', '\n      const attempts = ') + ';this.writeBooking=writeBooking;', {
    db: {}, user: { uid: 'fixture-member' }, name: '虛構測試', phone: { local: '0900000000', international: '+886900000000', country: { name: 'Taiwan', dial: '+886' } }, lineId: '', gender: 'male', birthday: '2000-01-02', note: '', compatibilityNote: '', firstVisit: true, bookingExtras: { customerPregnancy: 'yes', customerLastPeriodDate: null }, extrasNote: '[懷孕] 懷孕中', healthNote: '[懷孕週數] 12 週', ...overrides,
    bookedServiceName: '熱蠟｜測試', selectedCategory: { name: '熱蠟' }, bookedItem: { name: '測試', durationMinutes: 90, blockMinutes: 90 }, selectedItem: { name: '測試', durationMinutes: 90, blockMinutes: 90 },
    bookedDate: '2026-10-27', selectedDate: '2026-10-27', bookedTime: '20:00', selectedTime: '20:00', lockTimes: ['20:00', '20:30', '21:00'], lockIds: ['d_2000', 'd_2030', 'd_2100'], lockRefs: ['2000', '2030', '2100'].map(id => ({ collection: 'availabilityLocks', id })), bookingRef: { collection: 'bookings', id: 'fixture' },
    doc: (_db, collection, id) => ({ collection, id }), serverTimestamp: () => 1, taipeiToday: () => '2026-10-26', lastBookableDate, ...slotRules, dayLockTimes: Object.values(locks).map(lock => lock.time).filter(Boolean), lockId: (_date, time) => time.replace(':', ''), sameDayTooSoon: (date, time) => date === '2026-10-26' && time < '21:00',
    runTransaction: async (_db, operation) => operation({
      get: async ref => { assert.equal(writes.length, 0, 'All reads must precede writes'); reads.push(ref); return snapshot(ref.collection === 'settings' ? ref.id === 'general' ? general : manual : locks[ref.id]); },
      set: (ref, data) => writes.push({ ref, data }),
    }),
  });
  return { state, writes, reads };
}

test('Booking transaction rechecks closure, manual overlap, date and opening-time limits', async () => {
  for (const [settings, manual, message] of [
    [{ bookingEnabled: false }, {}, /BOOKING_CLOSED/],
    [{}, { blockedTimes: ['20:30'] }, /SLOT_CONFLICT/],
    [{ bookingEndTime: '19:30' }, {}, /SLOT_CONFLICT/],
  ]) {
    const state = bookingTransaction(settings, manual); await assert.rejects(state.state.writeBooking(true), message); assert.equal(state.writes.length, 0);
  }
  const held = bookingTransaction({}, {}, { '2030': { state: 'held' } }); await assert.rejects(held.state.writeBooking(true), /SLOT_CONFLICT/); assert.equal(held.writes.length, 0);
  const past = bookingTransaction(); past.state.bookedDate = past.state.selectedDate = '2026-10-25'; await assert.rejects(past.state.writeBooking(true), /SLOT_CONFLICT/);
  const tooSoon = bookingTransaction(); tooSoon.state.bookedDate = '2026-10-26'; await assert.rejects(tooSoon.state.writeBooking(true), /SLOT_CONFLICT/, 'same-day slots within the lead time are refused');
  const sameDay = bookingTransaction(); sameDay.state.bookedDate = '2026-10-26'; sameDay.state.sameDayTooSoon = () => false; await sameDay.state.writeBooking(true); assert.equal(sameDay.writes[0].data.preferredDate, '2026-10-26');
  // 10/26 已過 25 號：11 月整個月可約，12 月還不行；舊的 maxAdvanceDays 設定不再有作用。
  const nextMonth = bookingTransaction({ maxAdvanceDays: 1 }); nextMonth.state.bookedDate = '2026-11-30'; await nextMonth.state.writeBooking(true); assert.equal(nextMonth.writes[0].data.preferredDate, '2026-11-30');
  const future = bookingTransaction(); future.state.bookedDate = '2026-12-01'; await assert.rejects(future.state.writeBooking(true), /SLOT_CONFLICT/);
  const before25 = bookingTransaction(); before25.state.taipeiToday = () => '2026-10-24'; before25.state.bookedDate = '2026-11-01'; await assert.rejects(before25.state.writeBooking(true), /SLOT_CONFLICT/);
  const valid = bookingTransaction({}, { blockedTimes: ['19:30', '21:30'] }); await valid.state.writeBooking(true);
  assert.equal(valid.reads.length, 5); assert.equal(valid.writes.length, 4);
  assert.equal(valid.writes[0].data.customerBirthday, '2000-01-02'); assert.equal(valid.writes[0].data.customerPhoneInternational, '+886900000000');
  const compatible = bookingTransaction(); await compatible.state.writeBooking(false); assert.equal('customerPhoneInternational' in compatible.writes[0].data, false);
  assert.equal(valid.writes[0].data.customerPregnancy, 'yes'); assert.equal(valid.writes[0].data.note, '[懷孕週數] 12 週');
  const longNote = bookingTransaction({}, {}, {}, { note: '長'.repeat(1200) }); await longNote.state.writeBooking(true);
  assert.equal(longNote.writes[0].data.note.length, 1000); assert.match(longNote.writes[0].data.note, /\n\[懷孕週數\] 12 週$/, 'A long customer note never drops the health answers');
  assert.equal('customerPregnancy' in compatible.writes[0].data, false); assert.match(compatible.writes[0].data.note, /\[懷孕\] 懷孕中\n\[懷孕週數\] 12 週/);
  const oldRules = bookingTransaction(); await oldRules.state.writeBooking(true, false);
  assert.equal(oldRules.writes[0].data.customerPhoneInternational, '+886900000000'); assert.equal('customerPregnancy' in oldRules.writes[0].data, false); assert.match(oldRules.writes[0].data.note, /\[懷孕\] 懷孕中/);
  assert.equal('customerEmail' in valid.writes[0].data, false, 'Bookings no longer collect Email');
});

test('Special slots open one day beyond the opening hours but still respect locks and midnight', async () => {
  const early = { bookingEndTime: '19:30' }, special = { extraTimes: ['20:00'] };
  const open = bookingTransaction(early, special); await open.state.writeBooking(true); assert.equal(open.writes[0].data.preferredTime, '20:00');
  for (const [manual, locks] of [[{ extraTimes: ['21:00'] }, {}], [{ ...special, blockedTimes: ['20:30'] }, {}], [special, { '2030': { state: 'held' } }]]) {
    const refused = bookingTransaction(early, manual, locks); await assert.rejects(refused.state.writeBooking(true), /SLOT_CONFLICT/); assert.equal(refused.writes.length, 0);
  }
  const midnight = bookingTransaction({}, { extraTimes: ['23:00'] }); midnight.state.bookedTime = '23:00'; await assert.rejects(midnight.state.writeBooking(true), /SLOT_CONFLICT/);
  assert.deepEqual([...slotRules.extraTimesOf({ extraTimes: ['06:30', '14:15', '24:00', '7:00', 'x', null] })], ['06:30', '14:15']);
});

test('Typed special slots off the half hour never double-book with neighbours', async () => {
  const typed = (manual, locks) => { const b = bookingTransaction({ bookingEndTime: '18:00' }, manual, locks); Object.assign(b.state, { bookedTime: '19:45', lockTimes: ['19:45', '20:15'] }); b.state.lockRefs = ['1945', '2015'].map(id => ({ collection: 'availabilityLocks', id })); return b; };
  const open = typed({ extraTimes: ['19:45'] }, {}); await open.state.writeBooking(true); assert.equal(open.writes[0].data.preferredTime, '19:45');
  for (const time of ['19:30', '20:00', '20:30']) await assert.rejects(typed({ extraTimes: ['19:45'] }, { [time.replace(':', '')]: { time } }).state.writeBooking(true), /SLOT_CONFLICT/, time);
  const after = typed({ extraTimes: ['19:45'] }, { 2045: { time: '20:45' }, 1915: { time: '19:15' } }); await after.state.writeBooking(true); assert.ok(after.writes.length);
  // 一般 20:00 的預約：撞到 19:45 的鎖（特殊時段已移除也一樣），20:00–21:30 之外的不擋。
  for (const manual of [{ extraTimes: ['19:45'] }, {}]) await assert.rejects(bookingTransaction({}, manual, { 1945: { time: '19:45' } }).state.writeBooking(true), /SLOT_CONFLICT/);
  await bookingTransaction({}, {}, { 1915: { time: '19:15' }, 2130: { time: '21:30' } }).state.writeBooking(true);
  // 剛好在交易途中出現的鎖：靠當天的特殊時段得知要核對 19:45。
  await assert.rejects(bookingTransaction({}, { extraTimes: ['19:45'] }, { 1945: {} }).state.writeBooking(true), /SLOT_CONFLICT/);
  const closed = (blocked, start, locks) => slotRules.closedFor(new Set(blocked), start, locks);
  assert.equal(closed(['19:45'], '19:45', ['19:45', '20:15']), true); assert.equal(closed(['19:45'], '20:00', ['20:00', '20:30']), false);
  assert.equal(closed(['19:30'], '19:45', ['19:45', '20:15']), false); assert.equal(closed(['19:30', '20:00'], '19:45', ['19:45']), false); assert.equal(closed(['20:30'], '19:45', ['19:45', '20:15']), true); assert.equal(closed(['20:30'], '20:00', ['20:00', '20:30']), true); assert.equal(closed(['19:30'], '20:00', ['20:00']), false);
});

test('Submission persists the clicked selection even if the UI changes during the transaction', async () => {
  const valid = bookingTransaction(); valid.state.selectedDate = '2026-11-10'; valid.state.selectedTime = '09:00'; valid.state.selectedItem = { name: '其他服務', durationMinutes: 30, blockMinutes: 30 };
  await valid.state.writeBooking(true);
  assert.equal(valid.writes[0].data.preferredDate, '2026-10-27'); assert.equal(valid.writes[0].data.preferredTime, '20:00'); assert.equal(valid.writes[0].data.durationMinutes, 90);
  assert.equal(valid.writes[1].data.date, '2026-10-27');
});

test('Every 25th opens the whole next month, across short months and year end', () => {
  for (const [today, last, open] of [
    ['2026-12-24', '2026-12-31', '2026-12-25'], ['2026-12-25', '2027-01-31', '2027-01-25'], ['2026-12-31', '2027-01-31', '2027-01-25'],
    ['2027-01-24', '2027-01-31', '2027-01-25'], ['2027-01-25', '2027-02-28', '2027-02-25'], ['2028-01-31', '2028-02-29', '2028-02-25'], ['2027-11-25', '2027-12-31', '2027-12-25'],
  ]) assert.deepEqual({ ...bookingWindow(today) }, { lastDate: last, nextOpenDate: open }, today);
  assert.equal(bookingWindowText('2026-12-31'), '目前可預約到 1/31，2 月的時段 1/25 開放。');
  assert.equal(bookingWindowText('2026-12-24'), '目前可預約到 12/31，1 月的時段 12/25 開放。');
});

function settingsContext(now = '2026-10-25T18:00:00Z') {
  const realDate = Date;
  class FixedDate extends realDate { constructor(...args) { super(...(args.length ? args : [now])); } }
  const button = disabled => ({ dataset: {}, disabled });
  const actions = [button(false), button(true)], anchors = ['2026-10-26', '2026-10-27', '2026-12-01'].map(date => ({ dataset: { anchorDate: date }, disabled: false }));
  const columns = [{}, {}], heads = ['2026-10-27', '2026-12-01'].map((date, i) => ({ dataset: { visibleDate: date }, closest: () => columns[i] }));
  const slots = ['2026-10-27', '2026-12-01'].map(date => ({ dataset: { slotDate: date, slotTime: '20:00' }, hidden: false }));
  let textWrites = 0, notice = ''; const banner = { get textContent() { return notice; }, set textContent(value) { textWrites++; notice = value; } };
  const root = { classList: { toggle() {} }, querySelector: () => banner, querySelectorAll: selector => selector.includes('data-booking-item') ? actions : selector === '[data-anchor-date]' ? anchors : selector === '[data-visible-date]' ? heads : selector === '[data-slot-time]' ? slots : [] };
  const source = read('assets/runtime-settings.js').replace(/^import .*;\n/gm, '').replace(/\ninit\(\);\s*$/, '');
  const state = context(source + ';this.setSettings=value=>{settings=value};', { Date: FixedDate, lastBookableDate, document: { querySelector: () => root } });
  return { state, actions, anchors, columns, slots, textWrites: () => textWrites };
}

test('Booking dates follow Taipei timezone and the actual seven-day rail respects the monthly opening', () => {
  const previousTZ = process.env.TZ; process.env.TZ = 'America/Los_Angeles';
  try {
    const fixture = settingsContext(); fixture.state.setSettings({ maxAdvanceDays: 1 }); fixture.state.applyBookingSettings();
    assert.equal(fixture.anchors[1].disabled, false, 'Taipei tomorrow must remain available');
    assert.equal(fixture.anchors[0].disabled, false, 'Same-day booking is allowed (2026-12-09)'); assert.equal(fixture.anchors[2].disabled, true, 'The month after next stays closed'); assert.equal(fixture.slots[1].hidden, true); assert.equal(fixture.columns[1].hidden, true);
  } finally { if (previousTZ === undefined) delete process.env.TZ; else process.env.TZ = previousTZ; }
});

test('Reopening booking restores controls without enabling unselected actions', () => {
  const fixture = settingsContext(); fixture.state.setSettings({ bookingEnabled: false }); fixture.state.applyBookingSettings(); assert.equal(fixture.actions[0].disabled, true);
  fixture.state.setSettings({ bookingEnabled: true }); fixture.state.applyBookingSettings(); assert.equal(fixture.actions[0].disabled, false); assert.equal(fixture.actions[1].disabled, true);
});

test('An unchanged booking notice does not cause another DOM mutation', () => {
  const fixture = settingsContext(); fixture.state.setSettings({ bookingNotice: '虛構測試公告' }); fixture.state.applyBookingSettings(); fixture.state.applyBookingSettings(); assert.equal(fixture.textWrites(), 1);
});

test('Member history recognizes current and legacy gender fields', () => {
  const state = context(part('assets/member-auth.js', 'function parseGender(', '\nfunction cleanBookingNote('));
  assert.equal(state.parseGender('[性別] 生理男'), 'male'); assert.equal(state.parseGender('[性別] 生理女'), 'female'); assert.equal(state.parseGender('[性別] 女性'), 'female');
  const choice = part('assets/member-auth.js', '      const gender =', '      const note =');
  const row = context(choice + ';this.gender=gender;', { booking: { customerGender: 'male', note: '[性別] 女性' }, profile: { gender: 'female' }, parseGender: state.parseGender }); assert.equal(row.gender, 'male');
});

test('Switching members clears the previous prefilled contact and hidden LINE subject', async () => {
  const fields = Object.fromEntries(['name', 'phoneCountry', 'phone', 'gender', 'birthday', 'line'].map(name => [name, { name, value: '', dataset: name === 'line' ? { memberHidden: '1' } : {}, dispatchEvent() {} }]));
  const root = { querySelector: selector => { const match = selector.match(/name="([^"]+)"/); return match ? fields[match[1]] : null; } };
  const document = { querySelector: selector => selector === '#booking' ? root : null, querySelectorAll: selector => selector.includes('data-member-prefilled') ? Object.values(fields).filter(field => field.dataset.memberPrefilled === '1') : [fields.line] };
  const callback = part('assets/member-auth.js', 'onAuthStateChanged(auth, async (user) => {', '  authReady = true;').replace('onAuthStateChanged(auth, async (user) => {', 'async function changedUser(user) {') + '\n}';
  const state = context(part('assets/member-auth.js', 'function fillFieldOnce(', '\nasync function saveBookingProfile(') + callback, { document, Event: class {}, isMember: user => user ? !user.isAnonymous : true, closeMemberCenter() {}, currentUser: { uid: 'A', displayName: 'A' }, currentProfile: { displayName: 'A', phone: '0900000001', lineId: 'line-A' } });
  state.applyProfileToBooking(); assert.equal(fields.phone.value, '0900000001'); assert.equal(fields.line.value, 'line-A');
  await state.changedUser({ uid: 'B' }); state.currentUser = { uid: 'B' }; state.currentProfile = { displayName: 'B', phone: '0900000002', lineId: '' }; state.applyProfileToBooking();
  assert.equal(fields.phone.value, '0900000002'); assert.equal(fields.name.value, 'B'); assert.equal(fields.line.value, '');
});

test('LINE return preserves the price-table preselected service hash', async () => {
  const tasks = [], destination = 'https://5j1u35k6.github.io/77-waxing-site/booking/#category=men&item=fixture'; let replaced = '';
  const state = context(part('assets/member-auth-popup-fix.js', 'async function consumeLineCallback()', '\nasync function beginLineLogin()'), {
    location: { origin: 'https://5j1u35k6.github.io', href: 'https://5j1u35k6.github.io/77-waxing-site/booking/', hash: '#77line_token=fixture&77line_state=valid', reload() {}, replace: value => { replaced = value; } },
    getExpectedState: () => 'valid', getPendingTarget: () => destination, clearExpectedState() {}, clearPendingTarget() {}, cleanAuthFragment() {}, rememberDebug() {}, decodeCustomClaims: () => ({}), auth: {}, db: {}, browserLocalPersistence: {},
    setPersistence: async () => {}, signInWithCustomToken: async () => ({ user: { uid: 'fixture-member', isAnonymous: false, getIdToken: async () => 'fixture' } }), setStatus() {}, doc: () => ({}), setDoc: async () => {}, serverTimestamp: () => 1,
    window: { dispatchEvent() {} }, CustomEvent: class {}, setTimeout: callback => tasks.push(callback), showLoginError() {},
  });
  await state.consumeLineCallback(); tasks.forEach(callback => callback()); assert.equal(replaced, destination);
});

test('Fresh catalog data replaces cached homepage cards immediately', () => {
  const grid = { dataset: { dynamicCatalog: '1' }, innerHTML: 'cached' };
  const state = context(part('assets/catalog-dynamic.js', 'function syncHomeCards(', '\nfunction renderCurrent('), { normalizedPath: () => '/', document: { querySelector: () => ({ querySelector: () => grid }) }, catalog: [{ key: 'men', name: '男士', slug: 'men', intro: '目前目錄嘅介紹' }], esc: escaped, servicePath: service => '/services/' + service.slug });
  state.syncHomeCards(true); assert.match(grid.innerHTML, /目前目錄嘅介紹/);
});

test('Empty catalog and failed initial reads replace the loading placeholder', () => {
  const shown = [];
  const state = context(part('assets/catalog-dynamic.js', 'function renderCurrent(', '\nfunction schedule()'), {
    rendering: false, catalog: [], catalogLoaded: true, catalogError: false,
    renderCatalogMessage: kind => shown.push(kind), renderLoading: () => shown.push('loading'),
  });
  state.renderCurrent(); assert.equal(shown.at(-1), 'empty');
  state.catalogError = true; state.renderCurrent(); assert.equal(shown.at(-1), 'error');
});

test('Removed service URLs finish with an unavailable-service view instead of an endless spinner', () => {
  const shown = [];
  const state = context(part('assets/catalog-dynamic.js', 'function renderCurrent(', '\nfunction schedule()'), {
    rendering: false, catalog: [{ key: 'men', slug: 'men' }], catalogLoaded: true, catalogError: false,
    syncServiceMenus() {}, syncHomeCards() {}, app: () => ({ dataset: {} }), normalizedPath: () => '/services/removed/', serviceByPath: () => null,
    renderCatalogMessage: kind => shown.push(kind), renderLoading: () => shown.push('loading'),
  });
  state.renderCurrent(); assert.equal(shown.at(-1), 'missing');
  state.catalogLoaded = false; state.renderCurrent(); assert.equal(shown.at(-1), 'loading');
  state.catalogError = true; state.renderCurrent(); assert.equal(shown.at(-1), 'error');
});

test('Catalog failure view is stable under DOM observation and its retry starts a new read', async () => {
  let writes = 0, retried = 0; const retry = { addEventListener: (_name, callback) => { retry.click = callback; } };
  const root = { dataset: {}, querySelector: selector => selector === '[data-catalog-message]' ? writes ? {} : null : retry, set innerHTML(value) { writes++; } };
  const state = context(part('assets/catalog-dynamic.js', 'function renderCatalogMessage(', '\nfunction catalogFailed('), {
    app: () => root, normalizedPath: () => '/menu/', B: '/77-waxing-site', catalogError: true,
    serviceSwitcher: () => '', renderLoading() {}, start: async () => { retried++; }, catalogFailed() {},
  });
  state.renderCatalogMessage('error'); state.renderCatalogMessage('error'); assert.equal(writes, 1);
  retry.click(); await tick(); assert.equal(retried, 1); assert.equal(state.catalogError, false);
});

(async () => {
  let failed = 0;
  for (const item of tests) {
    try { await item.run(); console.log('PASS:', item.name); }
    catch (error) { failed++; console.error('FAIL:', item.name, '\n ', error.message); }
  }
  console.log(`${tests.length - failed}/${tests.length} public regressions passed; no live data changed.`);
  if (failed) process.exitCode = 1;
})();
