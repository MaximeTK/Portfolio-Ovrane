/** Connexion par Google et Microsoft : OpenID Connect, PKCE, état, nonce */
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import * as client from 'openid-client';
import { User } from '../models/User.js';
import { Jeton } from '../models/Jeton.js';
import { lireSession } from '../services/sessions.js';
import { demanderVerification } from '../services/verification.js';
import { bienvenue, compteVu, connecter, creerJeton, emailValide, essayerJeton, exigerPreuve, identifiant, journaliser, lierFournisseur, neuf,
  ouvrirSession, parPreuve, prendreJeton, prevenir, SEPT_JOURS, sessionRecue, VERSION_CONDITIONS } from '../services/comptes.js';
import { calculBorne, limite, requireSession, sendError } from '../http.js';
import { config } from '../config.js';
import { AVIS, ERROR_MESSAGES, FOURNISSEURS } from '../messages.js';
import * as log from '../log.js';

const DIX_MINUTES = 10 * 60 * 1000;
const CINQ_MINUTES = 5 * 60 * 1000;
const EMETTEURS = { google: 'https://accounts.google.com', microsoft: 'https://login.microsoftonline.com/common/v2.0' };
// Champs lus d'un compte qui entre par un fournisseur
const PROJECTION = { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1, passwordHash: 1, deuxiemeFacteur: 1, etat: 1 };

// Fournisseurs dont les deux variables sont posées, avec l'adresse du site
const actifs = () => Object.keys(EMETTEURS).filter((nom) => config.oauth[nom].id && config.oauth[nom].secret && config.siteUrl);
const retourDe = (nom) => `${config.siteUrl}/auth/${nom}/retour`;

// Découverte une fois par fournisseur et identifiant ; un échec se retente
const configurations = new Map();
function configuration(nom) {
  const { id, secret } = config.oauth[nom];
  const cle = `${nom}:${id}`;
  if (!configurations.has(cle)) {
    const promesse = client.discovery(new URL(EMETTEURS[nom]), id, secret).then((configuree) => {
      // Signature du jeton d'identité vérifiée par les clés publiées du fournisseur
      client.enableNonRepudiationChecks(configuree);
      return configuree;
    });
    promesse.catch(() => configurations.delete(cle));
    configurations.set(cle, promesse);
  }
  return configurations.get(cle);
}

// Code échangé contre le jeton d'identité : état, PKCE, nonce, signature
async function identiteDe(fournisseur, { verificateur, nonce }, code, etat) {
  try {
    const configuree = await configuration(fournisseur);
    const retour = new URL(retourDe(fournisseur));
    retour.searchParams.set('code', code);
    retour.searchParams.set('state', etat);
    // L'état lie déjà ce fournisseur : l'émetteur qu'il exige est le sien
    const metadonnees = configuree.serverMetadata();
    if (metadonnees.authorization_response_iss_parameter_supported) retour.searchParams.set('iss', metadonnees.issuer);
    const jetons = await client.authorizationCodeGrant(configuree, retour, { pkceCodeVerifier: verificateur, expectedState: etat, expectedNonce: nonce,
      idTokenExpected: true });
    const { sub, email, email_verified: verifiee, xms_edov: domaineVerifie, name } = jetons.claims();
    const adresse = identifiant(email);
    // Microsoft ne garantit l'adresse que par xms_edov ; Google par email_verified
    return { sub, email: emailValide(adresse) ? adresse : '', garantie: verifiee === true || domaineVerifie === true, nom: String(name ?? '') };
  } catch (error) {
    log.warn(`[OAUTH] Retour ${fournisseur} refusé :`, error.code || error.message);
    return null;
  }
}

// Pseudo tiré du nom donné par le fournisseur, sans accents, sinon de l'adresse
function pseudoDe({ nom, email }) {
  const propre = (texte) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9\s\-_]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
  return propre(nom) || propre(email.split('@')[0]) || 'Ovrane';
}

// Compte neuf d'après le fournisseur ; null si son adresse vient d'être prise
async function creerCompte(fournisseur, identite) {
  const pseudo = pseudoDe(identite);
  const idDe = (nom) => crypto.createHash('sha256').update(`name:${identifiant(nom)}`).digest('hex').slice(0, 16);
  let name = pseudo;
  // Ni un pseudo pris, ni l'identifiant né d'un pseudo changé depuis
  for (let essai = 0; essai < 5 && await User.exists({ $or: [{ nameNormalized: identifiant(name) }, { id: idDe(name) }] }); essai += 1) {
    name = `${pseudo} ${crypto.randomInt(1000, 10000)}`;
  }
  const nameNormalized = identifiant(name);
  const maintenant = new Date();
  const user = { name, nameNormalized, id: idDe(name), email: identite.email,
    passwordHash: null, ...neuf(), conditionsAccepteesLe: maintenant, conditionsVersion: VERSION_CONDITIONS,
    fournisseurs: { [fournisseur]: { sub: identite.sub, email: identite.email, lieLe: maintenant } },
    ...(identite.garantie ? { emailVerifieLe: maintenant } : { verifierAvantLe: new Date(maintenant.getTime() + SEPT_JOURS) }) };
  try {
    await User.create(user);
    return user;
  } catch (error) {
    if (error.code === 11000) return null;
    throw error;
  }
}

// Compte trouvé : suspendu refusé, sinon l'étape du code ou la session
async function entrer(req, res, compte, lier) {
  if (compte.etat === 'suspendu') return sendError(res, 403, ERROR_MESSAGES.compteSuspendu);
  if (compte.deuxiemeFacteur?.activeLe) return res.json({ deuxiemeFacteur: true, etape: await creerJeton('etape', compte.id, CINQ_MINUTES, lier && { lier }) });
  if (lier && !(await lierFournisseur(req, compte, lier.fournisseur, lier))) return sendError(res, 409, ERROR_MESSAGES.oauthAutreCompte);
  res.json(await connecter(req, compte));
}

export function setupOauthRoutes(app) {
  const parIp = limite(15 * 60 * 1000, 10);
  // Rattacher : compte connecté et preuve récente, comme un geste sensible
  const pourRattacher = (etape) => (req, res, next) => (req.body?.mode === 'rattacher' ? etape(req, res, next) : next());

  app.get('/api/auth/oauth/fournisseurs', (req, res) => res.json(actifs()));

  // État, vérificateur PKCE, nonce et accord des conditions gardés 10 minutes
  app.post('/api/auth/oauth/debut', parIp, ...[requireSession, parPreuve, calculBorne, exigerPreuve].map(pourRattacher), async (req, res, next) => {
    try {
      const { fournisseur, mode, conditions } = req.body || {};
      if (!actifs().includes(fournisseur) || !['connexion', 'rattacher'].includes(mode)) return sendError(res, 400, ERROR_MESSAGES.oauthInconnu);
      const configuree = await configuration(fournisseur);
      const verificateur = client.randomPKCECodeVerifier();
      const nonce = client.randomNonce();
      const etat = await creerJeton('oauth', mode === 'rattacher' ? req.user.id : null, DIX_MINUTES,
        { fournisseur, mode, verificateur, nonce, conditions: conditions === true });
      const url = client.buildAuthorizationUrl(configuree, { redirect_uri: retourDe(fournisseur), scope: 'openid email profile', state: etat, nonce,
        code_challenge: await client.calculatePKCECodeChallenge(verificateur), code_challenge_method: 'S256', prompt: 'select_account' });
      res.json({ url: url.href });
    } catch (error) {
      next(error);
    }
  });

  // Retour : connexion, rattachement, liaison demandée ou compte neuf
  app.post('/api/auth/oauth/retour', parIp, async (req, res, next) => {
    try {
      const { fournisseur, code, state } = req.body || {};
      const demande = typeof code === 'string' && code.length <= 4096 ? await prendreJeton('oauth', state) : null;
      if (!demande || demande.donnees.fournisseur !== fournisseur || !actifs().includes(fournisseur)) return sendError(res, 400, ERROR_MESSAGES.oauthInvalide);
      const identite = await identiteDe(fournisseur, demande.donnees, code, state);
      if (!identite?.sub) return sendError(res, 400, ERROR_MESSAGES.oauthInvalide);
      const lie = await User.findOne({ [`fournisseurs.${fournisseur}.sub`]: identite.sub }, PROJECTION).lean();

      if (demande.donnees.mode === 'rattacher') {
        // Le retour arrive dans la session qui a demandé le rattachement
        if ((await lireSession(sessionRecue(req)))?.utilisateur !== demande.utilisateur) return sendError(res, 400, ERROR_MESSAGES.oauthInvalide);
        if (lie && lie.id !== demande.utilisateur) return sendError(res, 409, ERROR_MESSAGES.oauthAutreCompte);
        const compte = await User.findOne({ id: demande.utilisateur }, PROJECTION).lean();
        if (!compte) return sendError(res, 400, ERROR_MESSAGES.oauthInvalide);
        if (!lie && !(await lierFournisseur(req, compte, fournisseur, identite))) return sendError(res, 409, ERROR_MESSAGES.oauthAutreCompte);
        return res.json({ rattache: true });
      }

      if (lie) return entrer(req, res, lie);
      if (!identite.email) return sendError(res, 400, ERROR_MESSAGES.oauthSansEmail);
      // Adresse déjà inscrite : son mot de passe, une fois, rattache ce fournisseur
      const existant = await User.findOne({ email: identite.email }, { _id: 0, id: 1, passwordHash: 1 }).lean();
      if (existant && !existant.passwordHash) return sendError(res, 409, ERROR_MESSAGES.oauthAutreMethode);
      if (existant) return res.json({ lier: await creerJeton('oauth-lier', existant.id, DIX_MINUTES, { fournisseur, ...identite }), email: identite.email });
      if (demande.donnees.conditions !== true) return res.status(409).json({ error: ERROR_MESSAGES.oauthSansCompte, erreur: ERROR_MESSAGES.oauthSansCompte });

      const user = await creerCompte(fournisseur, identite);
      if (!user) return sendError(res, 409, ERROR_MESSAGES.accountTaken);
      res.json({ ...bienvenue(user), ...await ouvrirSession(req, user.id, null), compte: compteVu(user) });
      // Adresse non garantie : la vérification habituelle, sept jours pour la prouver
      if (!identite.garantie) demanderVerification(user).catch((error) => log.error('[OAUTH] vérification :', error.message));
    } catch (error) {
      next(error);
    }
  });

  // Mot de passe Ovrane du compte de cette adresse, une fois, puis connexion
  app.post('/api/auth/oauth/lier', parIp, calculBorne, async (req, res, next) => {
    try {
      const { jeton, motDePasse } = req.body || {};
      const demande = await essayerJeton('oauth-lier', jeton);
      const compte = demande && await User.findOne({ id: demande.utilisateur }, PROJECTION).lean();
      if (!compte) return sendError(res, 400, ERROR_MESSAGES.oauthInvalide);
      if (typeof motDePasse !== 'string' || !compte.passwordHash || !(await bcrypt.compare(motDePasse, compte.passwordHash))) {
        return sendError(res, 401, ERROR_MESSAGES.invalidCredentials);
      }
      await Jeton.deleteOne({ _id: demande._id });
      await entrer(req, res, compte, demande.donnees);
    } catch (error) {
      next(error);
    }
  });

  // Le dernier moyen de connexion ne part que s'il reste un mot de passe
  app.delete('/api/auth/oauth/:fournisseur', requireSession, async (req, res, next) => {
    try {
      const { fournisseur } = req.params;
      if (!Object.hasOwn(EMETTEURS, fournisseur)) return sendError(res, 404, ERROR_MESSAGES.notFound);
      const compte = await User.findOne({ id: req.user.id }, { _id: 0, id: 1, name: 1, email: 1, passwordHash: 1, fournisseurs: 1 }).lean();
      if (!compte?.email) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      const restants = Object.keys(compte.fournisseurs ?? {}).filter((nom) => nom !== fournisseur);
      if (compte.fournisseurs?.[fournisseur]) {
        if (!compte.passwordHash && !restants.length) return sendError(res, 409, ERROR_MESSAGES.dernierMoyen);
        await User.updateOne({ id: compte.id }, { $unset: { [`fournisseurs.${fournisseur}`]: 1 } });
        journaliser(req, compte.id, `detache-${fournisseur}`);
        prevenir(compte, AVIS.fournisseurDetache(FOURNISSEURS[fournisseur]));
      }
      res.json({ fournisseurs: restants });
    } catch (error) {
      next(error);
    }
  });
}
