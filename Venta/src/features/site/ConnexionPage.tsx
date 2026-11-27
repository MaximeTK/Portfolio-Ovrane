'use client';

import { useEffect, useId, useState } from 'react';
import { BOUTON_CREUX, BOUTON_PLEIN, ETIQUETTE, Info, LIEN, PageSite } from './elements';
import { Verre } from '@/features/fenetres/Verre';
import type { EnvoiAuth } from '@/features/chat/useChatController';
import { PAGE_DEPART } from '@/features/illusion/pages/liste';
import { ouvrirIllusion } from '@/features/illusion/partage/LienIllusion';
import { effacerBrouillons } from '@/features/illusion/stockage';
import { FOURNISSEURS, INDISPONIBLE } from '@/lib/messages';
import { lireJson, posterJson } from '@/lib/reseau';
import { reprendreRetour } from '@/lib/retour';

type Mode = 'login' | 'register' | 'oubli' | 'reinit' | 'code' | 'lier';
type Compte = { pseudo: string; email: string; emailVerifie?: boolean };
// Compte Google ou Microsoft dont l'adresse a déjà un compte Ovrane
type Lien = { jeton: string; adresse: string; fournisseur: string };

const VIDES = { identifier: '', pseudo: '', email: '', password: '', code: '' };
const TITRES: Record<Mode, string> = {
  login: 'Connexion', register: 'Créer un compte', oubli: 'Mot de passe oublié', reinit: 'Nouveau mot de passe', code: 'Double authentification', lier: 'Rattacher le compte',
};
const BOUTONS: Record<Mode, string> = {
  login: 'Se connecter', register: 'Créer mon compte', oubli: 'Envoyer le lien', reinit: 'Changer le mot de passe', code: 'Valider', lier: 'Rattacher et se connecter',
};
// Liens reçus par e-mail ou du retour de Google : ôtés de l'adresse dès l'arrivée
const FRAGMENTS = ['verif', 'reinit', 'email', 'annuler-email', 'pas-moi', 'lier', 'etape', 'inscription'];
// Secondes imposées entre deux envois du code de vérification
const ECART_RENVOI = 60;

// POST JSON vers le relai ; l'erreur du backend devient celle de l'action
async function poster<T = unknown>(chemin: string, corps: object = {}) {
  const res = await posterJson(chemin, corps).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(data?.error || INDISPONIBLE);
  return data as T;
}

function Champ({ label, aide, ...input }: { label: string; aide?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={ETIQUETTE}>{label}{input.required !== false && <span aria-hidden="true" className="text-red-300"> *</span>}</label>
      <input
        id={id}
        required
        aria-describedby={aide ? `${id}-aide` : undefined}
        className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3.5 py-3 text-sm text-white transition hover:border-white/30"
        {...input}
      />
      {aide && <p id={`${id}-aide`} className="mt-1.5 text-xs text-white/60">{aide}</p>}
    </div>
  );
}

interface ConnexionPageProps {
  sendAuth: EnvoiAuth;
  // Change à chaque connexion, inscription ou déconnexion : le compte est relu
  utilisateur: string | null;
  // Jeton du lien « mot de passe oublié », oublié une fois utilisé ou abandonné
  reinit: string | null;
  finirReinit: () => void;
  // Adresse prouvée ou changée : l'accès à Illusion se relit
  relireAcces: () => void;
}

// Compte Ovrane, porte d'entrée d'Illusion : connexion, inscription, compte
export function ConnexionPage({ sendAuth, utilisateur, reinit, finirReinit, relireAcces }: ConnexionPageProps) {
  // undefined tant que le compte de la session n'est pas connu
  const [compte, setCompte] = useState<Compte | null>();
  const [mode, setMode] = useState<Mode>(reinit ? 'reinit' : 'login');
  const [champs, setChamps] = useState(VIDES);
  const [conditions, setConditions] = useState(false);
  const [visible, setVisible] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [info, setInfo] = useState('');
  // Relit le compte après une confirmation d'adresse
  const [relu, setRelu] = useState(0);
  // Jeton de l'étape du code, donné par le mot de passe juste
  const [etape, setEtape] = useState('');
  const [lien, setLien] = useState<Lien | null>(null);
  const [fournisseurs, setFournisseurs] = useState<string[]>([]);
  // Secondes avant de pouvoir renvoyer le code de vérification
  const [attente, setAttente] = useState(0);

  useEffect(() => {
    let actif = true;
    lireJson<{ compte?: Compte | null }>('/api/auth/compte')
      .then((data) => actif && setCompte(data?.compte ?? null))
      .catch(() => actif && setCompte(null));
    return () => {
      actif = false;
    };
  }, [utilisateur, relu]);

  // Seuls les fournisseurs réglés au serveur ont leur bouton
  useEffect(() => {
    lireJson<string[]>('/api/auth/oauth/fournisseurs')
      .then((liste) => setFournisseurs(Array.isArray(liste) ? liste : []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!attente) return;
    const minuteur = setTimeout(() => setAttente((s) => s - 1), 1000);
    return () => clearTimeout(minuteur);
  }, [attente]);

  const changer = (cle: keyof typeof VIDES) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setChamps((c) => ({ ...c, [cle]: e.target.value }));
    setErreur('');
  };

  const basculer = (m: Mode) => {
    if (mode === 'reinit') finirReinit();
    setMode(m);
    setErreur('');
    setInfo('');
  };

  // Une action à la fois ; l'erreur du backend s'affiche telle quelle
  const agir = async (action: () => Promise<void>) => {
    if (envoi) return;
    setEnvoi(true);
    setErreur('');
    setInfo('');
    try {
      await action();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : INDISPONIBLE);
    } finally {
      setEnvoi(false);
    }
  };

  // Lien d'un e-mail ou retour de Google : le fragment quitte l'URL dès l'arrivée
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (FRAGMENTS.some((cle) => fragment.has(cle))) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const [verif, email, annuler, pasMoi, lier, etapeRecue] = ['verif', 'email', 'annuler-email', 'pas-moi', 'lier', 'etape'].map((cle) => fragment.get(cle));
    if (fragment.has('inscription')) setMode('register');
    // Google ou Microsoft acceptés, double authentification active : le code
    if (etapeRecue) {
      setEtape(etapeRecue);
      setMode('code');
    } else if (lier) {
      setLien({ jeton: lier, adresse: fragment.get('adresse') ?? '', fournisseur: fragment.get('fournisseur') ?? '' });
      setMode('lier');
    } else if (verif || email) {
      agir(async () => {
        await poster(verif ? '/api/auth/verifier' : '/api/auth/email/confirmer', { jeton: verif ?? email });
        setInfo(verif ? 'Adresse confirmée : Illusion vous est ouvert.' : 'Adresse changée : elle sert désormais à vous connecter.');
        setRelu((n) => n + 1);
        relireAcces();
      });
    } else if (annuler || pasMoi) {
      agir(async () => {
        await poster(annuler ? '/api/auth/email/annuler' : '/api/auth/pas-moi', { jeton: annuler ?? pasMoi });
        // Les sessions du compte sont fermées : le chat repart sur un profil valable
        await sendAuth('visitor', {});
        setInfo(annuler
          ? 'Votre ancienne adresse est rétablie et toutes vos sessions sont fermées.'
          : 'Toutes vos sessions sont fermées. Un lien pour choisir un nouveau mot de passe vient de partir.');
      });
    }
    // Une seule fois, à l'arrivée sur la page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Connecté, adresse prouvée : la page qui attendait la connexion reprend
  useEffect(() => {
    if (!compte || compte.emailVerifie === false) return;
    const retour = reprendreRetour();
    if (retour) window.location.assign(retour);
  }, [compte]);

  const demanderVerification = () =>
    agir(async () => {
      await poster('/api/auth/verification');
      setAttente(ECART_RENVOI);
      setInfo(`Un nouveau code vient de partir vers ${compte?.email}. Il vaut 30 minutes ; le lien du même e-mail, 24 heures.`);
    });

  const verifierCode = (e: React.FormEvent) => {
    e.preventDefault();
    agir(async () => {
      await poster('/api/auth/verifier-code', { code: champs.code });
      setChamps(VIDES);
      setInfo('Adresse confirmée : Illusion vous est ouvert.');
      setRelu((n) => n + 1);
      relireAcces();
    });
  };

  // Google ou Microsoft ; les conditions ne sont acceptées qu'à l'inscription
  const continuer = (fournisseur: string) =>
    agir(async () => {
      const { url } = await poster<{ url: string }>('/api/auth/oauth/debut', { fournisseur, mode: 'connexion', conditions: mode === 'register' });
      window.location.assign(url);
    });

  const envoyer = (e: React.FormEvent) => {
    e.preventDefault();
    const { identifier, pseudo, email, password, code } = champs;
    agir(async () => {
      if (mode === 'oubli') {
        await poster('/api/auth/oubli', { email });
        setInfo('Si un compte existe pour cette adresse, un lien vient de partir. Il reste valable 30 minutes.');
      } else if (mode === 'reinit') {
        await poster('/api/auth/reinitialiser', { jeton: reinit, password });
        finirReinit();
        // Les sessions du compte sont fermées : le chat repart sur un profil valable
        await sendAuth('visitor', {});
        setMode('login');
        setInfo('Mot de passe changé. Connectez-vous avec le nouveau.');
      } else if (mode === 'lier') {
        // Réponse d'une connexion : le chat passe au compte, ou l'étape du code
        const reponse = await sendAuth('oauth/lier', { jeton: lien?.jeton, motDePasse: password });
        if (reponse.deuxiemeFacteur) {
          setEtape(reponse.etape ?? '');
          setMode('code');
        } else {
          setMode('login');
          setInfo(`${FOURNISSEURS[lien?.fournisseur ?? ''] ?? 'Ce compte'} est rattaché : il vous connecte désormais.`);
        }
      } else if (mode === 'code') {
        await sendAuth('login/code', { etape, code });
        setMode('login');
      } else if (mode === 'login') {
        const reponse = await sendAuth('login', { identifier, password });
        if (reponse.deuxiemeFacteur) {
          setEtape(reponse.etape ?? '');
          setMode('code');
        }
      } else {
        await sendAuth('register', { pseudo, email, password, conditions: true });
        setAttente(ECART_RENVOI);
        setInfo(`Un code vient de partir vers ${email}. Il vaut 30 minutes ; le lien du même e-mail, 24 heures.`);
      }
      setChamps(VIDES);
    });
  };

  // La session est révoquée, puis un nouveau profil visiteur reprend le chat
  const deconnecter = () =>
    agir(async () => {
      await poster('/api/auth/logout');
      // Rien du compte ne reste dans le navigateur, brouillons d'Illusion compris
      effacerBrouillons();
      await sendAuth('visitor', {});
    });

  const formulaire = mode === 'reinit' || mode === 'lier' || compte === null;
  const titre = formulaire ? TITRES[mode] : compte ? `Bonjour ${compte.pseudo}` : 'Compte';
  const connu = mode === 'login' || mode === 'lier';
  const nomLien = FOURNISSEURS[lien?.fournisseur ?? ''] ?? 'ce compte';
  const alerte = erreur && <p role="alert" className="text-sm text-red-300">{erreur}</p>;
  const avis = info && <p role="status" className="text-sm text-emerald-300">{info}</p>;
  const motDePasse = mode !== 'oubli' && mode !== 'code' && (
    <>
      <Champ
        label={mode === 'reinit' ? 'Nouveau mot de passe' : 'Mot de passe'}
        type={visible ? 'text' : 'password'}
        value={champs.password}
        onChange={changer('password')}
        autoComplete={connu ? 'current-password' : 'new-password'}
        {...(connu ? {} : { minLength: 12, maxLength: 128, aide: '12 caractères au moins.' })}
      />
      <label className="flex items-center gap-2.5 py-1 text-sm text-white/70">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} className="h-4 w-4 accent-white" />
        Afficher le mot de passe
      </label>
    </>
  );

  return (
    <PageSite id="compte-titre" etiquette="Compte Ovrane" titre={titre} etroite classeTitre="md:text-4xl">
      <p className="mt-3 leading-relaxed text-white/70">
        {mode === 'oubli'
          ? 'Indiquez l’adresse de votre compte : vous recevrez un lien pour choisir un nouveau mot de passe.'
          : mode === 'reinit'
            ? 'Choisissez le mot de passe de votre compte Ovrane, valable aussi pour Illusion.'
            : mode === 'code'
              ? 'Entrez le code de votre application d’authentification, ou l’un de vos codes de secours.'
              : mode === 'lier'
                ? <>Un compte Ovrane existe déjà pour <span className="break-all text-white">{lien?.adresse || 'cette adresse'}</span>. Entrez son mot de passe pour y rattacher {nomLien}.</>
                : 'Votre compte Ovrane vous donne accès à Illusion.'}
      </p>

      {compte && !formulaire && (
        <Verre as="section" aria-label="Votre compte" className="mt-8 space-y-6 p-6">
          <dl className="space-y-4">
            <Info libelle="Pseudo">{compte.pseudo}</Info>
            <Info libelle="E-mail" classeValeur="break-all">{compte.email}</Info>
          </dl>
          {compte.emailVerifie === false && (
            <form onSubmit={verifierCode} className="space-y-4 rounded-xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm leading-relaxed text-amber-100">
              <p className="font-semibold">Confirmez votre adresse pour commencer</p>
              <Champ
                label="Code à 6 chiffres"
                value={champs.code}
                inputMode="numeric"
                autoComplete="one-time-code"
                onChange={(e) => {
                  // Sans maxLength : « 123 456 » collé de l'e-mail garde ses 6 chiffres
                  setChamps((c) => ({ ...c, code: e.target.value.replace(/\D/g, '').slice(0, 6) }));
                  setErreur('');
                }}
              />
              <button type="submit" disabled={envoi || champs.code.length !== 6} className={BOUTON_PLEIN}>Confirmer</button>
              <button type="button" onClick={demanderVerification} disabled={envoi || attente > 0} className={LIEN}>
                {attente > 0 ? `Renvoyer (dans ${attente} s)` : 'Renvoyer le code'}
              </button>
            </form>
          )}
          <button
            type="button"
            disabled={compte.emailVerifie === false}
            onClick={() => ouvrirIllusion(PAGE_DEPART)}
            className={BOUTON_PLEIN}
          >
            Ouvrir Illusion
          </button>
          {alerte}
          {avis}
          <button type="button" onClick={deconnecter} disabled={envoi} className={BOUTON_CREUX}>
            {envoi ? '…' : 'Se déconnecter'}
          </button>
        </Verre>
      )}

      {formulaire && (
        <Verre as="section" className="mt-8 p-6">
          {(mode === 'login' || mode === 'register') && (
            <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-black/30 p-1">
              {(['login', 'register'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => basculer(m)}
                  className={`rounded-lg py-2.5 text-xs font-semibold uppercase tracking-[0.2em] transition ${
                    mode === m ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'
                  }`}
                >
                  {m === 'login' ? 'Connexion' : 'Inscription'}
                </button>
              ))}
            </div>
          )}

          {(mode === 'login' || mode === 'register') && fournisseurs.length > 0 && (
            <div className="mb-6 space-y-3">
              {fournisseurs.map((f) => (
                <button key={f} type="button" disabled={envoi || (mode === 'register' && !conditions)} onClick={() => continuer(f)} className={BOUTON_CREUX}
                  title={mode === 'register' && !conditions ? 'Acceptez d’abord les conditions d’utilisation' : undefined}>
                  Continuer avec {FOURNISSEURS[f] ?? f}
                </button>
              ))}
              <p className="text-center text-xs text-white/60">ou avec une adresse e-mail</p>
            </div>
          )}

          <form onSubmit={envoyer} className="space-y-5">
            {mode === 'login' && (
              <Champ label="Pseudo ou e-mail" value={champs.identifier} onChange={changer('identifier')} autoComplete="username" />
            )}
            {mode === 'lier' && <input type="text" autoComplete="username" value={lien?.adresse ?? ''} readOnly hidden />}
            {mode === 'register' && (
              <Champ
                label="Pseudo"
                value={champs.pseudo}
                onChange={changer('pseudo')}
                autoComplete="username"
                maxLength={25}
                aide="Lettres, chiffres, espaces et tirets ; 25 caractères au plus."
              />
            )}
            {(mode === 'register' || mode === 'oubli') && (
              <Champ label="E-mail" type="email" value={champs.email} onChange={changer('email')} autoComplete="email" />
            )}
            {mode === 'code' && <Champ label="Code" value={champs.code} onChange={changer('code')} autoComplete="one-time-code" maxLength={32} />}
            {motDePasse}
            {mode === 'register' && (
              <label className="flex items-start gap-2.5 py-1 text-sm text-white/70">
                <input type="checkbox" required checked={conditions} onChange={(e) => setConditions(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-white" />
                {/* Nouvel onglet : le formulaire d'inscription reste tel quel */}
                <span>
                  J&apos;accepte les <a href="/conditions" target="_blank" rel="noopener" className={LIEN}>conditions d&apos;utilisation</a> et
                  la <a href="/confidentialite" target="_blank" rel="noopener" className={LIEN}>politique de confidentialité</a>
                </span>
              </label>
            )}
            {alerte}
            {avis}
            <button
              type="submit"
              disabled={envoi}
              className={BOUTON_PLEIN}
            >
              {envoi ? '…' : BOUTONS[mode]}
            </button>
          </form>

          <div className="mt-5 text-center">
            {mode === 'login' && <button type="button" onClick={() => basculer('oubli')} className={LIEN}>Mot de passe oublié ?</button>}
            {(mode === 'oubli' || mode === 'code' || mode === 'lier') && <button type="button" onClick={() => basculer('login')} className={LIEN}>Retour à la connexion</button>}
            {mode === 'reinit' && <button type="button" onClick={() => basculer('oubli')} className={LIEN}>Demander un nouveau lien</button>}
          </div>
        </Verre>
      )}
    </PageSite>
  );
}
