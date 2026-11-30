/** Explicit state machines. The server validates every transition with assertTransition(). */
export const CHALLENGE_STATES = ['draft', 'published', 'active', 'review', 'finalized', 'cancelled'] as const;
export type ChallengeStatus = (typeof CHALLENGE_STATES)[number];
export const challengeTransitions: Record<ChallengeStatus, ChallengeStatus[]> = {
  draft: ['published', 'cancelled'],
  published: ['active', 'cancelled'],
  active: ['review', 'cancelled'],
  review: ['finalized', 'cancelled'],
  finalized: [],
  cancelled: [],
};

export const ENROLLMENT_STATES = ['registered', 'active', 'completed', 'missed', 'cancelled', 'disqualified'] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATES)[number];
export const enrollmentTransitions: Record<EnrollmentStatus, EnrollmentStatus[]> = {
  registered: ['active', 'cancelled', 'disqualified'],
  active: ['completed', 'missed', 'cancelled', 'disqualified'],
  completed: ['disqualified'], // only through an audited review decision
  missed: ['completed'], // only through an audited late approval / appeal → adjustment
  cancelled: [],
  disqualified: [],
};

export const ACTIVITY_STATES = ['submitted', 'pending_review', 'accepted', 'rejected'] as const;
export type ActivityStatus = (typeof ACTIVITY_STATES)[number];
export const activityTransitions: Record<ActivityStatus, ActivityStatus[]> = {
  submitted: ['pending_review', 'accepted', 'rejected'],
  pending_review: ['accepted', 'rejected'],
  accepted: ['rejected'], // reviewer reversal (audited)
  rejected: ['accepted'], // upheld appeal (audited)
};

export const PAYMENT_STATES = ['created', 'authorized', 'captured', 'failed', 'expired', 'refunded', 'cancelled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATES)[number];
export const paymentTransitions: Record<PaymentStatus, PaymentStatus[]> = {
  created: ['authorized', 'captured', 'failed', 'expired', 'cancelled'],
  authorized: ['captured', 'failed', 'cancelled'],
  captured: ['refunded'],
  failed: [],
  expired: [],
  refunded: [],
  cancelled: [],
};

export const ENTITLEMENT_STATES = ['reserved', 'earned', 'void'] as const;
export type EntitlementStatus = (typeof ENTITLEMENT_STATES)[number];
export const entitlementTransitions: Record<EntitlementStatus, EntitlementStatus[]> = { reserved: ['earned', 'void'], earned: ['void'], void: [] };

export const FULFILLMENT_STATES = ['pending', 'issued', 'claimed', 'expired', 'failed'] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATES)[number];
export const fulfillmentTransitions: Record<FulfillmentStatus, FulfillmentStatus[]> = { pending: ['issued', 'failed'], issued: ['claimed', 'expired', 'failed'], claimed: [], expired: [], failed: ['issued'] };

export const MEMBERSHIP_STATES = ['trial', 'active', 'grace', 'expired', 'cancelled', 'refunded'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATES)[number];
export const membershipTransitions: Record<MembershipStatus, MembershipStatus[]> = {
  trial: ['active', 'expired', 'cancelled'],
  active: ['active', 'grace', 'cancelled', 'refunded', 'expired'],
  grace: ['active', 'expired'],
  cancelled: ['expired', 'active'],
  expired: ['active'],
  refunded: [],
};

export class TransitionError extends Error {
  constructor(public machine: string, public from: string, public to: string) {
    super(`Illegal ${machine} transition ${from} → ${to}`);
  }
}

export function canTransition<S extends string>(map: Record<S, S[]>, from: S, to: S): boolean {
  return map[from]?.includes(to) ?? false;
}
export function assertTransition<S extends string>(machine: string, map: Record<S, S[]>, from: S, to: S): void {
  if (!canTransition(map, from, to)) throw new TransitionError(machine, from, to);
}

/** Runner-facing challenge display state (spec §4.4). */
export type ChallengeView =
  | 'upcoming' | 'open' | 'closed_to_entry' | 'joined' | 'active' | 'goal_cleared' | 'awaiting_review' | 'completed' | 'missed' | 'cancelled';

export function challengeView(input: {
  status: ChallengeStatus; now: number; startAt: number; endAt: number; enrollUntil: number; enrollOpensAt?: number | null; graceMinutes: number;
  enrollment?: { status: EnrollmentStatus; goalM: number; approvedM: number; pendingM: number } | null;
}): ChallengeView {
  const { status, now, startAt, endAt, enrollUntil, enrollment: e } = input;
  if (status === 'cancelled') return 'cancelled';
  if (e) {
    if (e.status === 'completed') return 'completed';
    if (e.status === 'missed' || e.status === 'disqualified') return 'missed';
    if (e.status === 'cancelled') return 'cancelled';
    if (e.approvedM >= e.goalM) return now < endAt ? 'goal_cleared' : 'awaiting_review';
    if (now >= endAt) return 'awaiting_review';
    if (now < startAt) return 'joined';
    return 'active';
  }
  if (status === 'review' || status === 'finalized' || now >= enrollUntil) return 'closed_to_entry';
  if (input.enrollOpensAt && now < input.enrollOpensAt) return 'upcoming';
  return 'open';
}
