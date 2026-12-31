// Test-harness env only — production defaults are unchanged.
//
// King: guest checkout is DISABLED in production ("Guest lagbe na"):
// POST /api/guest/orders returns 403 unless ALLOW_GUEST_CHECKOUT=1.
// Many suites use a legacy guest order as a fixture (operator masking,
// coupons, slips, notifications for pre-existing guest orders), so the
// harness opts into the legacy path here. The disabled-by-default
// behaviour itself is asserted explicitly in guest.test.ts and
// main-login-gate.test.ts, which delete this variable first.
process.env.ALLOW_GUEST_CHECKOUT = "1";
