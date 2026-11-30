import { z } from 'zod';
import { ACTIVITY_SOURCES } from './activity';

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const requestCodeSchema = z.object({ email: emailSchema, locale: z.string().max(35).optional() });
export const verifyCodeSchema = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/), deviceLabel: z.string().max(80).optional(), anonId: z.string().max(64).optional() });

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  locale: z.string().max(35).optional(),
  units: z.enum(['km', 'mi']).optional(),
  timeZone: z.string().max(64).optional(),
  residenceCountry: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  notifications: z.object({ reminders: z.boolean(), marketing: z.boolean(), quietStartHour: z.number().int().min(0).max(23), quietEndHour: z.number().int().min(0).max(23) }).partial().optional(),
});

export const joinSchema = z.object({
  challengeId: z.string().uuid(),
  goalOptionId: z.string().uuid().optional(),
  customGoalM: z.number().int().min(1000).max(300_000).optional(),
  acceptedRuleVersion: z.number().int().positive(),
  inviteCode: z.string().max(40).optional(),
  attributionCode: z.string().max(40).optional(),
});

export const segmentSchema = z.object({ t0: z.number().int(), t1: z.number().int(), m: z.number().min(0).max(5000) });
export const tracePointSchema = z.object({ t: z.number().int(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), acc: z.number().nullable().optional() });

export const activitySubmitSchema = z.object({
  clientId: z.string().uuid(), // idempotency key generated on device
  source: z.enum(ACTIVITY_SOURCES),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  distanceM: z.number().int().min(0).max(300_000),
  movingS: z.number().int().min(0).max(172_800),
  elapsedS: z.number().int().min(0).max(172_800),
  recordedOffline: z.boolean().default(false),
  points: z.array(tracePointSchema).max(50_000).optional(),
  device: z.object({ platform: z.string().max(20), appVersion: z.string().max(20).optional(), model: z.string().max(60).optional() }).optional(),
  note: z.string().max(280).optional(),
}).refine((a) => new Date(a.endedAt) > new Date(a.startedAt), { message: 'endedAt must be after startedAt' });

export const appealSchema = z.object({ activityId: z.string().uuid(), message: z.string().trim().min(5).max(1000) });
export const reviewSchema = z.object({ activityId: z.string().uuid(), decision: z.enum(['accept', 'reject']), reasonCode: z.string().max(60), note: z.string().max(1000).optional() });

export const challengeDraftSchema = z.object({
  title: z.string().trim().min(3).max(80),
  brief: z.string().trim().max(500).default(''),
  hostId: z.string().uuid(),
  mode: z.enum(['free', 'sponsor', 'cause', 'paid']).default('free'),
  visibility: z.enum(['public', 'private']).default('public'),
  timeZone: z.string().max(64),
  startLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  endLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  goalOptionsM: z.array(z.number().int().min(1000).max(300_000)).min(1).max(6),
  lateEntry: z.boolean().default(true),
  graceMinutes: z.number().int().min(0).max(4320).default(1440),
  acceptedSources: z.array(z.enum(ACTIVITY_SOURCES)).min(1).default(['gps_app', 'manual']),
  isTest: z.boolean().default(false),
});

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(500) });
