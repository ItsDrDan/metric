/* node tools/check.js [rounds]: runs the question engine (first <script> block in index.html) for every topic and both courses.
   Every multiple-choice step has exactly one right choice and no duplicate choices. Every conversion factor is a true
   prefix fact (checked against the prefix table, not the engine's own math), and so is its other written form
   (10⁻³ g / 1 mg is the same as 1 g / 1000 mg, class batch 2, 2026-12-09). The chain's answer equals an independent
   calculation, the typed answer passes, and the upside-down answer does not. Needs the games repo beside this one. */
const fs = require('fs'), p = require('path'), vm = require('vm');
const html = fs.readFileSync(p.join(__dirname, '..', 'index.html'), 'utf8');
const ctx = { console, Math, Number, String, Object, Array, JSON, Set, RegExp, document: { addEventListener() {} } };
ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(p.join(__dirname, '..', '..', 'games', 'brand', 'chemparse.v1.js'), 'utf8'), ctx);
const engine = html.split('<script>')[1].split('</script>')[0];
vm.runInContext(engine + ';globalThis.E={generate,TOPICS,allPrefixes,altForm,flip,fracHTML,bothFracs,relHTML};', ctx);
const E = ctx.E, R = Number(process.argv[2] || 3000);
let n = 0; const bad = {};
const ok = (c, k, x) => { n++; if (!c) { bad[k] = bad[k] || { count: 0, x }; bad[k].count++; } };

/* Independent unit values: size of 1 unit in base units (g, m, L, s, ...); volume units all in L. */
const PRE = { T: 12, G: 9, M: 6, k: 3, h: 2, da: 1, d: -1, c: -2, m: -3, 'µ': -6, mc: -6, n: -9, p: -12, f: -15 };
const BASES = ['mol', 'Hz', 'Pa', 'g', 'm', 'L', 's', 'J'];
function unitVal(u) {
  const t = String(u).replace(/<sup>(\d)<\/sup>/, '^$1').replace(/<[^>]+>/g, '').replace(/\s*\(µg\)/, '').trim();
  const m = t.match(/^(.*?)(\^(\d))?$/), core = m[1], pw = m[3] ? Number(m[3]) : 1;
  for (const b of BASES) if (core.endsWith(b)) { const pre = core.slice(0, -b.length); if (pre && !(pre in PRE)) continue;
    let v = 10 ** (pre ? PRE[pre] : 0); let dim = b;
    if (b === 'm' && pw === 3) { v = v ** 3 * 1000; dim = 'L'; } else if (pw > 1) { v = v ** pw; dim = b + pw; }
    return { v, dim }; }
  return null;
}
/* a factor side is 10^e × unit; the fact holds when both sides are the same amount (pow raises both sides alike) */
function sideAmt(s) { const u = unitVal(s.u); return u && { v: 10 ** s.e * u.v, dim: u.dim }; }
function trueFact(f) { const a = sideAmt(f.num), b = sideAmt(f.den); return !!(a && b && a.dim === b.dim && Math.abs(a.v / b.v - 1) < 1e-9); }
const strip = h => String(h).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

const CONV = Object.keys(E.TOPICS).filter(t => !/Prefix$|Number$|Symbol$/.test(t));
for (let r = 0; r < R; r++) for (const course of ['3A', '1A']) for (const topic of Object.keys(E.TOPICS)) {
  let q; try { q = E.generate(topic, { course }); } catch (e) { ok(false, topic + ':throws', String(e)); continue; }
  if (!q) continue;
  const k = course + '.' + topic;
  for (const [i, s] of (q.steps || []).entries()) if (s.choices) {
    ok(s.choices.filter(c => c.ok).length === 1, k + ':exactly one right choice (step ' + i + ')', s.ask);
    ok(new Set(s.choices.map(c => strip(c.html))).size === s.choices.length, k + ':duplicate choices', s.ask);
    if (CONV.includes(topic)) ok(s.choices.filter(c => !c.ok).every(c => c.why), k + ':wrong choice has a why', s.ask);   /* prefix-table steps explain misses with the step's own why */
    ok(!!s.why, k + ':right choice has a why', s.ask);
  }
  if (CONV.includes(topic) && q.check && q.answerPlain) {
    ok(q.check(q.answerPlain).ok, k + ':typed answer passes', q.answerPlain);
    const [c, e] = q.answerPlain.split('E');
    ok(!q.check(`${c}E${Number(e) + 6}`).ok, k + ':answer off by 10⁶ fails', q.answerPlain);
  }
}

/* Factor steps and worked chains: read the fractions a student sees and check them against the prefix table. */
function fracsIn(h) { return [...String(h).matchAll(/<span class="frac"><span>([\s\S]*?)<\/span><span>([\s\S]*?)<\/span><\/span>(?:<span class="paren">\)<\/span><sup>(\d)<\/sup>)?/g)].map(m => ({ num: parseSide(m[1]), den: parseSide(m[2]), pow: m[3] ? Number(m[3]) : 1 })); }
function parseSide(t) {
  const x = t.trim(), m = x.match(/^(10<sup>(−?\d+)<\/sup>|[\d,]+)\s+([\s\S]+)$/);
  if (!m) return { e: NaN, u: x };
  const e = m[2] != null ? Number(m[2].replace('−', '-')) : Math.round(Math.log10(Number(m[1].replace(/,/g, ''))));
  if (m[2] == null && 10 ** e !== Number(m[1].replace(/,/g, ''))) return { e: NaN, u: m[3] };
  return { e, u: m[3] };
}
for (let r = 0; r < R; r++) for (const course of ['3A', '1A']) for (const topic of CONV) {
  const q = E.generate(topic, { course }); if (!q || q.kind !== 'num') continue;
  const k = course + '.' + topic;
  let nFact = 0;
  for (const s of q.steps) if (s.choices && /^Which way do you write/.test(s.ask)) {
    if (s.choices.filter(c => c.ok).length !== 1) continue;   /* flagged above */
    const right = fracsIn(s.choices.find(c => c.ok).html), wrong = fracsIn(s.choices.find(c => !c.ok).html);
    ok(right.length >= 1 && right.length <= 2 && right.length === wrong.length, k + ':fractions in the factor choices', s.choices.map(c => c.html));
    for (const f of right) ok(trueFact(f), k + ':right factor is a true fact', JSON.stringify(f));
    if (right.length === 2) {
      ok(right[0].num.u === right[1].num.u && right[0].den.u === right[1].den.u, k + ':both forms have the same units on top and bottom', JSON.stringify(right));
      ok(right[0].num.e !== right[1].num.e, k + ':the two forms are different', JSON.stringify(right));
      ok([right[0], right[1]].some(f => f.num.e === 0) && [right[0], right[1]].some(f => f.den.e === 0), k + ':one form has 1 on top, the other has 1 on the bottom', JSON.stringify(right));
    }
    for (const [i, f] of wrong.entries()) ok(f.num.u === right[i].den.u && f.den.u === right[i].num.u, k + ':wrong choice is the flip', JSON.stringify([f, right[i]]));
    const hasAlt = right.length === 2;
    ok(/same fact written two ways/.test(s.ask) === hasAlt, k + ':ask matches the choice', s.ask);
    if (hasAlt) ok(/Either form is right/.test(s.why) && fracsIn(s.why).length === 2, k + ':why shows both forms', s.why);
    nFact++;
  }
  ok(nFact >= 1, k + ':has a factor step', q.prompt);
  /* the chain line in the solution: given × factors = answer, recomputed from the prefix table */
  const chain = String(q.solution).match(/<div class="chain">([\s\S]*?)<\/div>/);
  ok(!!chain, k + ':solution chain', q.solution.slice(0, 120));
  if (!chain) continue;
  const g = strip(chain[1].split('<span class="x">')[0]);
  const gm = g.replace(/,/g, '').match(/^([\d.]+)(?: × 10(−?\d+))?\s+(.+)$/);
  ok(!!gm, k + ':given parses', g); if (!gm) continue;
  const gv = Number(gm[1]) * 10 ** (gm[2] ? Number(gm[2].replace('−', '-')) : 0), gu = unitVal(chain[1].split('<span class="x">')[0].replace(/^<span>|<\/span>$/g, '').replace(/^[^ ]+( × 10<sup>[^<]+<\/sup>)? /, ''));
  const fr = fracsIn(chain[1]);
  let v = gv; for (const f of fr) v *= (10 ** f.num.e / 10 ** f.den.e) ** f.pow;
  ok(Math.abs(v / q.value - 1) < 1e-9, k + ':chain equals the answer', [g, fr, v, q.value]);
  /* the same chain with the other forms gives the same answer */
  const alt = String(q.solution).match(/written the other way \(both are right\): ([\s\S]*?)<\/p>/);
  if (alt) { let w = gv; for (const f of fracsIn(alt[1])) { ok(trueFact(f), k + ':other-form factor is a true fact', JSON.stringify(f)); w *= (10 ** f.num.e / 10 ** f.den.e) ** f.pow; } ok(Math.abs(w / q.value - 1) < 1e-9, k + ':other-form chain equals the answer', [alt[1].slice(0, 160), w, q.value]); }
  /* independent: given amount in base units divided by one asked unit */
  const tu = unitVal(q.unit === 'mcg' ? 'mcg' : q.toU);
  if (gu && tu && gu.dim === tu.dim) ok(Math.abs(gv * gu.v / tu.v / q.value - 1) < 1e-9, k + ':independent answer', [g, q.toU, q.value]);
  else ok(false, k + ':units parse', [g, q.toU]);
}
const keys = Object.keys(bad);
console.log(`${n.toLocaleString()} checks, ${keys.length} failing kinds`);
for (const k of keys.slice(0, 25)) console.log(' FAIL', k, bad[k].count, JSON.stringify(bad[k].x).slice(0, 300));
process.exit(keys.length ? 1 : 0);
