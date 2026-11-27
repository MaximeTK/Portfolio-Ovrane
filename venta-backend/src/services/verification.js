/** Vérification d'e-mail : lien de 24 h et code de 30 min */
import crypto from 'crypto';
import { User } from '../models/User.js';
import { Verification } from '../models/Verification.js';
import { empreinte, estJeton, nouveauJeton } from './sessions.js';
import { envoyerMail } from './mails.js';
import { egal, signataire } from '../http.js';
import { config } from '../config.js';
import { MAILS } from '../messages.js';
import * as log from '../log.js';

const DUREE_LIEN = 24 * 3600 * 1000;
const DUREE_CODE = 30 * 60 * 1000;
// Six chiffres se devinent hors ligne : la base garde une signature du serveur
const signerCode = signataire('code-verification');

// Envoie lien et code à l'adresse du compte ; seul le dernier envoi vaut
export async function demanderVerification({ id, name, email }) {
  if (!email) return false;
  if (!config.siteUrl) {
    log.error('[MAIL] SITE_URL absent : lien de vérification non envoyé');
    return false;
  }
  await Verification.deleteMany({ utilisateur: id });
  const jeton = nouveauJeton();
  const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
  const maintenant = new Date();
  await Verification.create({ _id: empreinte(jeton), utilisateur: id, email, code: signerCode(`${id}:${code}`), codeExpireLe: new Date(maintenant.getTime() + DUREE_CODE),
    essais: 0, creeLe: maintenant, expireLe: new Date(maintenant.getTime() + DUREE_LIEN) });
  // Dans le fragment : le jeton n'atteint jamais un serveur ni ses journaux
  return envoyerMail(email, MAILS.verification(name, `${config.siteUrl}/connexion#verif=${jeton}`, code));
}

// Date du dernier envoi au compte, pour espacer les renvois
export async function dernierEnvoi(utilisateur) {
  return (await Verification.findOne({ utilisateur }, { _id: 0, creeLe: 1 }).lean())?.creeLe ?? null;
}

// Un essai de plus sur le code du dernier envoi ; bon, l'adresse est prouvée
export async function verifierCode(utilisateur, code) {
  const saisi = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(saisi)) return false;
  const demande = await Verification.findOneAndUpdate(
    { utilisateur, codeExpireLe: { $gt: new Date() }, essais: { $lt: 5 } },
    { $inc: { essais: 1 } },
    { returnDocument: 'after' },
  ).lean();
  if (!demande || !egal(demande.code, signerCode(`${utilisateur}:${saisi}`))) return false;
  await Verification.deleteOne({ _id: demande._id });
  const { matchedCount } = await User.updateOne({ id: utilisateur, email: demande.email }, { $set: { emailVerifieLe: new Date() } });
  return matchedCount > 0;
}

// Consomme le lien et vérifie l'adresse si c'est toujours celle du compte
export async function verifier(jeton) {
  if (!estJeton(jeton)) return false;
  const demande = await Verification.findOneAndDelete({ _id: empreinte(jeton), expireLe: { $gt: new Date() } }).lean();
  if (!demande) return false;
  const { matchedCount } = await User.updateOne({ id: demande.utilisateur, email: demande.email }, { $set: { emailVerifieLe: new Date() } });
  return matchedCount > 0;
}
