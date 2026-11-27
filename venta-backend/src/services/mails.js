/** E-mails par l'API de Brevo ; sans clé ni expéditeur, rien ne part */
import { config } from '../config.js';
import * as log from '../log.js';

// MAIL_FROM s'écrit « Nom <adresse> » ou l'adresse seule
function expediteurDe(texte) {
  const forme = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+)>\s*$/.exec(texte);
  return forme ? { ...(forme[1] ? { name: forme[1] } : {}), email: forme[2] } : { email: texte.trim() };
}

export async function envoyerMail(destinataire, { sujet, texte, html }) {
  const { brevoKey, expediteur } = config.mails;
  if (!brevoKey || !expediteur) {
    log.error('[MAIL] BREVO_API_KEY ou MAIL_FROM absent : e-mail non envoyé');
    return false;
  }
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: expediteurDe(expediteur), to: [{ email: destinataire }], subject: sujet, htmlContent: html, textContent: texte }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) log.error(`[MAIL] Brevo refuse l'envoi (${response.status}) :`, (await response.text().catch(() => '')).slice(0, 300));
    return response.ok;
  } catch (error) {
    log.error('[MAIL] Brevo injoignable :', error.message);
    return false;
  }
}
