// Regression tests for residential_window_worksheet.html. No dependencies.
// Run from the repository root:  node --test
// Another copy of the page:      HTML_UNDER_TEST=/path/to/page.html node --test
//
// The page's own <script> runs in Node's vm against a small stand-in for the DOM, and the tests press
// the page's own buttons, so the results come from the tool's code. Synthetic data only.
// "control" tests describe behaviour that was already right before v1.1; "fixed" tests fail on v1.0.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const FILE = path.resolve(process.env.HTML_UNDER_TEST || path.join(__dirname, '..', 'residential_window_worksheet.html'));
const HTML = fs.readFileSync(FILE, 'utf8');
const RATING_BLOCK_SHA256 = '878b15d4830b00b58cf089bc373fbf2e07bd7c36ee1d57e57c1930dc09ad4d5c';   // same value in wind-load-letter-generator/test/ratings.test.js

// Entry -> how it must be read. null = NEEDS REVIEW.
const READS = [
  ['+40/-30', 40, 30], ['-30/+40', 40, 30], ['+40/-40', 40, 40], ['-40/+40', 40, 40], ['±40', 40, 40], ['+/-40', 40, 40], ['+/- 40 psf', 40, 40],
  ['+45/-55 psf', 45, 55], ['+45 / -55 PSF', 45, 55], ['+ 45 / - 55', 45, 55], ['+45, -55', 45, 55], ['+45 -55', 45, 55], ['-55 +45', 45, 55],
  ['+45 psf / -55 psf', 45, 55], ['DP +45/-55', 45, 55], ['DP: -55/+45 psf', 45, 55], ['+45/\u221255', 45, 55], ['+45/\u201355', 45, 55], ['+24.3/-32.5', 24.3, 32.5], ['  +100/-120  ', 100, 120],
];
const REVIEWS = ['+40/+40', '-40/-40', 'TBD', 'see approval', '40', '+40', '-40', '40/40', '45/55', '45/-55', '+45/55', '45-55', '+45-55', '+45 - 55', 'DP50', 'DP-50', 'DP-50/+50',
  'FL12345 +40/-30', '+40/-40 FL12345', 'SH700 +40/-40', 'SH700 ±40', 'SH700 40', 'FL12345-R40', 'FL12345.1-R2', '+12345/-40', '+1000/-1000', '+40/-40/-30', '+40/-40 or +50/-50', '±40/±50', '+/-40/-50',
  '+0/-40', '±0', '+40/-', '+4O/-40', '+40,5/-50', '+40/-40 LRFD', '+40/-40 psf at 36x60', 'E330 +50/-60', '<b>+40/-40</b>', '++40/-40', '+1e3/-40'];

// ---------------------------------------------------------------- minimal DOM stand-in
function open() {
  const code = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1];
  const ids = new Set([...HTML.replace(/<script>[\s\S]*<\/script>/, '').matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const els = new Map(), alerts = [];
  const mk = () => {
    const on = {}, cls = new Set();
    return { value: '', checked: false, innerHTML: '', textContent: '', style: {}, dataset: {}, children: [],
      classList: { add: c => cls.add(c), remove: (...c) => c.forEach(x => cls.delete(x)), contains: c => cls.has(c) },
      addEventListener: (t, f) => (on[t] = on[t] || []).push(f), appendChild(c) { this.children.push(c); }, querySelectorAll: () => [],
      fire(t) { (on[t] || []).forEach(f => f({ target: this })); } };
  };
  const getElementById = id => { if (!ids.has(id)) return null; if (!els.has(id)) els.set(id, mk()); return els.get(id); };
  const ctx = vm.createContext({ document: { getElementById, querySelectorAll: () => [], createElement: mk }, window: { scrollTo() {}, print() {} }, alert: m => alerts.push(m), console });
  vm.runInContext(code, ctx, { filename: path.basename(FILE) });
  const el = getElementById, run = js => vm.runInContext(js, ctx);
  const page = { el, run, alerts,
    set(id, v) { const e = el(id); if (e) { e.value = String(v); e.fire('input'); e.fire('change'); } },   // f-wall exists only in v1.0
    click: id => el(id).fire('click'),
    active: () => ['1', '2', '3', '4', 'oos'].filter(n => el('step-' + n).classList.contains('active')).join(),
    sheet: () => el('worksheet-output').innerHTML,
    project(o) {
      const f = Object.assign({ address: '1 Synthetic St', owner: 'Test Owner', county: 'Orange', vult: 150, height: 30, exposure: 'B', wall: 50 }, o);
      for (const [k, v] of Object.entries(f)) page.set('f-' + k, v);
    },
    openings(list) {
      ctx.__list = list.map((o, i) => Object.assign({ id: 100 + i, room: 'Room', type: 'window', w_in: 24, h_in: 60, zone: '5', mfr: 'SYNTHETIC', fl: 'FL-SYNTH', dp: '+40/-40', dpBasis: 'ASD' }, o));
      run('state.openings = __list');
    } };
  return page;
}
// Steps 2 and 3 through the page's buttons, then the generated sheet
function generate(openings, project) {
  const p = open();
  p.project(project); p.click('btn-step2-next'); assert.equal(p.active(), '3', 'Step 3 opens: ' + p.alerts);
  p.openings(openings); p.click('btn-step3-next');
  return read(p);
}
const strip = h => h.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function read(p) {
  const html = p.sheet(), text = strip(html);
  const rows = [...html.matchAll(/<tr>\s*<td>[\s\S]*?<\/tr>/g)].map(m => {
    const c = [...m[0].matchAll(/<td>([\s\S]*?)<\/td>/g)].map(x => x[1]);
    return { ewa: c[4], required: strip(c[6].split('<span')[0]), listed: strip(c[7].split('<span')[0]), status: strip(c[9]).toUpperCase() };
  });
  return { p, html, text, rows, green: /All openings PASS/.test(text), cert: /Owner-Builder Certification/.test(text), method1: /☒ Method 1/.test(text), signature: /Signature:/.test(text) };
}
const status = (dp, o) => generate([Object.assign({ dp }, o)]).rows[0].status;

// ================================================================ required pressures (unchanged)
// Expected values were worked by hand from Tables R301.2(2), R301.2(3) and R301.2(4), not taken from the page.
test('control: required pressures, 24 x 60 in, Zone 5, 150 mph, 30 ft, Exposure B, ASD = +24.3 / -32.5', () => {
  const r = generate([{}]).rows[0];
  assert.equal(r.required, '+24.3 / -32.5'); assert.equal(r.ewa, '10.0');
});
test('control: more required pressures against hand-worked values', () => {
  const calc = (V, h, e, o) => { const p = open(); p.run('var o=' + JSON.stringify(o)); return p.run(`computeRequiredPressures(${V},${h},'${e}',o,o.w_in*o.h_in/144)`); };
  const near = (r, pos, neg) => assert.ok(Math.abs(r.pos - pos) < 1e-9 && Math.abs(r.neg - neg) < 1e-9, `${r.pos} / ${r.neg}, want ${pos} / ${neg}`);
  near(calc(150, 30, 'B', { type: 'window', zone: '4', w_in: 36, h_in: 60 }), 24.3, -26.3);        // 15 sf: lower row, 10 sf
  near(calc(145, 25, 'B', { type: 'window', zone: '5', w_in: 48, h_in: 60 }), 21.808, -28.482);    // 20 sf, 150 column: 23.2, 30.3 x 0.94
  near(calc(150, 15, 'C', { type: 'window', zone: '5', w_in: 24, h_in: 60 }), 29.403, -39.325);    // 24.3, 32.5 x 1.21
  near(calc(90, 15, 'B', { type: 'window', zone: '4', w_in: 120, h_in: 120 }), 10, -10);           // 10 psf minimum
  near(calc(150, 30, 'B', { type: 'garage', zone: '4', w_in: 108, h_in: 84 }), 21.3, -24.1);       // 9 x 7 ft garage door
});

// ================================================================ ratings
test('control: +40/-30 FAILS, +40/-40 PASSES', () => { assert.equal(status('+40/-30'), 'FAIL'); assert.equal(status('+40/-40'), 'PASS'); });
test('control: equal to the requirement PASSES, 0.1 psf short on either side FAILS', () => {
  assert.equal(status('+24.3/-32.5'), 'PASS'); assert.equal(status('+24.2/-32.5'), 'FAIL'); assert.equal(status('+24.3/-32.4'), 'FAIL');
});
test('control: strength-level ratings are multiplied by 0.6 before the check', () => {
  assert.equal(status('+40.5/-54.2', { dpBasis: 'LRFD' }), 'PASS');   // 24.3 / 32.52
  assert.equal(status('+40/-40', { dpBasis: 'LRFD' }), 'FAIL');       // 24 / 24
  assert.equal(status('+40.4/-60', { dpBasis: 'LRFD' }), 'FAIL');     // 24.24 / 36: short on the positive side only
});
test('fixed: -30/+40 is +40 / -30 and FAILS', () => {
  const r = generate([{ dp: '-30/+40' }]);
  assert.equal(r.rows[0].listed, '+40.0 / -30.0'); assert.equal(r.rows[0].status, 'FAIL'); assert.equal(r.green, false);
});
test('fixed: ±40 is +40 / -40 and PASSES', () => { const r = generate([{ dp: '±40' }]); assert.equal(r.rows[0].status, 'PASS'); assert.ok(r.green && r.cert); });
test('fixed: +40/+40 NEEDS REVIEW', () => assert.equal(status('+40/+40'), 'NEEDS REVIEW'));
test('fixed: product numbers are never read as pressures', () => {
  for (const dp of ['FL12345 +40/-30', 'SH700 +40/-30', 'SH700 40', 'FL12345-R40']) {
    const r = generate([{ dp }]);
    assert.equal(r.rows[0].status, 'NEEDS REVIEW', dp); assert.equal(r.rows[0].listed, dp, dp); assert.equal(r.green, false, dp);
  }
});
test('fixed: every readable form is read with the signs as typed', () => {
  for (const [dp, pos, neg] of READS) {
    const r = generate([{ dp }]).rows[0], want = `+${Number.isInteger(pos) ? pos + '.0' : pos} / -${Number.isInteger(neg) ? neg + '.0' : neg}`;
    assert.equal(r.listed, want, dp); assert.equal(r.status, pos >= 24.3 && neg >= 32.5 ? 'PASS' : 'FAIL', dp);
  }
});
test('fixed: anything else NEEDS REVIEW and gets no certification', () => {
  for (const dp of REVIEWS) { const r = generate([{ dp }]); assert.equal(r.rows[0].status, 'NEEDS REVIEW', dp); assert.ok(!r.green && !r.cert, dp); }
});
test('fixed: the printed pressures show the precision that was compared', () => {
  const r = generate([{ dp: '+29.4/-39.3' }], { exposure: 'C', height: 15 }).rows[0];   // required 29.403 / 39.325
  assert.equal(r.status, 'FAIL'); assert.equal(r.required, '+29.403 / -39.325'); assert.equal(r.listed, '+29.4 / -39.3');
});

// ================================================================ summary, method, certification
test('control: all openings pass: green summary, Method 1, certification and signature', () => {
  const r = generate([{}, { dp: '+50/-60' }]); assert.ok(r.green && r.method1 && r.cert && r.signature);
});
test('fixed: one passing and one unresolved opening is not a green summary', () => {
  const r = generate([{ dp: '+40/-40' }, { dp: 'TBD' }]);
  assert.deepEqual(r.rows.map(x => x.status), ['PASS', 'NEEDS REVIEW']);
  assert.ok(!r.green && !r.method1 && !r.cert && !r.signature); assert.match(r.text, /1 opening\(s\) NEED REVIEW/);
});
test('fixed: a failing sheet has no Method 1 box, certification or signature line, and says why', () => {
  const r = generate([{ dp: '+40/-30' }]);
  assert.ok(!r.method1 && !r.cert && !r.signature); assert.match(r.text, /Not Ready to Submit/);
});
test('fixed: sizes must be greater than zero', () => {
  for (const o of [{ w_in: 0 }, { h_in: 0 }, { w_in: -24 }, { w_in: -24, h_in: -60 }]) {
    const r = generate([o]); assert.equal(r.p.active(), '3', JSON.stringify(o)); assert.equal(r.html, ''); assert.match(r.p.alerts.join(), /greater than 0/);
  }
});
test('control: typed text is escaped on the sheet', () => {
  const x = '<img src=x onerror=alert(1)>', r = generate([{ room: x, fl: x, dp: x }], { owner: x, address: x });
  assert.ok(!r.html.includes('<img')); assert.ok(r.html.includes('&lt;img'));
});

// ================================================================ Zone 5 width, scope gate
test('fixed: Zone 5 width is 4 ft on every sheet and in the opening form', () => {
  for (const [height, wall] of [[12, 30], [8, 50], [30, 50], [30, 200]]) {
    const r = generate([{}], { height, wall });
    assert.match(r.text, /Zone 5 corner width 'a': 4 ft/, `h ${height}, wall ${wall}`);
    r.p.click('btn-step4-back'); r.p.run('renderOpenings()'); assert.match(r.p.el('opening-list').children.map(c => c.innerHTML).join(), /within 4 ft of a building corner/);
  }
});
test('control: choosing an HVHZ county shows the out-of-scope screen', () => {
  for (const county of ['Miami-Dade', 'Broward', 'Monroe']) { const p = open(); p.set('f-county', county); assert.equal(p.active(), 'oos'); }
});
test('fixed: an HVHZ county cannot be carried past Step 2 with Go Back & Edit', () => {
  const p = open(); p.project({ county: 'Miami-Dade' }); p.click('btn-oos-back'); assert.equal(p.active(), '2');
  p.click('btn-step2-next'); assert.equal(p.active(), 'oos');
  p.click('btn-oos-back'); p.set('f-county', 'Orange'); p.click('btn-step2-next'); assert.equal(p.active(), '3', 'a supported county goes on');
});

// ================================================================ print, stale sheet
const PRINT = HTML.slice(HTML.indexOf('@media print{'), HTML.indexOf('</style>'));
test('fixed: the print stylesheet names only elements that exist and leaves the worksheet step visible', () => {
  for (const m of PRINT.matchAll(/#([a-z][\w-]*)(?=[).,{\s])/g)) assert.ok(HTML.includes(`id="${m[1]}"`), '#' + m[1] + ' does not exist');
  assert.match(PRINT, /\.step:not\(#step-4\)[^{]*\{display:none !important;\}/);
});
test('fixed: FAIL and NEEDS REVIEW notices print with the sheet', () => {
  for (const dp of ['+40/-30', 'TBD']) {
    const banner = generate([{ dp }]).html.split('<div class="worksheet">')[0];
    assert.match(banner, /FAIL the wind|NEED REVIEW/); assert.doesNotMatch(banner, /no-print/);
  }
});
test('fixed: the old sheet is removed when editing starts', () => {
  const r = generate([{}]); assert.ok(r.green);
  r.p.click('btn-step4-back'); assert.equal(r.p.active(), '3'); assert.equal(r.p.sheet(), '');
});
test('control: pass, edit to a failing rating, generate again gives FAIL', () => {
  const { p } = generate([{}]); p.click('btn-step4-back'); p.openings([{ dp: '+40/-30' }]); p.click('btn-step3-next');
  assert.equal(p.active(), '4'); assert.equal(read(p).rows[0].status, 'FAIL');
});

// ================================================================ citations, shared block
test('fixed: the 0.6 factor cites FBC Building 1609.1.3', () => {
  const t = generate([{ dp: '+60/-60', dpBasis: 'LRFD' }]).text; assert.doesNotMatch(t, /1609\.1\.5/); assert.equal(t.match(/1609\.1\.3/g).length, 2);
});
test('fixed: the shared rating block is the agreed version', () => {
  const m = HTML.match(/\/\/ >>> SHARED RATING LOGIC[\s\S]*?\/\/ <<< SHARED RATING LOGIC <<</);
  assert.ok(m, 'shared block present'); assert.equal(crypto.createHash('sha256').update(m[0]).digest('hex'), RATING_BLOCK_SHA256);
});
