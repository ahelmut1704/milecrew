/**
 * First-party product event names. Exact names are part of the contract (see docs/analytics.md).
 * Events never carry routes, coordinates, emails, tokens, payment details, or evidence.
 */
export const EVENTS = {
  landing_view: 'landing_view', // public challenge/host/home page view (anon)
  signup: 'signup', // account created (first verified email)
  challenge_join: 'challenge_join', // enrollment created
  run_submitted: 'run_submitted',
  run_accepted: 'run_accepted',
  run_rejected: 'run_rejected',
  first_accepted_run: 'first_accepted_run', // = activation (first accepted run attached to a challenge)
  goal_cleared: 'goal_cleared',
  challenge_finished: 'challenge_finished', // enrollment finalized completed
  challenge_missed: 'challenge_missed',
  share_export: 'share_export',
  invite_sent: 'invite_sent',
  invite_join: 'invite_join',
  next_challenge_join: 'next_challenge_join', // joined a distinct subsequent challenge
  appeal_opened: 'appeal_opened',
  appeal_resolved: 'appeal_resolved',
  duplicate_detected: 'duplicate_detected',
  offline_sync_failed: 'offline_sync_failed',
  offline_sync_succeeded: 'offline_sync_succeeded',
  reward_claimed: 'reward_claimed',
  membership_trial: 'membership_trial',
  membership_purchase: 'membership_purchase',
  membership_renewal: 'membership_renewal',
  membership_cancel: 'membership_cancel',
  membership_refund: 'membership_refund',
  paid_entry_captured: 'paid_entry_captured',
} as const;
export type EventName = keyof typeof EVENTS;

/** Allowed property keys per event (anything else is dropped server-side to keep analytics clean). */
export const ALLOWED_PROPS = ['source', 'mode', 'goal_m', 'channel', 'locale', 'units', 'reason', 'platform', 'challenge_slug', 'step'] as const;

export const COHORTS = {
  activation: 'First accepted run attached to any challenge enrollment (event first_accepted_run).',
  second_challenge: 'An accepted run credited to a DISTINCT challenge whose enrollment began after activation, within 14 days of activation.',
  week_four_active: 'At least one accepted run in days 21–27 after activation.',
  excluded: 'Users with is_staff, is_demo or is_test, and any challenge with is_test, are excluded from cohort reporting.',
} as const;
