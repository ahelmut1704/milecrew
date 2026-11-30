/** Challenge presets hosts start from. Distances in meters. */
export const PRESETS = [
  { id: 'weekly-free', title: 'Weekly crew miles', mode: 'free', days: 7, goalOptionsM: [5000, 10000, 20000, 40000], acceptedSources: ['gps_app', 'manual'], graceMinutes: 1440 },
  { id: 'weekly-5k', title: 'One 5K week', mode: 'free', days: 7, goalOptionsM: [5000], acceptedSources: ['gps_app', 'manual'], graceMinutes: 1440 },
  { id: 'weekly-paid-sandbox', title: 'Stake week (sandbox)', mode: 'paid', days: 7, goalOptionsM: [15000], acceptedSources: ['gps_app'], graceMinutes: 720 },
] as const;

/** Goal presets offered when a challenge allows several in one cohort. */
export const DEFAULT_GOALS_M = [5000, 10000, 20000, 40000];
