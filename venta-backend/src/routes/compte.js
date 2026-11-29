/** Compte connecté : 2FA, sessions, adresse, suppression, logiciel */
import crypto from 'crypto';
import QRCode from 'qrcode';
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { Jeton } from '../models/Jeton.js';
import { Verification } from '../models/Verification.js';
import { Reinitialisation } from '../models/Reinitialisation.js';
import { Passage } from '../models/Passage.js';
import { Retour } from '../models/Retour.js';
import { AutorisationLogiciel } from '../models/AutorisationLogiciel.js';
import { empreinte, oublierComptes, sessionsDe } from '../services/sessions.js';
import { activerDeuxiemeFacteur, nouveauxCodesSecours, preparerDeuxiemeFacteur } from '../services/deuxiemeFacteur.js';
import { creerJeton, domaineJetable, emailValide, exigerPreuve, exigerPreuveForte, identifiant, journaliser, lireJeton, ouvrirSession, parPreuve,
  prendreJeton, prevenir, SEPT_JOURS } from '../services/comptes.js';
import { demanderReinitialisation } from '../services/reinitialisation.js';
import { envoyerMail } from '../services/mails.js';
import { appelerIllusion } from './illusionApp.js';
import { calculBorne, limite, requireSession, sendError } from '../http.js';
import { config } from '../config.js';
import { AVIS, ERROR_MESSAGES, MAILS } from '../messages.js';
import * as log from '../log.js';

const UNE_HEURE = 3600 * 1000;

// Vrai, refus envoyé, si Illusion n'a pas suivi : 503 injoignable, 502 hors 2xx
function refusIllusion(res, statut) {
  if (statut === null) sendError(res, 503, ERROR_MESSAGES.illusionUnavailable);
  else if (statut < 200 || statut >= 300) sendError(res, 502, ERROR_MESSAGES.illusionRefus);
  else return false;
  return true;
}

// Adresse remplacée ; prise entre-temps, Illusion revient à la précédente
async function remplacerAdresse(res, compte, avant, apres) {
  try {
    await User.updateOne({ id: compte.id, email: avant }, { $set: { email: apres, emailVerifieLe: new Date() }, $unset: { emailEnAttente: 1 } });
    oublierComptes();
    return true;
  } catch (error) {
    if (error.code !== 11000) throw error;
    await appelerIllusion('/api/compte/renommer', { ...compte, email: apres }, { nouvelle: avant });
    sendError(res, 409, ERROR_MESSAGES.emailPris);
    return false;
  }
}

// Lien à la nouvelle adresse ; déjà prise, son compte reçoit un avis
async function proposerAdresse(compte, nouvelle) {
  const autre = await User.findOne({ email: nouvelle }, { _id: 0, name: 1 }).lean();
  if (autre) return envoyerMail(nouvelle, MAILS.emailDejaPris(autre.name));
  if (!config.siteUrl) return log.error('[MAIL] SITE_URL absent : lien de changement d\'adresse non envoyé');
  const jeton = await creerJeton('email', compte.id, UNE_HEURE, { nouvelle, ancienne: compte.email });
  return envoyerMail(nouvelle, MAILS.changementEmail(compte.name, `${config.siteUrl}/connexion#email=${jeton}`));
}

export function setupCompteRoutes(app) {
  const sensible = [requireSession, parPreuve, calculBorne];

  // Secret en attente et son QR code ; l'actif, s'il y en a un, reste valable
  app.post('/api/auth/2fa/commencer', ...sensible, exigerPreuve, async (req, res, next) => {
    try {
      const { secret, uri } = await preparerDeuxiemeFacteur(req.compte.email);
      const svg = await QRCode.toString(uri, { type: 'svg', margin: 1 });
      res.json({ qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, secret });
    } catch (error) {
      next(error);
    }
  });

  // Un premier code active le secret ; sessions fermées, celle-ci renaît
  app.post('/api/auth/2fa/activer', ...sensible, exigerPreuve, async (req, res, next) => {
    try {
      const { compte } = req;
      if (!(await activerDeuxiemeFacteur(compte.email, String(req.body?.code ?? '').replace(/\s/g, '')))) return sendError(res, 400, ERROR_MESSAGES.codeIncorrect);
      const codesSecours = await nouveauxCodesSecours(compte.id);
      journaliser(req, compte.id, 'deuxieme-facteur-active');
      prevenir(compte, AVIS.deuxiemeFacteurActive);
      res.json({ codesSecours, ...await ouvrirSession(req, compte.id, compte.passwordHash) });
    } catch (error) {
      next(error);
    }
  });

  // Mot de passe et code redemandés ; obligatoire pour un admin
  app.post('/api/auth/2fa/desactiver', ...sensible, exigerPreuveForte, async (req, res, next) => {
    try {
      const { compte } = req;
      if (!compte.deuxiemeFacteur?.activeLe) return sendError(res, 400, ERROR_MESSAGES.deuxiemeFacteurInactif);
      if (compte.role === 'admin') return sendError(res, 403, ERROR_MESSAGES.deuxiemeFacteurAdmin);
      await User.updateOne({ id: compte.id }, { $unset: { deuxiemeFacteur: 1 } });
      oublierComptes();
      journaliser(req, compte.id, 'deuxieme-facteur-desactive');
      prevenir(compte, AVIS.deuxiemeFacteurDesactive);
      res.json({ deuxiemeFacteur: false });
    } catch (error) {
      next(error);
    }
  });

  // Dix nouveaux codes de secours, les anciens ne valent plus
  app.post('/api/auth/2fa/secours', ...sensible, exigerPreuveForte, async (req, res, next) => {
    try {
      const { compte } = req;
      if (!compte.deuxiemeFacteur?.activeLe) return sendError(res, 400, ERROR_MESSAGES.deuxiemeFacteurInactif);
      const codesSecours = await nouveauxCodesSecours(compte.id);
      journaliser(req, compte.id, 'codes-secours-renouveles');
      prevenir(compte, AVIS.codesSecours);
      res.json({ codesSecours });
    } catch (error) {
      next(error);
    }
  });

  // L'empreinte sert d'identifiant : le jeton ne se déduit pas d'elle
  app.get('/api/auth/sessions', requireSession, async (req, res, next) => {
    try {
      res.json((await sessionsDe(req.user.id)).map((s) => ({ id: s._id, appareil: s.appareil ?? 'Appareil inconnu', creeLe: s.creeLe, vuLe: s.vuLe,
        courante: s._id === req.user.session })));
    } catch (error) {
      next(error);
    }
  });

  // Une session du compte ; fermer la courante vaut déconnexion
  app.delete('/api/auth/sessions/:id', requireSession, async (req, res, next) => {
    try {
      const { deletedCount } = await Session.deleteOne({ _id: req.params.id, utilisateur: req.user.id });
      if (!deletedCount) return sendError(res, 404, ERROR_MESSAGES.sessionIntrouvable);
      oublierComptes();
      journaliser(req, req.user.id, 'session-fermee');
      res.json(req.params.id === req.user.session ? { ferme: true, deconnexion: true } : { ferme: true });
    } catch (error) {
      next(error);
    }
  });

  // Toutes les sessions du compte sauf la courante
  app.post('/api/auth/sessions/fermer-tout', requireSession, async (req, res, next) => {
    try {
      const { deletedCount } = await Session.deleteMany({ utilisateur: req.user.id, _id: { $ne: req.user.session } });
      oublierComptes();
      journaliser(req, req.user.id, 'sessions-fermees');
      res.json({ fermees: deletedCount });
    } catch (error) {
      next(error);
    }
  });

  // Lien d'une heure à la nouvelle adresse ; même réponse, libre ou prise
  const parChangementAdresse = limite(UNE_HEURE, 5, (req) => req.user.id);
  app.post('/api/auth/email', requireSession, parChangementAdresse, parPreuve, calculBorne, exigerPreuve, async (req, res, next) => {
    try {
      const nouvelle = identifiant(req.body?.nouvelle);
      const { compte } = req;
      if (!emailValide(nouvelle)) return sendError(res, 400, ERROR_MESSAGES.emailInvalid);
      if (domaineJetable(nouvelle)) return sendError(res, 400, ERROR_MESSAGES.emailJetable);
      if (nouvelle === compte.email) return sendError(res, 400, ERROR_MESSAGES.emailIdentique);
      await Jeton.deleteMany({ utilisateur: compte.id, nature: 'email' });
      await User.updateOne({ id: compte.id }, { $set: { emailEnAttente: { email: nouvelle, expireLe: new Date(Date.now() + UNE_HEURE) } } });
      res.json({ envoye: true, emailEnAttente: nouvelle });
      proposerAdresse(compte, nouvelle).catch((error) => log.error('[AUTH] changement d\'adresse :', error.message));
    } catch (error) {
      next(error);
    }
  });

  // Lien cliqué : Illusion renomme d'abord ; injoignable, rien ne change
  app.post('/api/auth/email/confirmer', limite(15 * 60 * 1000, 10), async (req, res, next) => {
    try {
      const demande = await lireJeton('email', req.body?.jeton);
      const compte = demande && await User.findOne({ id: demande.utilisateur, email: demande.donnees.ancienne }, { _id: 0, id: 1, name: 1, email: 1 }).lean();
      if (!compte) return sendError(res, 400, ERROR_MESSAGES.lienInvalide);
      const { nouvelle, ancienne } = demande.donnees;
      if (await User.exists({ email: nouvelle })) return sendError(res, 409, ERROR_MESSAGES.emailPris);
      if (refusIllusion(res, await appelerIllusion('/api/compte/renommer', compte, { nouvelle }))) return;
      if (!(await prendreJeton('email', req.body.jeton))) return sendError(res, 400, ERROR_MESSAGES.lienInvalide);
      if (!(await remplacerAdresse(res, compte, ancienne, nouvelle))) return;
      journaliser(req, compte.id, 'email-change');
      const annuler = await creerJeton('annuler-email', compte.id, SEPT_JOURS, { ancienne, nouvelle });
      res.json({ confirme: true, email: nouvelle });
      if (config.siteUrl) {
        envoyerMail(ancienne, MAILS.emailChange(compte.name, nouvelle, `${config.siteUrl}/connexion#annuler-email=${annuler}`))
          .catch((error) => log.error('[AUTH] avis de changement d\'adresse :', error.message));
      }
    } catch (error) {
      next(error);
    }
  });

  // Depuis l'ancienne adresse : rétablie (Illusion aussi), sessions fermées
  app.post('/api/auth/email/annuler', limite(15 * 60 * 1000, 10), async (req, res, next) => {
    try {
      const demande = await lireJeton('annuler-email', req.body?.jeton);
      const compte = demande && await User.findOne({ id: demande.utilisateur }, { _id: 0, id: 1, name: 1, email: 1 }).lean();
      if (!compte) return sendError(res, 400, ERROR_MESSAGES.lienInvalide);
      const { ancienne } = demande.donnees;
      if (compte.email !== ancienne) {
        if (await User.exists({ email: ancienne })) return sendError(res, 409, ERROR_MESSAGES.emailPris);
        if (refusIllusion(res, await appelerIllusion('/api/compte/renommer', compte, { nouvelle: ancienne }))) return;
        if (!(await remplacerAdresse(res, compte, compte.email, ancienne))) return;
      }
      await Promise.all([Session.deleteMany({ utilisateur: compte.id }), Jeton.deleteMany({ utilisateur: compte.id, nature: { $in: ['email', 'annuler-email'] } })]);
      oublierComptes();
      journaliser(req, compte.id, 'email-annule');
      res.json({ annule: true, deconnexion: true });
    } catch (error) {
      next(error);
    }
  });

  // Abandonne un changement d'adresse en attente
  app.delete('/api/auth/email', requireSession, async (req, res, next) => {
    try {
      await Jeton.deleteMany({ utilisateur: req.user.id, nature: 'email' });
      await User.updateOne({ id: req.user.id }, { $unset: { emailEnAttente: 1 } });
      res.json({ emailEnAttente: null });
    } catch (error) {
      next(error);
    }
  });

  // « Ce n'était pas moi » : sessions fermées, lien de nouveau mot de passe
  app.post('/api/auth/pas-moi', limite(15 * 60 * 1000, 10), async (req, res, next) => {
    try {
      const demande = await prendreJeton('pas-moi', req.body?.jeton);
      const compte = demande && await User.findOne({ id: demande.utilisateur }, { _id: 0, id: 1, email: 1, fournisseurs: 1 }).lean();
      if (!compte) return sendError(res, 400, ERROR_MESSAGES.lienInvalide);
      await Session.deleteMany({ utilisateur: compte.id });
      // Rattachés ces 7 derniers jours, peut-être par un intrus : détachés
      const recents = Object.keys(compte.fournisseurs ?? {}).filter((nom) => Date.now() - new Date(compte.fournisseurs[nom]?.lieLe) <= SEPT_JOURS);
      if (recents.length) await User.updateOne({ id: compte.id }, { $unset: Object.fromEntries(recents.map((nom) => [`fournisseurs.${nom}`, 1])) });
      oublierComptes();
      journaliser(req, compte.id, 'pas-moi');
      for (const nom of recents) journaliser(req, compte.id, `pas-moi-detache-${nom}`);
      res.json({ envoye: true, deconnexion: true });
      demanderReinitialisation(compte.email).catch((error) => log.error('[AUTH] pas moi :', error.message));
    } catch (error) {
      next(error);
    }
  });

  // Illusion efface d'abord ses données, puis le compte et ses jetons
  app.post('/api/auth/supprimer', ...sensible, exigerPreuve, async (req, res, next) => {
    try {
      const { compte } = req;
      if (compte.role === 'admin' && (await User.countDocuments({ role: 'admin' })) <= 1) return sendError(res, 409, ERROR_MESSAGES.dernierAdmin);
      if (refusIllusion(res, await appelerIllusion('/api/compte/supprimer', compte))) return;
      await User.deleteOne({ id: compte.id });
      await Promise.all([Session, Jeton, Verification, Reinitialisation, Passage].map((Modele) => Modele.deleteMany({ utilisateur: compte.id })));
      await Retour.deleteMany({ compte: compte.id });
      oublierComptes();
      journaliser(req, compte.id, 'compte-supprime');
      res.json({ supprime: true, deconnexion: true });
      envoyerMail(compte.email, MAILS.compteSupprime(compte.name)).catch((error) => log.error('[AUTH] suppression :', error.message));
    } catch (error) {
      next(error);
    }
  });

  // Ovrane.exe par le navigateur : code de 2 min lié au défi PKCE du logiciel
  const parAutorisation = limite(15 * 60 * 1000, 10, (req) => req.user.id);
  app.post('/api/auth/logiciel/autoriser', requireSession, parAutorisation, async (req, res, next) => {
    try {
      const { challenge, appareil } = req.body || {};
      if (typeof challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return sendError(res, 400, ERROR_MESSAGES.logicielInvalide);
      const compte = await User.findOne({ id: req.user.id }, { _id: 1, id: 1, email: 1, emailVerifieLe: 1, etat: 1 }).lean();
      if (!compte?.email) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      if (compte.etat === 'suspendu') return sendError(res, 403, ERROR_MESSAGES.compteSuspendu);
      if (!compte.emailVerifieLe) return sendError(res, 403, ERROR_MESSAGES.illusionEmailNonVerifie);
      const code = crypto.randomBytes(24).toString('base64url');
      const maintenant = new Date();
      // Nom du poste affiché par Illusion : sans caractère de contrôle, 60 au plus
      const poste = typeof appareil === 'string' ? appareil.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60) : '';
      await AutorisationLogiciel.create({ codeHash: empreinte(code), challenge, compte: compte._id, appareil: poste, creeLe: maintenant,
        expireLe: new Date(maintenant.getTime() + 2 * 60 * 1000), utilise: false });
      journaliser(req, compte.id, 'logiciel-autorise');
      res.json({ code });
    } catch (error) {
      next(error);
    }
  });
}
