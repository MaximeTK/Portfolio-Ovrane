/** Comptes : identifiants, sessions, preuves, jetons, journal et avis */
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { Jeton } from '../models/Jeton.js';
import { JournalSecurite } from '../models/JournalSecurite.js';
import { creerSession, empreinte, estJeton, nouveauJeton, revoquerSession } from './sessions.js';
import { compterVisite, profilPublic } from './utilisateurs.js';
import { marquerAppareil } from './appareils.js';
import { facteurValide } from './deuxiemeFacteur.js';
import { envoyerMail } from './mails.js';
import { signerVoix } from './voix.js';
import { ipClient, limite, sendError } from '../http.js';
import { config } from '../config.js';
import { AVIS, ERROR_MESSAGES, FOURNISSEURS, MAILS, MISC_MESSAGES } from '../messages.js';
import * as log from '../log.js';

const DIX_MINUTES = 10 * 60 * 1000;
export const SEPT_JOURS = 7 * 24 * 3600 * 1000;
// Version des conditions acceptées : date en vigueur affichée sur /conditions
export const VERSION_CONDITIONS = '2026-11-27';

// Pseudo et e-mail comparés sans casse ni espaces doublés
export const identifiant = (valeur) => String(valeur ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
// Longueur bornée avant la regex, quadratique sur une longue suite de points
export const emailValide = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const sessionRecue = (req) => req.get('x-ovrane-session');

// Fournisseurs d'adresses jetables connus ; leurs sous-domaines aussi
const JETABLES = ['yopmail.com', 'yopmail.fr', 'yopmail.net', 'mailinator.com', 'guerrillamail.com', 'guerrillamail.info', 'sharklasers.com',
  'grr.la', '10minutemail.com', '10minutemail.net', 'temp-mail.org', 'temp-mail.io', 'tempmail.com', 'tempmail.net', 'tempail.com', 'tempr.email',
  'throwawaymail.com', 'trashmail.com', 'trashmail.de', 'getnada.com', 'maildrop.cc', 'dispostable.com', 'fakeinbox.com', 'mailnesia.com',
  'mohmal.com', 'emailondeck.com', 'discard.email', 'jetable.org', 'mail-temporaire.fr', 'moakt.com', 'mytemp.email', 'burnermail.io', 'mail.tm'];

export function domaineJetable(email) {
  const domaine = email.slice(email.lastIndexOf('@') + 1);
  return JETABLES.some((jetable) => domaine === jetable || domaine.endsWith(`.${jetable}`));
}

// Champs lus pour la vue du compte
export const PROJECTION_COMPTE = { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1, photo: 1, role: 1, etat: 1,
  'deuxiemeFacteur.activeLe': 1, fournisseurs: 1, passwordHash: 1, emailEnAttente: 1 };

// Ce que le site voit du compte : ni secret ni empreinte
export function compteVu(user) {
  return {
    pseudo: user.name,
    email: user.email,
    emailVerifie: Boolean(user.emailVerifieLe),
    ...(user.photo ? { photo: user.photo } : {}),
    role: user.role === 'admin' ? 'admin' : 'utilisateur',
    etat: user.etat === 'suspendu' ? 'suspendu' : 'actif',
    deuxiemeFacteur: Boolean(user.deuxiemeFacteur?.activeLe),
    fournisseurs: Object.keys(user.fournisseurs ?? {}),
    motDePasse: Boolean(user.passwordHash),
    emailEnAttente: user.emailEnAttente?.expireLe > new Date() ? user.emailEnAttente.email : null,
  };
}

// L'accueil part signé : la voix du serveur ne lit que ses propres textes
const dit = (reply) => ({ reply, voix: signerVoix(reply) });
export const accueil = (user) => ({ ...dit(MISC_MESSAGES.welcomeBack(user.name)), userProfile: profilPublic(user, false), activeUserId: user.id });
export const bienvenue = (user) => ({ ...dit(MISC_MESSAGES.welcomeNew(user.name)), userProfile: profilPublic(user), activeUserId: user.id });
// Compteurs et listes d'un profil neuf, visite d'arrivée comptée
export const neuf = () => ({ visitCount: 1, lastVisit: new Date(), ipHashes: [], visitedLinks: [], preferences: {}, messageCount: 0, conversations: [] });

// « Navigateur · Système » d'un user-agent, sans version ni détail
export function libelleAppareil(ua = '') {
  const navigateur = [[/Edg(e|iOS|A)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/Firefox\/|FxiOS/, 'Firefox'], [/SamsungBrowser/, 'Samsung Internet'],
    [/Chrome\/|CriOS/, 'Chrome'], [/Safari\//, 'Safari']].find(([motif]) => motif.test(ua))?.[1];
  // iOS se dit « like Mac OS X », Android porte « Linux » : testés avant
  const systeme = [[/Windows/, 'Windows'], [/iPhone|iPad|iPod/, 'iOS'], [/Android/, 'Android'], [/CrOS/, 'ChromeOS'],
    [/Mac OS X|Macintosh/, 'macOS'], [/Linux/, 'Linux']].find(([motif]) => motif.test(ua))?.[1];
  return [navigateur, systeme].filter(Boolean).join(' · ') || 'Appareil inconnu';
}

// Nouvelle session et marque d'appareil ; celle reçue est révoquée (rotation)
export async function ouvrirSession(req, utilisateur, passwordHash, { libelle = libelleAppareil(req.get('user-agent')), preuve = true } = {}) {
  await revoquerSession(sessionRecue(req));
  return { session: await creerSession(utilisateur, { appareil: libelle, preuve }), appareil: marquerAppareil(utilisateur, passwordHash) };
}

// Connexion aboutie : visite comptée, session prouvée, compte vu par le site
export async function connecter(req, compte) {
  const user = await compterVisite(compte.id);
  const vue = await User.findOne({ id: compte.id }, PROJECTION_COMPTE).lean();
  return { ...accueil(user), ...await ouvrirSession(req, compte.id, compte.passwordHash), compte: compteVu(vue) };
}

// Jeton neuf d'une nature pour un compte, valable `duree` ms
export async function creerJeton(nature, utilisateur, duree, donnees) {
  const jeton = nouveauJeton();
  const maintenant = new Date();
  await Jeton.create({ _id: empreinte(jeton), nature, utilisateur, ...(donnees ? { donnees } : {}), essais: 0, creeLe: maintenant,
    expireLe: new Date(maintenant.getTime() + duree) });
  return jeton;
}

// Jeton encore valable de cette nature, lu sans le consommer ; null sinon
export async function lireJeton(nature, jeton) {
  return estJeton(jeton) ? Jeton.findOne({ _id: empreinte(jeton), nature, expireLe: { $gt: new Date() } }).lean() : null;
}

// Jeton encore valable de cette nature, consommé d'un seul geste ; null sinon
export async function prendreJeton(nature, jeton) {
  return estJeton(jeton) ? Jeton.findOneAndDelete({ _id: empreinte(jeton), nature, expireLe: { $gt: new Date() } }).lean() : null;
}

// Un essai de plus sur un jeton, cinq au plus ; null s'il est épuisé
export async function essayerJeton(nature, jeton) {
  if (!estJeton(jeton)) return null;
  return Jeton.findOneAndUpdate({ _id: empreinte(jeton), nature, expireLe: { $gt: new Date() }, essais: { $lt: 5 } },
    { $inc: { essais: 1 } }, { returnDocument: 'after' }).lean();
}

// Une ligne au journal de sécurité ; sans requête, une commande du serveur
export function journaliser(req, compte, action, auteur = compte) {
  return JournalSecurite.create({ compte, action, auteur, ip: req ? ipClient(req) : null, appareil: req ? libelleAppareil(req.get('user-agent')) : 'serveur',
    date: new Date() }).catch((error) => log.error('[JOURNAL]', action, ':', error.message));
}

// Avis de sécurité par e-mail, après la réponse ; `pasMoi` si la personne a agi
export function prevenir(compte, avis, pasMoi = true) {
  return (async () => {
    const lien = pasMoi && config.siteUrl ? `${config.siteUrl}/connexion#pas-moi=${await creerJeton('pas-moi', compte.id, SEPT_JOURS)}` : null;
    await envoyerMail(compte.email, MAILS.avis(compte.name, avis, lien));
  })().catch((error) => log.error('[MAIL] avis :', error.message));
}

// Identité de fournisseur rattachée ; faux si un autre compte l'a déjà
export async function lierFournisseur(req, compte, fournisseur, { sub, email, garantie }) {
  const maintenant = new Date();
  // Garantie et identique à celle du compte : l'adresse est prouvée du même coup
  const prouvee = garantie && email === compte.email && !compte.emailVerifieLe ? { emailVerifieLe: maintenant } : {};
  try {
    await User.updateOne({ id: compte.id }, { $set: { [`fournisseurs.${fournisseur}`]: { sub, email, lieLe: maintenant }, ...prouvee } });
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
  journaliser(req, compte.id, `rattache-${fournisseur}`);
  prevenir(compte, AVIS.fournisseurRattache(FOURNISSEURS[fournisseur]));
  return true;
}

// Rôle admin donné par une commande du serveur, à une adresse prouvée seulement
export async function nommerAdmin(email) {
  const compte = await User.findOne({ email: identifiant(email) }, { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1, role: 1 }).lean();
  if (!compte) return 'inconnu';
  if (!compte.emailVerifieLe) return 'non-verifie';
  if (compte.role === 'admin') return 'deja';
  await User.updateOne({ id: compte.id }, { $set: { role: 'admin' } });
  await Promise.all([journaliser(null, compte.id, 'role-admin', 'serveur'), prevenir(compte, AVIS.roleAdmin, false)]);
  return 'nomme';
}

// Mot de passe et code : le code à part, ou collé à la fin par un ancien client
async function motDePasseEtCode(compte, motDePasse, code) {
  const facteur = Boolean(compte.deuxiemeFacteur?.activeLe);
  const colle = facteur && code === undefined;
  const essai = colle ? motDePasse.slice(0, -6) : motDePasse;
  if (!compte.passwordHash || !(await bcrypt.compare(essai, compte.passwordHash))) return false;
  return !facteur || facteurValide(compte, colle ? motDePasse.slice(-6) : code);
}

// Cinq preuves ratées (401) par compte et quart d'heure, toutes actions
export const parPreuve = limite(15 * 60 * 1000, 5, (req) => req.user.id, {
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
});

// Action sensible : mot de passe (et code), ou session prouvée < 10 min
const preuve = (forte) => async (req, res, next) => {
  try {
    const compte = await User.findOne({ id: req.user.id }, { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1, passwordHash: 1,
      deuxiemeFacteur: 1, role: 1, etat: 1, fournisseurs: 1 }).lean();
    if (!compte?.email) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
    const { code } = req.body || {};
    const motDePasse = req.body?.motDePasse || req.body?.actuel;
    const recente = Date.now() - (req.user.preuveLe ?? 0) < DIX_MINUTES;
    let prouvee;
    if (motDePasse) prouvee = typeof motDePasse === 'string' && await motDePasseEtCode(compte, motDePasse, code);
    // Forte, sans mot de passe saisi : compte qui n'en a pas, session récente, code
    else if (forte) prouvee = !compte.passwordHash && recente && (!compte.deuxiemeFacteur?.activeLe || await facteurValide(compte, code));
    else prouvee = recente;
    const refus = motDePasse || code ? 'preuveInvalide' : compte.passwordHash ? 'preuveRequise' : 'preuveReconnexion';
    if (!prouvee) return res.status(401).json({ error: ERROR_MESSAGES[refus], preuve: true });
    // Prouvée ici : les actions suivantes s'en passent pendant 10 minutes
    if (motDePasse) await Session.updateOne({ _id: req.user.session }, { $set: { preuveLe: new Date() } });
    req.compte = compte;
    next();
  } catch (error) {
    next(error);
  }
};
export const exigerPreuve = preuve(false);
export const exigerPreuveForte = preuve(true);
