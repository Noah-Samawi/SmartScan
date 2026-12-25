// Konto-Hilfen: verständliche Meldungen und Rücksprung-Links aus E-Mails.

/** Adresse der Web-App. E-Mail-Links führen immer dorthin, auch wenn sie in der Mac/PC-App angefordert wurden. */
export const webUrl = (): string | undefined =>
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.['VITE_APP_URL']
  || (location.protocol.startsWith('http') ? location.origin : undefined);

export const MIN_PASSWORD = 8;

/** Beim Laden gelesen, bevor Supabase die Adresszeile aufräumt. */
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.hash.slice(1));
export const isRecoveryLink = params.get('type') === 'recovery' && params.has('access_token');
export const linkError = params.get('error_code');

export function authMessage(e: { message: string; code?: string | undefined; status?: number | undefined }): string {
  switch (e.code) {
    case 'invalid_credentials': return 'E-Mail oder Passwort stimmt nicht.';
    case 'email_not_confirmed': return 'Bitte bestätige zuerst deine E-Mail. Den Link findest du in deinem Postfach.';
    case 'user_already_exists':
    case 'email_exists': return 'Für diese E-Mail gibt es schon ein Konto. Melde dich an oder setze das Passwort zurück.';
    case 'weak_password': return `Das Passwort ist zu schwach. Nimm mindestens ${MIN_PASSWORD} Zeichen.`;
    case 'same_password': return 'Das neue Passwort muss sich vom alten unterscheiden.';
    case 'over_email_send_rate_limit': return 'Gerade wurden zu viele E-Mails verschickt. Bitte versuche es in einer Stunde noch einmal.';
    case 'over_request_rate_limit': return 'Zu viele Versuche. Bitte warte ein paar Minuten.';
    case 'email_address_not_authorized': return 'An diese Adresse kann der Server noch keine E-Mails schicken. Bitte wende dich an den Betreiber.';
    case 'email_address_invalid':
    case 'validation_failed': return 'Bitte gib eine gültige E-Mail-Adresse ein.';
    case 'signup_disabled': return 'Neue Konten sind gerade nicht möglich.';
  }
  if (/fetch|network|load failed/i.test(e.message)) return 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es gleich noch einmal.';
  return `Das hat nicht geklappt: ${e.message}`;
}
