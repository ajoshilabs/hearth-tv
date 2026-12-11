// node tv-home/web/tests/clocks.test.js
var assert = require("assert"), C = require("../clocks.js");
var d = new Date(Date.UTC(2026, 11, 12, 20, 30));   // 20:30 UTC
var k = C.fmt(d, "Asia/Kolkata", true, "en-US");     // +5:30
assert.strictEqual(k.t, "02:00"); assert.strictEqual(k.ymd, "2026-12-13");
var n = C.fmt(d, "America/New_York", false, "en-US");
assert.strictEqual(n.t, "3:30"); assert.strictEqual(n.ap, "pm");
var tr = function (x) { return x; };
assert.strictEqual(C.dayHint("2026-12-12", k.ymd, tr), "wc_plus");
assert.strictEqual(C.dayHint("2026-12-12", "2026-12-11", tr), "wc_minus");
assert.strictEqual(C.dayHint("2026-12-12", "2026-12-12", tr), "");
assert.strictEqual(C.clamp([{tz:"A/B"},{tz:"C/D_E"},{tz:"F/G"},{tz:"H/I"},{}, null]).length, 3);
assert.strictEqual(C.clamp("x").length, 0);
assert(C.ZONES.length >= 38);
console.log("clocks ok");
