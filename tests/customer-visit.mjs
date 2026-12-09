import assert from "node:assert/strict";
import { annotateVisitTypes, visitBadge, visitTypeLabel } from "../assets/customer-visit.js";

const rows = annotateVisitTypes([
  { id: "old1", ownerUid: "U1", customerPhone: "0912-345-678", status: "completed", preferredDate: "2026-11-01" },
  { id: "now1", ownerUid: "U1", customerPhone: "0912345678", status: "pending_confirmation", preferredDate: "2026-12-10", isFirstVisit: true },
  { id: "legacy", customerPhone: "+886 922 000 111", status: "completed", preferredDate: "2026-10-01" },
  { id: "now2", ownerUid: "U2", customerPhone: "0922000111", status: "pending_confirmation", preferredDate: "2026-12-11", isFirstVisit: true },
  { id: "now3", ownerUid: "U3", customerPhone: "0933000000", status: "pending_confirmation", preferredDate: "2026-12-11", isFirstVisit: false },
  { id: "now4", ownerUid: "U4", customerPhone: "0944000000", status: "pending_confirmation", preferredDate: "2026-12-11", isFirstVisit: true },
  { id: "cancelled", ownerUid: "U4", status: "cancelled", preferredDate: "2026-11-01" },
  { id: "future", ownerUid: "U5", status: "confirmed", preferredDate: "2026-12-20" },
  { id: "now5", ownerUid: "U5", status: "pending_confirmation", preferredDate: "2026-12-12", isFirstVisit: true },
]);
const by = Object.fromEntries(rows.map((r) => [r.id, r]));
assert.equal(by.now1.visitType, "returning", "same LINE account with a completed visit");
assert.equal(by.now1.isFirstVisit, false, "history overrides the customer's own 新客 answer");
assert.equal(by.now2.visitType, "returning", "old booking without LINE matched by phone");
assert.equal(by.now3.visitType, "claimed", "said 舊客 but no visit on record");
assert.equal(by.now4.visitType, "new", "cancelled bookings are not visits");
assert.equal(by.now5.visitType, "new", "a later confirmed booking is not a past visit");
assert.equal(visitTypeLabel(by.now1), "舊客（到店 1 次）");
assert.match(visitBadge(by.now3), /claimed/);
annotateVisitTypes(rows);
assert.equal(by.now3.visitType, "claimed", "re-annotating keeps the original self-report");
console.log("PASS customer visit type: LINE account, phone fallback, self-report, cancelled and future bookings");
