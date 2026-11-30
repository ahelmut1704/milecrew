/**
 * Design tokens shared by web and mobile.
 * Identity: warm "paper" ground, near-black ink, one electric ultramarine accent ("tape"),
 * and a hatched pattern for anything provisional. State is never conveyed by color alone.
 */
export const colors = {
  paper: '#F3EFE6',
  paperDeep: '#E8E2D4',
  card: '#FFFDF8',
  ink: '#121210',
  inkSoft: '#3D3C37',
  muted: '#6B685F',
  line: '#D3CCBB',
  tape: '#2C3BEB', // accent
  tapeInk: '#FFFFFF',
  tapeSoft: '#DCDFFD',
  // semantic (always paired with an icon/label)
  ok: '#1F6B3A',
  okSoft: '#DDEFE2',
  warn: '#8A5A00',
  warnSoft: '#F7E7C4',
  bad: '#A3261B',
  badSoft: '#F6DAD6',
  // dark
  night: '#0E0E0C',
  nightCard: '#1A1A17',
  nightLine: '#34332E',
  nightText: '#F3EFE6',
  nightMuted: '#A19D92',
  tapeNight: '#7D88FF',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { sm: 6, md: 12, lg: 20, pill: 999 } as const;
export const type = {
  display: { size: 56, weight: '900', tracking: -1.5 },
  h1: { size: 32, weight: '800', tracking: -0.5 },
  h2: { size: 22, weight: '800', tracking: -0.2 },
  body: { size: 16, weight: '400', tracking: 0 },
  small: { size: 13, weight: '500', tracking: 0.2 },
  label: { size: 12, weight: '700', tracking: 1.2 },
} as const;
/** Minimum tap target in dp/px */
export const minTap = 44;
