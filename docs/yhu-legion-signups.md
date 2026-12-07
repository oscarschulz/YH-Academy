# YHU to Legion verified signups

- Referral capture, queue, and delivery use Supabase only. Existing YHU auth, OTP, and native referral credit are unchanged. No new Firestore collection, rules, or TTL are required.
- The new-account hook accepts an independently signed YHU referral, only if native referral attribution is empty. Existing accounts and OTP resends never stage a referral. The worker counts only an active, verified YHU account matching the original creation time.
- The optional capture has a short timeout and does not abort signup on RPC failure. If Supabase cannot persist the first referral at signup, that signup can be missed; there is no fallback recovery. Once staged, delivery to Legion retries and duplicates do not change totals.
- Production flags and scheduler remain disabled until explicitly enabled. Confirm the expected YHU/Legion projects, run isolated checkout-free signup QA, and monitor initial organic verified counts and capture warnings. No historical backfill, earnings, or payouts.
