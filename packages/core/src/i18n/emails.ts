/** Email templates (externalized, localized). Plain text bodies; links are appended by the sender. */
export type EmailTemplate = 'auth_code' | 'join_confirmed' | 'challenge_starting' | 'first_run_accepted' | 'progress_reminder' | 'result_ready' | 'next_week_invite' | 'run_rejected' | 'payment_failed' | 'reward_issued' | 'challenge_cancelled';

type T = { subject: string; body: string };
export const emailTemplates: Record<'en' | 'de', Record<EmailTemplate, T>> = {
  en: {
    auth_code: { subject: 'Your {brand} code: {code}', body: 'Your sign-in code is {code}. It expires in 10 minutes. If you didn’t ask for it, you can ignore this email.' },
    join_confirmed: { subject: 'You’re in: {challenge}', body: 'Your goal is {goal}. The challenge runs from {start} to {end} ({zone}). Start whenever you’re ready.' },
    challenge_starting: { subject: '{challenge} starts {start}', body: 'Your goal this week: {goal}. Any run after the start counts.' },
    first_run_accepted: { subject: 'Your first run counted', body: '{distance} counted toward {challenge}. You’re on the board.' },
    progress_reminder: { subject: '{challenge}: {left} to go', body: 'You have {left} left and until {end}. A short run still moves you forward. Only run if it feels right today.' },
    result_ready: { subject: 'Your week with {crew} is in', body: 'You ran {distance}. Goal: {goal}. See your result and pick next week’s goal.' },
    next_week_invite: { subject: 'Next week with {crew}', body: '{challenge} starts {start}. Choose a goal that fits your week.' },
    run_rejected: { subject: 'One of your runs didn’t count', body: 'Reason: {reason}. If you think this is wrong, you can ask for another look in the app.' },
    payment_failed: { subject: 'Your test-money entry didn’t go through', body: 'The sandbox payment for {challenge} failed. No money was taken. You can try again before entry closes.' },
    reward_issued: { subject: 'Your reward from {sponsor}', body: 'You finished {challenge}. Your reward: {reward}.' },
    challenge_cancelled: { subject: '{challenge} was cancelled', body: 'This challenge was cancelled. Reason: {reason}. Any entry is refunded in full.' },
  },
  de: {
    auth_code: { subject: 'Dein {brand}-Code: {code}', body: 'Dein Anmeldecode ist {code}. Er läuft in 10 Minuten ab. Wenn du ihn nicht angefordert hast, ignoriere diese E-Mail.' },
    join_confirmed: { subject: 'Du bist dabei: {challenge}', body: 'Dein Ziel ist {goal}. Die Challenge läuft von {start} bis {end} ({zone}). Leg los, wann du willst.' },
    challenge_starting: { subject: '{challenge} beginnt {start}', body: 'Dein Ziel diese Woche: {goal}. Jeder Lauf nach dem Start zählt.' },
    first_run_accepted: { subject: 'Dein erster Lauf zählt', body: '{distance} wurden für {challenge} gezählt. Du bist dabei.' },
    progress_reminder: { subject: '{challenge}: noch {left}', body: 'Dir fehlen noch {left}, und du hast Zeit bis {end}. Auch ein kurzer Lauf bringt dich weiter. Lauf nur, wenn es sich heute gut anfühlt.' },
    result_ready: { subject: 'Deine Woche mit {crew} ist ausgewertet', body: 'Du bist {distance} gelaufen. Ziel: {goal}. Sieh dir dein Ergebnis an und wähle das Ziel für nächste Woche.' },
    next_week_invite: { subject: 'Nächste Woche mit {crew}', body: '{challenge} beginnt {start}. Wähle ein Ziel, das zu deiner Woche passt.' },
    run_rejected: { subject: 'Ein Lauf wurde nicht gezählt', body: 'Grund: {reason}. Wenn du das für falsch hältst, kannst du in der App eine erneute Prüfung anfordern.' },
    payment_failed: { subject: 'Dein Testgeld-Startgeld ist nicht durchgegangen', body: 'Die Sandbox-Zahlung für {challenge} ist fehlgeschlagen. Es wurde kein Geld abgebucht. Du kannst es erneut versuchen, bevor die Anmeldung schließt.' },
    reward_issued: { subject: 'Deine Belohnung von {sponsor}', body: 'Du hast {challenge} geschafft. Deine Belohnung: {reward}.' },
    challenge_cancelled: { subject: '{challenge} wurde abgesagt', body: 'Diese Challenge wurde abgesagt. Grund: {reason}. Ein Startgeld wird vollständig erstattet.' },
  },
};

export function renderEmail(lang: string, tpl: EmailTemplate, vars: Record<string, string | number>): T {
  const l = lang.startsWith('de') ? 'de' : 'en';
  const t = emailTemplates[l][tpl];
  const f = (s: string) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
  return { subject: f(t.subject), body: f(t.body) };
}
