// Showing the demo means signing in and out a lot, so the code limits are looser outside production.
// The tests and production keep the real limits: 3 codes per number in 15 minutes, 10 per address in an hour.
if (process.env.NODE_ENV !== 'production') {
  process.env.OTP_PHONE_LIMIT ??= '50';
  process.env.OTP_IP_LIMIT ??= '500';
}
