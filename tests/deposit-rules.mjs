import assert from 'node:assert/strict';
import { depositDeadlineHours, depositDueAtMs, formatTaipei, appointmentStartMs, DEPOSIT_AMOUNT } from '../assets/deposit-rules.js';

// 台北時間 → 毫秒
const tpe = (date, time) => appointmentStartMs(date, time);
const H = 3_600_000;

assert.equal(DEPOSIT_AMOUNT, 1000);
// 21:59 預約隔天 → 6 小時；22:00 預約隔天 → 1 小時
assert.equal(depositDeadlineHours(tpe('2026-12-09', '21:59'), '2026-12-10'), 6);
assert.equal(depositDeadlineHours(tpe('2026-12-09', '22:00'), '2026-12-10'), 1);
assert.equal(depositDeadlineHours(tpe('2026-12-09', '23:30'), '2026-12-10'), 1);
// 晚上 10 點後預約「後天」以後 → 6 小時
assert.equal(depositDeadlineHours(tpe('2026-12-09', '23:30'), '2026-12-11'), 6);
// 跨月、跨年
assert.equal(depositDeadlineHours(tpe('2026-12-31', '22:10'), '2027-01-01'), 1);
assert.equal(depositDeadlineHours(tpe('2026-11-30', '22:10'), '2026-12-01'), 1);
// 當天預約 → 1 小時
assert.equal(depositDeadlineHours(tpe('2026-12-09', '09:00'), '2026-12-09'), 1);
// 沒有建立時間 → 6 小時
assert.equal(depositDeadlineHours(undefined, '2026-12-10'), 6);

// 期限從店家送出付款通知起算
const requestedAtMs = tpe('2026-12-09', '23:15');
assert.equal(depositDueAtMs({ requestedAtMs, createdAtMs: tpe('2026-12-09', '22:30'), preferredDate: '2026-12-10', preferredTime: '14:00' }), requestedAtMs + H);
assert.equal(formatTaipei(requestedAtMs + H), '12/10 00:15');
const morning = tpe('2026-12-10', '09:00');
assert.equal(depositDueAtMs({ requestedAtMs: morning, createdAtMs: tpe('2026-12-09', '20:00'), preferredDate: '2026-12-12', preferredTime: '11:00' }), morning + 6 * H);
// 不超過預約開始時間
assert.equal(depositDueAtMs({ requestedAtMs: morning, createdAtMs: tpe('2026-12-09', '20:00'), preferredDate: '2026-12-10', preferredTime: '11:00' }), tpe('2026-12-10', '11:00'));
console.log('PASS: deposit deadline rules (1 h after 22:00 for next day, otherwise 6 h, capped at appointment start).');
import { twqrTransferPayload, DEPOSIT_BANK_TEXT, validDepositAmount } from '../assets/deposit-rules.js';
assert.equal(twqrTransferPayload(1000), 'TWQRP://700NTTransfer/158/02/V1?D1=100000&D5=700&D6=0000211790725657&D10=901');
assert.equal(twqrTransferPayload(1500), 'TWQRP://700NTTransfer/158/02/V1?D1=150000&D5=700&D6=0000211790725657&D10=901');
assert.equal(twqrTransferPayload('abc'), 'TWQRP://700NTTransfer/158/02/V1?D5=700&D6=0000211790725657&D10=901');
assert.equal(DEPOSIT_BANK_TEXT, '中華郵政（700）帳號 0021179 0725657');
assert.equal(validDepositAmount(0), false); assert.equal(validDepositAmount(2.5), false); assert.equal(validDepositAmount(800), true);
console.log('PASS: TWQR transfer payload for the post office deposit account.');
