'use client';

import './compte.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { lireJson } from '@/lib/reseau';
import { FOURNISSEURS, INDISPONIBLE } from '@/lib/messages';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { deconnecterTout } from '@/features/logiciel/pont';
import { aOublier, effacerBrouillons } from '../../stockage';
import { Fenetre } from '../../dock/Dock';
import { Confirmer } from '../../dock/Panneau';
import { PageDock } from '../../activite/PageDock';
import { Action } from '../../elements/Action';
import { ChampSaisie, SectionFiche } from '../../elements/Champ';
import { useAvis, type Dire } from '../../elements/Avis';
import { jourEtHeure, message } from '../../elements/format';
import type { ProprietesPage } from '../liste';

export type CompteOvrane = {
  pseudo: string; email: string; photo?: string; role?: 'admin' | 'utilisateur'; etat?: string; emailVerifie?: boolean;
  deuxiemeFacteur?: boolean; fournisseurs?: string[]; motDePasse?: boolean; emailEnAttente?: string | null;
};
type Appareil = { id: string; appareil: string; creeLe: string; vuLe: string; courante: boolean };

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

export default function PageCompte({ compte }: ProprietesPage) {
  return (
    <PageDock id="compte" principal="compte" panneau={null}>
      <Compte nom={compte.pseudo || compte.email} />
    </PageDock>
  );
}

// Le compte connecté à Ovrane : identité, adresse, sécurité, appareils, session
function Compte({ nom }: { nom: string }) {
  const { dire, vue } = useAvis('avis', true);
  const logiciel = useModeLogiciel();
  const lu = useCompteOvrane((s) => s.compte);
  const [pseudo, setPseudo] = useState<string | null>(null);
  // null : la nouvelle adresse suit celle en attente
  const [adresse, setAdresse] = useState<string | null>(null);
  const [mdp, setMdp] = useState({ actuel: '', nouveau: '', code: '' });
  // Double authentification : QR à scanner, puis codes de secours montrés une fois
  const [enrolement, setEnrolement] = useState<{ qr: string; secret: string } | null>(null);
  const [premier, setPremier] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [preuve2fa, setPreuve2fa] = useState(SANS_PREUVE);
  const [disponibles, setDisponibles] = useState<string[]>([]);
  const [appareils, setAppareils] = useState<Appareil[]>([]);
  const [erreurAppareils, setErreurAppareils] = useState('');
  const [suppression, setSuppression] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);

  const relireAppareils = useCallback(() => demander<Appareil[]>('/api/auth/sessions').then((liste) => {
    setAppareils(Array.isArray(liste) ? liste : []);
    setErreurAppareils('');
  }, (e) => setErreurAppareils(message(e))), []);
  useEffect(() => {
    void useCompteOvrane.getState().relire();
    void relireAppareils();
    demander<string[]>('/api/auth/oauth/fournisseurs').then((liste) => setDisponibles(Array.isArray(liste) ? liste : []), () => undefined);
  }, [relireAppareils]);
  // Mot de passe changé, 2FA activée : les autres sessions ferment, la liste suit
  const { occupe, agir, modale } = useGestes(lu, dire, () => Promise.all([useCompteOvrane.getState().relire(), relireAppareils()]));
  const affiche = lu?.pseudo ?? nom;
  const nouvelle = adresse ?? lu?.emailEnAttente ?? '';
  const renvoi = !!lu?.emailEnAttente && nouvelle.trim().toLowerCase() === lu.emailEnAttente.toLowerCase();
  const sansMdp = lu?.motDePasse === false;
  const liens = [...new Set([...disponibles, ...(lu?.fournisseurs ?? [])])];

  const poserPhoto = (photo: string | null) => agir(async () => {
    await demander('/api/auth/photo', { photo });
    return photo ? 'Photo changée.' : 'Photo retirée.';
  });
  const deconnecter = () => agir(async () => {
    if (logiciel) await deconnecterTout();
    else {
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
  // Activation ou nouveaux codes : les dix codes de secours, montrés une fois
  const codesSecours = (chemin: string, corps: object, avis: string) => agir(async (p) => {
    const r = await demander<{ codesSecours?: string[] }>(chemin, { ...corps, ...p });
    setEnrolement(null);
    setPremier('');
    setPreuve2fa(SANS_PREUVE);
    setCodes(r.codesSecours ?? []);
    return avis;
  });
  const supprimer = () => agir(async (p) => {
    await demander('/api/auth/supprimer', p);
    effacerBrouillons();
    if (logiciel) await deconnecterTout();
    else window.location.assign('/');
    return 'Compte supprimé.';
  });

  return (
    <Fenetre id="compte" aria-label="Compte" titrePrise="Glisser pour détacher le compte">
      <div className="outils">
        <p className="filtre titre-groupe"><span>Compte</span></p>
      </div>
      <div className="defile">
        <div className="form-colonnes">
          <div className="colonne-f">
            <SectionFiche titre="Photo">
              <div className="photo-c">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {lu?.photo ? <img className="bl-avatar" src={lu.photo} alt="" /> : <span className="bl-avatar" aria-hidden="true">{initialesDe(affiche)}</span>}
                <div className="gestes-c">
                  <Action disabled={occupe} onClick={() => fichier.current?.click()}>Changer la photo</Action>
                  {lu?.photo && <Action disabled={occupe} onClick={() => void poserPhoto(null)}>Retirer</Action>}
                </div>
                <input ref={fichier} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Photo du compte"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void reduire(f).then(poserPhoto, (err) => dire(message(err), true));
                  }} />
              </div>
            </SectionFiche>
          </div>
          <div className="colonne-f">
            <SectionFiche titre="Identité">
              <ChampSaisie id="compte-pseudo" libelle="Pseudo" maxLength={25} autoComplete="nickname" value={pseudo ?? affiche}
                onChange={(e) => setPseudo(e.target.value)} />
              <ChampSaisie id="compte-email" libelle="E-mail" type="email" value={lu?.email ?? ''} readOnly />
              <Action plein className="enregistrer" disabled={occupe || pseudo === null || !pseudo.trim() || pseudo.trim() === affiche}
                onClick={() => void agir(async () => {
                  const r = await demander<{ pseudo: string }>('/api/auth/pseudo', { pseudo });
                  setPseudo(null);
                  return `Pseudo enregistré : ${r.pseudo}.`;
                })}>
                Enregistrer
              </Action>
            </SectionFiche>
          </div>
          <div className="colonne-f">
            <SectionFiche titre="Adresse">
              {lu?.emailEnAttente && (
                <div className="attente-c">
                  <p className="texte-f">Changement en attente : <b>{lu.emailEnAttente}</b></p>
                  <Action disabled={occupe} onClick={() => void agir(async () => {
                    await demander('/api/auth/email', undefined, 'DELETE');
                    setAdresse(null);
                    return 'Changement d’adresse abandonné.';
                  })}>Annuler le changement</Action>
                </div>
              )}
              <form onSubmit={(e) => {
                e.preventDefault();
                void agir(async (p) => {
                  await demander('/api/auth/email', { nouvelle: nouvelle.trim(), ...p });
                  setAdresse(null);
                  return `Un lien de confirmation vient de partir vers ${nouvelle.trim()}. Il vaut 1 heure.`;
                });
              }}>
                <ChampSaisie id="compte-nouvelle" libelle="Nouvelle adresse" type="email" autoComplete="email" maxLength={254} value={nouvelle}
                  onChange={(e) => setAdresse(e.target.value)} />
                <Action type="submit" disabled={occupe || !nouvelle.trim() || nouvelle.trim().toLowerCase() === lu?.email}>
                  {renvoi ? 'Renvoyer le lien' : 'Changer l’adresse'}
                </Action>
              </form>
            </SectionFiche>
          </div>
          <div className="colonne-f">
            <SectionFiche titre="Mot de passe">
              <form onSubmit={(e) => {
                e.preventDefault();
                void agir(async (p) => {
                  // Sans mot de passe encore, la session récente suffit à en définir un
                  await demander('/api/auth/mot-de-passe', { actuel: sansMdp ? '' : mdp.actuel, nouveau: mdp.nouveau, ...(mdp.code ? { code: mdp.code } : {}), ...p });
                  setMdp({ actuel: '', nouveau: '', code: '' });
                  return sansMdp ? 'Mot de passe défini : vos autres sessions sont fermées.' : 'Mot de passe changé : vos autres sessions sont fermées.';
                });
              }}>
                <input type="text" autoComplete="username" value={lu?.email ?? ''} readOnly hidden />
                {!sansMdp && (
                  <ChampSaisie id="compte-actuel" libelle="Mot de passe actuel" type="password" autoComplete="current-password" maxLength={128}
                    value={mdp.actuel} onChange={(e) => setMdp((m) => ({ ...m, actuel: e.target.value }))} />
                )}
                {!sansMdp && lu?.deuxiemeFacteur && (
                  <ChampSaisie id="compte-mdp-code" libelle="Code d'authentification" autoComplete="one-time-code" maxLength={32}
                    value={mdp.code} onChange={(e) => setMdp((m) => ({ ...m, code: e.target.value.trim() }))} />
                )}
                <ChampSaisie id="compte-nouveau" libelle="Nouveau mot de passe" type="password" autoComplete="new-password" minLength={12} maxLength={72}
                  value={mdp.nouveau} onChange={(e) => setMdp((m) => ({ ...m, nouveau: e.target.value }))} />
                <Action type="submit" disabled={occupe || !lu || (!sansMdp && (!mdp.actuel || (!!lu.deuxiemeFacteur && !mdp.code))) || mdp.nouveau.length < 12}>
                  {sansMdp ? 'Définir le mot de passe' : 'Changer le mot de passe'}
                </Action>
              </form>
            </SectionFiche>
          </div>
          <div className="colonne-f">
            <SectionFiche titre="Double authentification">
              {codes ? (
                <>
                  <ul className="codes-c" aria-label="Codes de secours">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
                  <div className="gestes-c ligne">
                    <Action onClick={() => void navigator.clipboard.writeText(codes.join('\n')).then(() => dire('Codes copiés.'), () => dire('Copie refusée par le navigateur.', true))}>
                      Copier
                    </Action>
                    <Action onClick={() => setCodes(null)}>Terminé</Action>
                  </div>
                </>
              ) : enrolement ? (
                <form onSubmit={(e) => {
                  e.preventDefault();
                  void codesSecours('/api/auth/2fa/activer', { code: premier }, 'Double authentification activée : gardez ces codes hors de l’ordinateur.');
                }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="qr-c" src={enrolement.qr} alt="QR code à scanner avec votre application d'authentification" />
                  <ChampSaisie id="compte-cle" libelle="Clé" className="saisie mono-c" value={enrolement.secret} readOnly />
                  <ChampSaisie id="compte-premier" libelle="Premier code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={premier}
                    onChange={(e) => setPremier(e.target.value.replace(/\D/g, ''))}
                    // Collé (« 123 456 »), le code serait coupé par maxLength avant le tri
                    onPaste={(e) => {
                      e.preventDefault();
                      setPremier(e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6));
                    }} />
                  <div className="gestes-c ligne">
                    <Action type="submit" disabled={occupe || premier.length !== 6}>Activer</Action>
                    <Action onClick={() => {
                      setEnrolement(null);
                      setPremier('');
                    }}>Annuler</Action>
                  </div>
                </form>
              ) : lu?.deuxiemeFacteur ? (
                <>
                  <p className="texte-f"><span className="eo env">Active</span></p>
                  <ChampsPreuve id="compte-2fa" compte={lu} preuve={preuve2fa} poser={setPreuve2fa} />
                  <div className="gestes-c ligne">
                    <Action disabled={occupe || !preuvePrete(lu, preuve2fa)}
                      onClick={() => void codesSecours('/api/auth/2fa/secours', corpsPreuve(preuve2fa), 'Nouveaux codes de secours : les anciens ne valent plus.')}>
                      Nouveaux codes de secours
                    </Action>
                    <Action rouge disabled={occupe || !preuvePrete(lu, preuve2fa)} onClick={() => void agir(async (p) => {
                      await demander('/api/auth/2fa/desactiver', { ...corpsPreuve(preuve2fa), ...p });
                      setPreuve2fa(SANS_PREUVE);
                      return 'Double authentification désactivée.';
                    })}>
                      Désactiver
                    </Action>
                  </div>
                </>
              ) : (
                <>
                  <p className="texte-f"><span className="eo">Inactive</span></p>
                  <Action disabled={occupe || !lu} onClick={() => void agir(async (p) => {
                    setEnrolement(await demander<{ qr: string; secret: string }>('/api/auth/2fa/commencer', p));
                    return 'Scannez le QR code, puis entrez le premier code.';
                  })}>
                    Activer
                  </Action>
                </>
              )}
            </SectionFiche>
          </div>
          {liens.length > 0 && (
            <div className="colonne-f">
              <SectionFiche titre="Connexions">
                <ul className="liste-f">
                  {liens.map((f) => {
                    const nomF = FOURNISSEURS[f] ?? f;
                    return (
                      <li key={f}>
                        <span>{nomF}</span>
                        {lu?.fournisseurs?.includes(f) ? (
                          <Action className="d" disabled={occupe} onClick={() => void agir(async () => {
                            await demander(`/api/auth/oauth/${f}`, undefined, 'DELETE');
                            return `${nomF} détaché.`;
                          })}>Détacher {nomF}</Action>
                        ) : !logiciel && disponibles.includes(f) && (
                          <Action className="d" disabled={occupe} onClick={() => void rattacher(f)}>Rattacher {nomF}</Action>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </SectionFiche>
            </div>
          )}
          <div className="colonne-f">
            <SectionFiche titre="Appareils">
              {erreurAppareils && <p className="texte-f">{erreurAppareils}</p>}
              <ul className="liste-f appareils-c">
                {appareils.map((a) => (
                  <li key={a.id}>
                    <span className="app-c" title={`Connecté le ${jourEtHeure(a.creeLe)}`}>
                      <b>{a.appareil}</b>
                      <small>{a.courante ? 'Cet appareil' : `Vu le ${jourEtHeure(a.vuLe)}`}</small>
                    </span>
                    {!a.courante && (
                      <Action className="d" disabled={occupe} onClick={() => void agir(async () => {
                        await demander(`/api/auth/sessions/${encodeURIComponent(a.id)}`, undefined, 'DELETE');
                        return `${a.appareil} : déconnecté.`;
                      })}>Déconnecter</Action>
                    )}
                  </li>
                ))}
              </ul>
              {appareils.some((a) => !a.courante) && (
                <Action disabled={occupe} onClick={() => void agir(async () => {
                  const { fermees = 0 } = await demander<{ fermees?: number }>('/api/auth/sessions/fermer-tout', {});
                  return fermees > 1 ? `${fermees} autres appareils sont déconnectés.` : 'L’autre appareil est déconnecté.';
                })}>Déconnecter partout ailleurs</Action>
              )}
            </SectionFiche>
          </div>
          <div className="colonne-f">
            <SectionFiche titre="Session">
              <Action rouge disabled={occupe} onClick={() => void deconnecter()}>Se déconnecter</Action>
            </SectionFiche>
            <SectionFiche titre="Suppression">
              <Action rouge disabled={occupe} aria-haspopup="dialog" onClick={() => setSuppression(true)}>Supprimer mon compte</Action>
            </SectionFiche>
          </div>
        </div>
      </div>
      {suppression && (
        <Confirmer question="Supprimer votre compte ?" detail="Le compte, ses sessions et toutes ses données d'Illusion sont effacés aussitôt. Cette action ne s'annule pas."
          action="Supprimer" onAnnuler={() => setSuppression(false)} onConfirmer={() => {
            setSuppression(false);
            return supprimer();
          }} />
      )}
      {modale}
      {vue}
    </Fenetre>
  );
}
