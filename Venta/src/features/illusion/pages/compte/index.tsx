'use client';

import './compte.css';
import { Children, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { lireJson } from '@/lib/reseau';
import { FOURNISSEURS, INDISPONIBLE } from '@/lib/messages';
import { useUIStore, vueIllusion } from '@/lib/uiStore';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { deconnecterTout } from '@/features/logiciel/pont';
import { Verre } from '@/features/fenetres/Verre';
import { appeler, envoyerReglages } from '../../api';
import { aOublier, effacerBrouillons } from '../../stockage';
import { Confirmer } from '../../dock/Panneau';
import { Action } from '../../elements/Action';
import { Champ, ChampSaisie, SectionFiche } from '../../elements/Champ';
import { ICONES } from '../../elements/icones';
import type { Dire } from '../../elements/Avis';
import { jourEtHeure, message } from '../../elements/format';

export type CompteOvrane = {
  pseudo: string; email: string; photo?: string; role?: 'admin' | 'utilisateur'; etat?: string; emailVerifie?: boolean;
  deuxiemeFacteur?: boolean; fournisseurs?: string[]; motDePasse?: boolean; emailEnAttente?: string | null;
};
type Appareil = { id: string; appareil: string; creeLe: string; vuLe: string; courante: boolean };
type Qr = { qr: string; secret: string };
// Les modales du compte : mot de passe, ou geste de la double authentification
type Processus = { sorte: 'mdp' } | { sorte: 'activer'; qr: Qr | null } | { sorte: 'desactiver' | 'secours' };

// Le compte Ovrane de la session : la page et la barre latérale le lisent
export const useCompteOvrane = create<{ compte: CompteOvrane | null; relire: () => Promise<void> }>((set) => ({
  compte: null,
  relire: async () => set({ compte: (await lireJson<{ compte: CompteOvrane | null }>('/api/auth/compte').catch(() => null))?.compte ?? null }),
}));
aOublier(() => useCompteOvrane.setState({ compte: null }));

// Les initiales du pseudo, à défaut de photo
export const initialesDe = (nom: string) => nom.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase();

// JSON au relais, GET sans corps ; l'erreur du serveur devient celle du geste
export async function demander<T = unknown>(chemin: string, corps?: object, methode = corps ? 'POST' : 'GET') {
  const res = await fetch(chemin, { method: methode, ...(corps ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : {}) }).catch(() => null);
  const data = await res?.json().catch(() => null);
  // 401 avec `preuve` : le geste attend le mot de passe, et le code si 2FA
  if (!res?.ok) throw Object.assign(new Error(data?.error || INDISPONIBLE), { preuve: res?.status === 401 && data?.preuve === true });
  return data as T;
}

// Preuve d'un geste sensible : mot de passe, et code si la 2FA est active
export type Preuve = { motDePasse: string; code: string };
export const SANS_PREUVE: Preuve = { motDePasse: '', code: '' };
export const corpsPreuve = ({ motDePasse, code }: Preuve) => ({ ...(motDePasse ? { motDePasse } : {}), ...(code ? { code } : {}) });
// Sans mot de passe (Google, Microsoft), la session récente sert de preuve
export const preuvePrete = (compte: CompteOvrane | null, p: Preuve) => (compte?.motDePasse === false || !!p.motDePasse) && (!compte?.deuxiemeFacteur || !!p.code);

export function ChampsPreuve({ id, compte, preuve, poser }: { id: string; compte: CompteOvrane | null; preuve: Preuve; poser: (p: Preuve) => void }) {
  return (
    <>
      {compte?.motDePasse !== false && (
        <ChampSaisie id={`${id}-mdp`} libelle="Votre mot de passe" type="password" autoComplete="current-password" maxLength={128}
          value={preuve.motDePasse} onChange={(e) => poser({ ...preuve, motDePasse: e.target.value })} />
      )}
      {compte?.deuxiemeFacteur && (
        <ChampSaisie id={`${id}-code`} libelle="Code d'authentification" autoComplete="one-time-code" maxLength={32}
          value={preuve.code} onChange={(e) => poser({ ...preuve, code: e.target.value.trim() })} />
      )}
    </>
  );
}

// Un geste reçoit la preuve à ajouter à son corps et rend son avis
export type GesteSensible = (preuve: object) => Promise<string>;

// Un geste à la fois ; refusé faute de preuve, la modale la demande puis le rejoue
export function useGestes(compte: CompteOvrane | null, dire: Dire, apres: () => unknown) {
  const [occupe, setOccupe] = useState(false);
  const [reprise, setReprise] = useState<{ geste: GesteSensible; message: string } | null>(null);
  const [preuve, setPreuve] = useState(SANS_PREUVE);
  const [erreur, setErreur] = useState('');
  const fermer = () => {
    setReprise(null);
    setPreuve(SANS_PREUVE);
    setErreur('');
  };
  const agir = async (geste: GesteSensible) => {
    if (occupe) return;
    setOccupe(true);
    try {
      dire(await geste({}));
      await apres();
    } catch (e) {
      // Sans mot de passe, rien à saisir : le message du serveur dit quoi faire
      if ((e as { preuve?: boolean } | null)?.preuve && compte?.motDePasse !== false) setReprise({ geste, message: message(e) });
      else dire(message(e), true);
    } finally {
      setOccupe(false);
    }
  };
  const modale = reprise && (
    <Confirmer question="Confirmer votre identité ?" detail={reprise.message} action="Continuer" occupe={!preuvePrete(compte, preuve)} onAnnuler={fermer}
      onConfirmer={async () => {
        try {
          const avis = await reprise.geste(corpsPreuve(preuve));
          fermer();
          dire(avis);
          await apres();
        } catch (e) {
          setErreur(message(e));
        }
      }}>
      <ChampsPreuve id="reprise" compte={compte} preuve={preuve} poser={(p) => {
        setPreuve(p);
        setErreur('');
      }} />
      {erreur && <p role="alert" className="erreur-c">{erreur}</p>}
    </Confirmer>
  );
  return { occupe, agir, modale };
}

// Un carré de 192 px pris au centre, en JPEG : la photo reste légère
async function reduire(f: File) {
  const image = await createImageBitmap(f).catch(() => {
    throw new Error('Photo illisible.');
  });
  const cote = Math.min(image.width, image.height), toile = document.createElement('canvas');
  toile.width = toile.height = 192;
  toile.getContext('2d')?.drawImage(image, (image.width - cote) / 2, (image.height - cote) / 2, cote, cote, 0, 0, 192, 192);
  return toile.toDataURL('image/jpeg', 0.85);
}

// L'adresse de l'ancienne page Compte ouvre les Réglages sur Mon compte
export default function PageCompte() {
  useEffect(() => {
    const vue = vueIllusion('reglages', 'groupe=compte');
    // Après l'entrée d'historique de « compte », qui devient celle des Réglages
    const t = window.setTimeout(() => {
      window.history.replaceState({ page: vue }, '', `/${vue}`);
      useUIStore.getState().setPage(vue);
    });
    return () => window.clearTimeout(t);
  }, []);
  return null;
}

// Modale à étapes, du dessin de Confirmer : Échap ou le voile l'annulent
function Modale({ titre, icone = ICONES.bouclier, danger, etape, etapes, detail, erreur, gestes, valider, annuler, children }: {
  titre: string; icone?: ReactNode; danger?: boolean; etape: string; etapes: string[]; detail?: ReactNode; erreur?: string;
  gestes: ReactNode; valider: () => void; annuler: () => void; children?: ReactNode;
}) {
  const [hote, setHote] = useState<HTMLElement | null>(null);
  const boite = useRef<HTMLDialogElement>(null);
  // Vrai si le geste part du voile : un glisser parti de la fenêtre n'annule rien
  const debut = useRef(false);
  const id = useId();
  // La vue qui se ferme (retour à l'accueil du site) emporte la modale
  const annulerVue = useRef(annuler);
  useEffect(() => {
    annulerVue.current = annuler;
  });
  useEffect(() => useUIStore.subscribe((s, avant) => {
    if (avant.page && !s.page) annulerVue.current();
  }), []);
  useEffect(() => setHote(document.querySelector<HTMLElement>('.ov') ?? document.body), []);
  useLayoutEffect(() => {
    const d = boite.current;
    if (!d) return;
    d.showModal();
    d.style.setProperty('--fw', `${d.offsetWidth}px`);
    d.style.setProperty('--fh', `${d.offsetHeight}px`);
    return () => d.close();
  }, [hote]);
  // À chaque étape, le focus va à sa première saisie, sinon à son dernier geste
  useLayoutEffect(() => {
    const d = boite.current;
    (d?.querySelector<HTMLElement>('.confirmer-champs input:not([hidden],[readonly])') ?? d?.querySelector<HTMLElement>('.confirmer-gestes .action:last-child'))?.focus();
  }, [hote, etape]);
  // Une erreur rend le focus à la première saisie de l'étape
  useLayoutEffect(() => {
    if (erreur) boite.current?.querySelector<HTMLElement>('.confirmer-champs input:not([hidden],[readonly])')?.focus();
  }, [erreur]);
  if (!hote) return null;
  const rang = etapes.indexOf(etape);
  const dehors = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  return createPortal(
    <Verre as="dialog" ref={boite} className={`confirmer-f etapes-c${danger ? ' danger' : ''}`} aria-labelledby={`${id}t`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        annuler();
      }}
      onCancel={(e) => {
        e.preventDefault();
        annuler();
      }}
      onPointerDown={(e) => {
        debut.current = e.target === e.currentTarget && dehors(e);
      }}
      onClick={(e) => {
        if (debut.current && e.target === e.currentTarget && dehors(e)) annuler();
      }}>
      <span className="ouv-ligne" aria-hidden="true" />
      <span className="ouv-ligne" aria-hidden="true" />
      <h2 id={`${id}t`} className="confirmer-titre"><span className="confirmer-signe">{icone}</span><span>{titre}</span></h2>
      {etapes.length > 1 && (
        <ol className="pas-c" aria-label={`Étape ${rang + 1} sur ${etapes.length}`}>
          {etapes.map((x, i) => <li key={x} className={i <= rang ? 'fait' : undefined} />)}
        </ol>
      )}
      {detail && <p className="confirmer-detail">{detail}</p>}
      {(Children.toArray(children).length > 0 || erreur) && (
        <form className="confirmer-champs" noValidate onSubmit={(e) => {
          // Portée hors de la page, mais l'événement remonterait jusqu'à son formulaire
          e.preventDefault();
          e.stopPropagation();
          valider();
        }}>
          {children}
          {erreur && <p role="alert" className="erreur-c">{erreur}</p>}
          <button type="submit" hidden />
        </form>
      )}
      <div className="confirmer-gestes">{gestes}</div>
    </Verre>,
    hote,
  );
}

// Changer le mot de passe, ou en définir un : l'actuel, le nouveau, la fin
function ProcessusMotDePasse({ compte, fermer, relire }: { compte: CompteOvrane; fermer: () => void; relire: () => unknown }) {
  // Le compte du départ : la fin dit « défini » même après la relecture
  const [{ sansMdp, deuxf, email }] = useState(() => ({ sansMdp: compte.motDePasse === false, deuxf: compte.motDePasse !== false && !!compte.deuxiemeFacteur, email: compte.email }));
  const etapes = sansMdp ? ['nouveau', 'fin'] : ['actuel', 'nouveau', 'fin'];
  const [etape, setEtape] = useState(etapes[0]);
  const [saisie, setSaisie] = useState({ actuel: '', code: '', nouveau: '', confirmation: '' });
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  const poser = (cle: keyof typeof saisie) => (e: ChangeEvent<HTMLInputElement>) => {
    setSaisie((s) => ({ ...s, [cle]: cle === 'code' ? e.target.value.trim() : e.target.value }));
    setErreur('');
  };
  const pret = etape === 'actuel' ? !!saisie.actuel && (!deuxf || !!saisie.code) : etape !== 'nouveau' || (!!saisie.nouveau && !!saisie.confirmation && !occupe);
  // Un seul appel, au bout de l'étape 2 ; un refus de preuve ramène à l'étape 1
  const valider = async () => {
    if (!pret) return;
    if (etape === 'actuel') return setEtape('nouveau');
    if (etape === 'fin') return fermer();
    const { nouveau } = saisie;
    // La règle du serveur : 12 caractères dont 5 différents, 72 octets au plus
    if (nouveau.length < 12 || new Set(nouveau).size < 5 || new TextEncoder().encode(nouveau).length > 72) {
      return setErreur('Le mot de passe doit contenir de 12 à 72 caractères, dont 5 différents au moins.');
    }
    if (nouveau !== saisie.confirmation) return setErreur('Les deux mots de passe diffèrent.');
    setOccupe(true);
    try {
      await demander('/api/auth/mot-de-passe', { actuel: sansMdp ? '' : saisie.actuel, nouveau, ...(deuxf ? { code: saisie.code } : {}) });
      setEtape('fin');
      void relire();
    } catch (e) {
      if ((e as { preuve?: boolean }).preuve && !sansMdp) {
        setSaisie((s) => ({ ...s, actuel: '', code: '' }));
        setEtape('actuel');
      }
      setErreur(message(e));
    } finally {
      setOccupe(false);
    }
  };
  const titre = etape === 'fin' ? (sansMdp ? 'Mot de passe défini' : 'Mot de passe changé') : sansMdp ? 'Définir un mot de passe' : 'Changer le mot de passe';
  const pourGestionnaire = <input type="text" autoComplete="username" value={email} readOnly hidden />;
  return (
    // Pendant l'envoi, rien ne ferme la modale : sa fin doit se montrer
    <Modale titre={titre} etape={etape} etapes={etapes} erreur={erreur} valider={() => void valider()} annuler={occupe ? () => undefined : fermer}
      detail={etape === 'fin' && 'Vos autres sessions sont fermées.'}
      gestes={etape === 'fin' ? <Action plein className="enregistrer" onClick={fermer}>Terminé</Action> : (
        <>
          {etape === 'nouveau' && !sansMdp ? <Action disabled={occupe} onClick={() => {
            setErreur('');
            setEtape('actuel');
          }}>Retour</Action> : <Action disabled={occupe} onClick={fermer}>Annuler</Action>}
          <Action plein className="enregistrer" disabled={!pret} onClick={() => void valider()}>
            {etape === 'actuel' ? 'Continuer' : sansMdp ? 'Définir' : 'Changer'}
          </Action>
        </>
      )}>
      {etape === 'actuel' && (
        <>
          {pourGestionnaire}
          <ChampSaisie id="mdp-actuel" libelle="Mot de passe actuel" type="password" autoComplete="current-password" maxLength={128} value={saisie.actuel} onChange={poser('actuel')} />
          {deuxf && <ChampSaisie id="mdp-code" libelle="Code d'authentification" autoComplete="one-time-code" maxLength={32} value={saisie.code} onChange={poser('code')} />}
        </>
      )}
      {etape === 'nouveau' && (
        <>
          {pourGestionnaire}
          <ChampSaisie id="mdp-nouveau" libelle="Nouveau mot de passe" type="password" autoComplete="new-password" maxLength={72} placeholder="12 caractères, dont 5 différents"
            value={saisie.nouveau} onChange={poser('nouveau')} />
          <ChampSaisie id="mdp-confirmation" libelle="Confirmation" type="password" autoComplete="new-password" maxLength={72} value={saisie.confirmation} onChange={poser('confirmation')} />
        </>
      )}
    </Modale>
  );
}

// Double authentification : l'activer, la désactiver, ou renouveler ses codes
function ProcessusDeuxFacteurs({ sorte, qr: qrDepart, compte, fermer, dire, relire }: {
  sorte: 'activer' | 'desactiver' | 'secours'; qr: Qr | null; compte: CompteOvrane; fermer: () => void; dire: Dire; relire: () => unknown;
}) {
  // Le compte du départ : la relecture après l'activation ne change pas l'étape
  const [depart] = useState(compte);
  const [avecPreuve, setAvecPreuve] = useState(sorte !== 'activer' || !qrDepart);
  const etapes = sorte === 'activer' ? [...(avecPreuve ? ['preuve'] : []), 'qr', 'codes', 'fin'] : sorte === 'secours' ? ['preuve', 'codes'] : ['preuve'];
  const [etape, setEtape] = useState(etapes[0]);
  const [qr, setQr] = useState(qrDepart);
  const [preuve, setPreuve] = useState(SANS_PREUVE);
  const [premier, setPremier] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [copies, setCopies] = useState(false);
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  // Le geste qu'une preuve manquante a suspendu, rejoué une fois prouvée
  const [reprise, setReprise] = useState<((p: object) => Promise<void>) | null>(null);

  const commencer = async (p: object) => {
    setQr(await demander<Qr>('/api/auth/2fa/commencer', p));
    setEtape('qr');
  };
  const activer = async (p: object) => {
    const r = await demander<{ codesSecours?: string[] }>('/api/auth/2fa/activer', { ...p, code: premier });
    setCodes(r.codesSecours ?? []);
    setEtape('codes');
    // Les autres sessions ferment, celle-ci renaît : compte et appareils relus
    void relire();
  };
  const desactiver = async (p: object) => {
    await demander('/api/auth/2fa/desactiver', p);
    fermer();
    dire('Double authentification désactivée.');
    void relire();
  };
  const renouveler = async (p: object) => {
    const r = await demander<{ codesSecours?: string[] }>('/api/auth/2fa/secours', p);
    setCodes(r.codesSecours ?? []);
    setEtape('codes');
  };
  const tenter = async (geste: (p: object) => Promise<void>) => {
    setOccupe(true);
    setErreur('');
    try {
      await geste(corpsPreuve(preuve));
      setReprise(null);
    } catch (e) {
      // Sans preuve, l'étape 1 la demande, puis le même geste repart
      if ((e as { preuve?: boolean }).preuve && etape !== 'preuve' && depart.motDePasse !== false) {
        setReprise(() => geste);
        setAvecPreuve(true);
        setEtape('preuve');
      }
      setErreur(message(e));
    } finally {
      setOccupe(false);
    }
  };
  const pret = !occupe && (etape === 'preuve' ? preuvePrete(depart, preuve) : etape !== 'qr' || premier.length === 6);
  const valider = () => {
    if (!pret) return;
    if (etape === 'preuve') void tenter(reprise ?? (sorte === 'activer' ? commencer : sorte === 'secours' ? renouveler : desactiver));
    else if (etape === 'qr') void tenter(activer);
    else if (etape === 'codes' && sorte === 'activer') setEtape('fin');
    else fermer();
  };
  // Les codes en fichier texte, pris dans la modale : la page derrière est inerte
  const telecharger = (dans: Element | null) => {
    const adresse = URL.createObjectURL(new Blob([`${codes.join('\r\n')}\r\n`], { type: 'text/plain' }));
    const lien = document.createElement('a');
    lien.href = adresse;
    lien.download = 'codes-secours-ovrane.txt';
    (dans ?? document.body).append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(adresse), 10_000);
  };

  const titre = etape === 'qr' ? 'Scanner le QR code' : etape === 'codes' ? 'Codes de secours' : etape === 'fin' ? 'Double authentification activée'
    : sorte === 'desactiver' ? 'Désactiver la double authentification ?' : sorte === 'secours' ? 'Nouveaux codes de secours' : 'Confirmer votre identité';
  const detail = etape === 'codes' ? 'Montrés une seule fois : gardez-les hors de l’ordinateur.' : etape === 'fin' ? 'Vos autres sessions sont fermées.'
    : etape === 'preuve' && sorte === 'secours' ? 'Les anciens codes ne vaudront plus.' : undefined;
  const suite = etape === 'preuve' ? (sorte === 'desactiver' ? 'Désactiver' : 'Continuer') : etape === 'qr' ? 'Activer' : etape === 'codes' && sorte === 'activer' ? 'Continuer' : 'Terminé';
  return (
    <Modale titre={titre} icone={sorte === 'desactiver' ? ICONES.attention : undefined} danger={sorte === 'desactiver'} etape={etape} etapes={etapes}
      detail={detail} erreur={erreur} valider={valider}
      // Ni pendant l'envoi ni sur les codes, montrés une fois : Échap n'y peut rien
      annuler={etape === 'codes' || occupe ? () => undefined : fermer}
      gestes={(
        <>
          {etape === 'codes' ? (
            <>
              <Action onClick={() => void navigator.clipboard.writeText(codes.join('\n')).then(() => setCopies(true), () => setErreur('Copie refusée par le navigateur.'))}>
                {copies ? 'Copiés' : 'Copier'}
              </Action>
              <Action onClick={(e) => telecharger(e.currentTarget.closest('dialog'))}>Télécharger</Action>
            </>
          ) : etape !== 'fin' && <Action disabled={occupe} onClick={fermer}>Annuler</Action>}
          <Action plein className={sorte === 'desactiver' ? 'rouge-plein' : 'enregistrer'} disabled={!pret} onClick={valider}>{suite}</Action>
        </>
      )}>
      {etape === 'preuve' && (
        <>
          <input type="text" autoComplete="username" value={depart.email} readOnly hidden />
          <ChampsPreuve id="deuxf" compte={depart} preuve={preuve} poser={(p) => {
            setPreuve(p);
            setErreur('');
          }} />
        </>
      )}
      {etape === 'qr' && qr && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="qr-c" src={qr.qr} alt="QR code à scanner avec votre application d'authentification" />
          <ChampSaisie id="deuxf-cle" libelle="Clé" className="saisie secret-c mono" value={qr.secret} readOnly />
          <ChampSaisie id="deuxf-premier" libelle="Code à 6 chiffres" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={premier}
            onChange={(e) => {
              setPremier(e.target.value.replace(/\D/g, ''));
              setErreur('');
            }}
            // Collé (« 123 456 »), le code serait coupé par maxLength avant le tri
            onPaste={(e) => {
              e.preventDefault();
              setPremier(e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6));
            }} />
        </>
      )}
      {etape === 'codes' && <ul className="codes-c mono" aria-label="Codes de secours">{codes.map((c) => <li key={c}>{c}</li>)}</ul>}
    </Modale>
  );
}

// Une valeur en texte ; le crayon en fait un champ, Échap ou Annuler la rend
function Modifiable({ id, libelle, modifier, valeur, occupe, garder, ...saisie }: Omit<ComponentPropsWithoutRef<'input'>, 'id'> & {
  id: string; libelle: string; modifier: string; valeur: string; occupe: boolean; garder: (v: string, fermer: () => void) => void;
}) {
  const [edition, setEdition] = useState<string | null>(null);
  const crayon = useRef<HTMLButtonElement>(null);
  const ouvert = useRef(false);
  // La saisie déjà partie, ou rendue par Échap : elle ne repart pas
  const partie = useRef('');
  // Champ refermé : le focus revient au crayon
  useEffect(() => {
    if (edition === null && ouvert.current) crayon.current?.focus();
    ouvert.current = edition !== null;
  }, [edition]);
  if (edition === null) {
    return (
      <Champ groupe libelle={libelle} className="valeur-l">
        <span className="valeur-c">
          <span className="val-c" title={valeur}>{valeur}</span>
          <Action ref={crayon} icone={ICONES.crayon} title={modifier} aria-label={modifier} disabled={occupe} onClick={() => {
            partie.current = '';
            setEdition(valeur);
          }} />
        </span>
      </Champ>
    );
  }
  // L'adresse ne change pas de casse : seul un vrai changement s'enregistre
  const norme = (x: string) => (saisie.type === 'email' ? x.toLowerCase() : x);
  const v = edition.trim();
  const change = !!v && norme(v) !== norme(valeur);
  const fermer = () => setEdition(null);
  // Entrée ou champ quitté : un vrai changement valide s'enregistre
  const garderSi = (champ: HTMLInputElement) => {
    if (!change || occupe || !champ.validity.valid || partie.current === v) return;
    partie.current = v;
    garder(v, fermer);
  };
  return (
    <Champ pour={id} libelle={libelle} className="valeur-l">
      <form className="edition-c" noValidate onSubmit={(e) => e.preventDefault()}>
        <input id={id} className="saisie" autoFocus value={edition} onChange={(e) => setEdition(e.target.value)} {...saisie}
          onBlur={(e) => garderSi(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              garderSi(e.currentTarget);
            }
            if (e.key !== 'Escape') return;
            // Échap rend la valeur ; la fenêtre ne le voit pas
            e.preventDefault();
            e.stopPropagation();
            partie.current = v;
            fermer();
          }} />
      </form>
    </Champ>
  );
}

// Mon compte, groupe des Réglages : identité, sécurité, appareils, session
export function ReglagesCompte({ dire }: { dire: Dire }) {
  const logiciel = useModeLogiciel();
  const lu = useCompteOvrane((s) => s.compte);
  const [lecture, setLecture] = useState(true);
  const [disponibles, setDisponibles] = useState<string[]>([]);
  const [appareils, setAppareils] = useState<Appareil[]>([]);
  const [erreurAppareils, setErreurAppareils] = useState('');
  const [adresseOvrane, setAdresseOvrane] = useState('');
  const [processus, setProcessus] = useState<Processus | null>(null);
  const [prepare, setPrepare] = useState(false);
  const [suppression, setSuppression] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);

  const relireAppareils = useCallback(() => demander<Appareil[]>('/api/auth/sessions').then((liste) => {
    setAppareils(Array.isArray(liste) ? liste : []);
    setErreurAppareils('');
  }, (e) => setErreurAppareils(message(e))), []);
  useEffect(() => {
    void useCompteOvrane.getState().relire().finally(() => setLecture(false));
    void relireAppareils();
    demander<string[]>('/api/auth/oauth/fournisseurs').then((liste) => setDisponibles(Array.isArray(liste) ? liste : []), () => undefined);
    // L'adresse principale d'Illusion, en réception seule ; sans façade, aucune
    appeler<{ suivi: { adresse: string } | null }>('/adresses/suivi').then((r) => setAdresseOvrane(r?.suivi?.adresse ?? ''), () => undefined);
  }, [relireAppareils]);
  // Mot de passe changé, 2FA activée : les autres sessions ferment, la liste suit
  const relire = useCallback(() => Promise.all([useCompteOvrane.getState().relire(), relireAppareils()]), [relireAppareils]);
  const { occupe, agir, modale } = useGestes(lu, dire, relire);
  if (!lu) return <p className="aide-groupe">{lecture ? 'Lecture du compte…' : INDISPONIBLE}</p>;
  const affiche = lu.pseudo || lu.email;
  const sansMdp = lu.motDePasse === false;
  const liens = [...new Set([...disponibles, ...(lu.fournisseurs ?? [])])];
  const fermer = () => setProcessus(null);

  const poserPhoto = (photo: string | null) => agir(async () => {
    await demander('/api/auth/photo', { photo });
    return photo ? 'Photo changée.' : 'Photo retirée.';
  });
  const deconnecter = () => agir(async () => {
    if (logiciel) await deconnecterTout();
    else {
      await envoyerReglages();
      await demander('/api/auth/logout', {});
      effacerBrouillons();
      window.location.assign('/connexion');
    }
    return 'Déconnexion…';
  });
  // Google ou Microsoft : le serveur prépare la demande, le navigateur y part
  const rattacher = (f: string) => agir(async (p) => {
    const { url } = await demander<{ url: string }>('/api/auth/oauth/debut', { fournisseur: f, mode: 'rattacher', ...p });
    window.location.assign(url);
    return `Ouverture de ${FOURNISSEURS[f] ?? f}…`;
  });
  const supprimer = () => agir(async (p) => {
    await demander('/api/auth/supprimer', p);
    effacerBrouillons();
    if (logiciel) await deconnecterTout();
    else window.location.assign('/');
    return 'Compte supprimé.';
  });
  // Le secret d'abord : refusé faute de preuve, la modale commence par elle
  const activer = async () => {
    setPrepare(true);
    try {
      setProcessus({ sorte: 'activer', qr: await demander<Qr>('/api/auth/2fa/commencer', {}) });
    } catch (e) {
      if ((e as { preuve?: boolean }).preuve && !sansMdp) setProcessus({ sorte: 'activer', qr: null });
      else dire(message(e), true);
    } finally {
      setPrepare(false);
    }
  };

  return (
    <div className="compte-r">
      <SectionFiche titre="Identité">
        <Champ groupe libelle="Photo" className="valeur-l">
          <span className="valeur-c">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {lu.photo ? <img className="avatar-c" src={lu.photo} alt="" /> : <span className="avatar-c" aria-hidden="true">{initialesDe(affiche)}</span>}
            <Action icone={ICONES.crayon} title="Changer la photo" aria-label="Changer la photo" disabled={occupe} onClick={() => fichier.current?.click()} />
            {lu.photo && <Action icone={ICONES.supprimer} title="Retirer la photo" aria-label="Retirer la photo" disabled={occupe} onClick={() => void poserPhoto(null)} />}
            <input ref={fichier} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Photo du compte"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void reduire(f).then(poserPhoto, (err) => dire(message(err), true));
              }} />
          </span>
        </Champ>
        <Modifiable id="compte-pseudo" libelle="Pseudo" modifier="Modifier le pseudo" valeur={affiche} occupe={occupe} maxLength={25} autoComplete="nickname"
          garder={(v, fermerChamp) => void agir(async () => {
            const r = await demander<{ pseudo: string }>('/api/auth/pseudo', { pseudo: v });
            // Le pseudo neuf s'affiche aussitôt, sans attendre la relecture
            useCompteOvrane.setState((s) => ({ compte: s.compte && { ...s.compte, pseudo: r.pseudo } }));
            fermerChamp();
            return `Pseudo enregistré : ${r.pseudo}.`;
          })} />
        <Modifiable id="compte-email" libelle="E-mail" modifier="Changer l’adresse e-mail" valeur={lu.email} occupe={occupe} type="email" maxLength={254} autoComplete="email"
          garder={(v, fermerChamp) => void agir(async (p) => {
            await demander('/api/auth/email', { nouvelle: v, ...p });
            fermerChamp();
            return `Un lien de confirmation vient de partir vers ${v}. Il vaut 1 heure.`;
          })} />
        {lu.emailEnAttente && (
          <Champ groupe libelle={<span>En attente de confirmation : <b>{lu.emailEnAttente}</b></span>}>
            <Action disabled={occupe} onClick={() => void agir(async () => {
              await demander('/api/auth/email', undefined, 'DELETE');
              return 'Changement d’adresse abandonné.';
            })}>Annuler le changement</Action>
          </Champ>
        )}
        {adresseOvrane && <Champ groupe libelle="Adresse Ovrane" className="valeur-l"><span className="val-c" title={adresseOvrane}>{adresseOvrane}</span></Champ>}
      </SectionFiche>
      <SectionFiche titre="Mot de passe">
        <Champ groupe libelle={<span className={`eo${sansMdp ? '' : ' env'}`}>{sansMdp ? 'Aucun' : 'Défini'}</span>}>
          <Action aria-haspopup="dialog" disabled={occupe} onClick={() => setProcessus({ sorte: 'mdp' })}>
            {sansMdp ? 'Définir un mot de passe' : 'Changer le mot de passe'}
          </Action>
        </Champ>
      </SectionFiche>
      <SectionFiche titre="Double authentification">
        <Champ groupe libelle={<span className={`eo${lu.deuxiemeFacteur ? ' env' : ''}`}>{lu.deuxiemeFacteur ? 'Active' : 'Inactive'}</span>}>
          {lu.deuxiemeFacteur ? (
            <span className="gestes-c">
              <Action aria-haspopup="dialog" disabled={occupe} onClick={() => setProcessus({ sorte: 'secours' })}>Nouveaux codes de secours</Action>
              <Action rouge aria-haspopup="dialog" disabled={occupe} onClick={() => setProcessus({ sorte: 'desactiver' })}>Désactiver</Action>
            </span>
          ) : <Action aria-haspopup="dialog" disabled={occupe || prepare} onClick={() => void activer()}>Activer</Action>}
        </Champ>
      </SectionFiche>
      {liens.length > 0 && (
        <SectionFiche titre="Connexions">
          {liens.map((f) => {
            const nomF = FOURNISSEURS[f] ?? f;
            return (
              <Champ key={f} groupe libelle={nomF}>
                {lu.fournisseurs?.includes(f) ? (
                  <Action disabled={occupe} aria-label={`Détacher ${nomF}`} onClick={() => void agir(async () => {
                    await demander(`/api/auth/oauth/${f}`, undefined, 'DELETE');
                    return `${nomF} détaché.`;
                  })}>Détacher</Action>
                ) : !logiciel && disponibles.includes(f) && (
                  <Action disabled={occupe} aria-label={`Rattacher ${nomF}`} onClick={() => void rattacher(f)}>Rattacher</Action>
                )}
              </Champ>
            );
          })}
        </SectionFiche>
      )}
      <SectionFiche titre="Appareils">
        {erreurAppareils && <p className="texte-f">{erreurAppareils}</p>}
        {appareils.map((a) => (
          <Champ key={a.id} groupe className="app-l" titre={`Connecté le ${jourEtHeure(a.creeLe)}`}
            libelle={<><b>{a.appareil}</b><small>{a.courante ? 'Cet appareil' : `Vu le ${jourEtHeure(a.vuLe)}`}</small></>}>
            {!a.courante && (
              <Action disabled={occupe} aria-label={`Déconnecter ${a.appareil}`} onClick={() => void agir(async () => {
                await demander(`/api/auth/sessions/${encodeURIComponent(a.id)}`, undefined, 'DELETE');
                return `${a.appareil} : déconnecté.`;
              })}>Déconnecter</Action>
            )}
          </Champ>
        ))}
        {appareils.some((a) => !a.courante) && (
          <div className="champ seul">
            <Action disabled={occupe} onClick={() => void agir(async () => {
              const { fermees = 0 } = await demander<{ fermees?: number }>('/api/auth/sessions/fermer-tout', {});
              return fermees > 1 ? `${fermees} autres appareils sont déconnectés.` : 'L’autre appareil est déconnecté.';
            })}>Déconnecter partout ailleurs</Action>
          </div>
        )}
      </SectionFiche>
      <SectionFiche titre="Session">
        <div className="champ seul"><Action rouge disabled={occupe} onClick={() => void deconnecter()}>Se déconnecter</Action></div>
      </SectionFiche>
      <SectionFiche titre="Suppression">
        <div className="champ seul"><Action rouge disabled={occupe} aria-haspopup="dialog" onClick={() => setSuppression(true)}>Supprimer mon compte</Action></div>
      </SectionFiche>
      {suppression && (
        <Confirmer question="Supprimer votre compte ?" detail="Le compte, ses sessions et toutes ses données d'Illusion sont effacés aussitôt. Cette action ne s'annule pas."
          action="Supprimer" onAnnuler={() => setSuppression(false)} onConfirmer={() => {
            setSuppression(false);
            return supprimer();
          }} />
      )}
      {processus?.sorte === 'mdp' && <ProcessusMotDePasse compte={lu} fermer={fermer} relire={relire} />}
      {processus && processus.sorte !== 'mdp' && (
        <ProcessusDeuxFacteurs sorte={processus.sorte} qr={processus.sorte === 'activer' ? processus.qr : null} compte={lu} fermer={fermer} dire={dire} relire={relire} />
      )}
      {modale}
    </div>
  );
}
