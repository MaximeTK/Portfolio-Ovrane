'use client';

import './compte.css';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { lireJson, posterJson } from '@/lib/reseau';
import { INDISPONIBLE } from '@/lib/messages';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { deconnecterTout } from '@/features/logiciel/pont';
import { aOublier, effacerBrouillons } from '../../stockage';
import { Fenetre } from '../../dock/Dock';
import { PageDock } from '../../activite/PageDock';
import { Action } from '../../elements/Action';
import { ChampSaisie, SectionFiche } from '../../elements/Champ';
import { useAvis } from '../../elements/Avis';
import { message } from '../../elements/format';
import type { ProprietesPage } from '../liste';

export type CompteOvrane = { pseudo: string; email: string; photo?: string };

// Le compte Ovrane de la session : la page et la barre latérale le lisent
export const useCompteOvrane = create<{ compte: CompteOvrane | null; relire: () => Promise<void> }>((set) => ({
  compte: null,
  relire: async () => set({ compte: (await lireJson<{ compte: CompteOvrane | null }>('/api/auth/compte').catch(() => null))?.compte ?? null }),
}));
aOublier(() => useCompteOvrane.setState({ compte: null }));

// Les initiales du pseudo, à défaut de photo
export const initialesDe = (nom: string) => nom.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase();

// POST au relais ; l'erreur du serveur devient celle du geste
async function poster<T>(chemin: string, corps: object) {
  const res = await posterJson(chemin, corps).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(data?.error || INDISPONIBLE);
  return data as T;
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

// Le compte connecté à Ovrane : photo, pseudo, e-mail, mot de passe, session
function Compte({ nom }: { nom: string }) {
  const { dire, vue } = useAvis('avis', true);
  const logiciel = useModeLogiciel();
  const lu = useCompteOvrane((s) => s.compte);
  const [pseudo, setPseudo] = useState<string | null>(null);
  const [mdp, setMdp] = useState({ actuel: '', nouveau: '' });
  const [occupe, setOccupe] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void useCompteOvrane.getState().relire();
  }, []);
  const affiche = lu?.pseudo ?? nom;

  // Un geste à la fois : son avis, ou l'erreur du serveur
  const agir = async (geste: () => Promise<string>) => {
    if (occupe) return;
    setOccupe(true);
    try {
      dire(await geste());
      await useCompteOvrane.getState().relire();
    } catch (e) {
      dire(message(e), true);
    } finally {
      setOccupe(false);
    }
  };
  const poserPhoto = (photo: string | null) => agir(async () => {
    await poster('/api/auth/photo', { photo });
    return photo ? 'Photo changée.' : 'Photo retirée.';
  });
  const deconnecter = () => agir(async () => {
    if (logiciel) await deconnecterTout();
    else {
      await poster('/api/auth/logout', {});
      effacerBrouillons();
      window.location.assign('/connexion');
    }
    return 'Déconnexion…';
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
              <Action className="enregistrer" disabled={occupe || pseudo === null || !pseudo.trim() || pseudo.trim() === affiche}
                onClick={() => void agir(async () => {
                  const r = await poster<{ pseudo: string }>('/api/auth/pseudo', { pseudo });
                  setPseudo(null);
                  return `Pseudo enregistré : ${r.pseudo}.`;
                })}>
                Enregistrer
              </Action>
            </SectionFiche>
          </div>
          <div className="colonne-f">
            <SectionFiche titre="Mot de passe">
              <form onSubmit={(e) => {
                e.preventDefault();
                void agir(async () => {
                  await poster('/api/auth/mot-de-passe', mdp);
                  setMdp({ actuel: '', nouveau: '' });
                  return 'Mot de passe changé : vos autres sessions sont fermées.';
                });
              }}>
                <input type="text" autoComplete="username" value={lu?.email ?? ''} readOnly hidden />
                <ChampSaisie id="compte-actuel" libelle="Mot de passe actuel" type="password" autoComplete="current-password" maxLength={128}
                  value={mdp.actuel} onChange={(e) => setMdp((m) => ({ ...m, actuel: e.target.value }))} />
                <ChampSaisie id="compte-nouveau" libelle="Nouveau mot de passe" type="password" autoComplete="new-password" minLength={12} maxLength={72}
                  value={mdp.nouveau} onChange={(e) => setMdp((m) => ({ ...m, nouveau: e.target.value }))} />
                <Action type="submit" disabled={occupe || !mdp.actuel || mdp.nouveau.length < 12}>Changer le mot de passe</Action>
              </form>
            </SectionFiche>
          </div>
          <div className="colonne-f">
            <SectionFiche titre="Session">
              <Action rouge disabled={occupe} onClick={() => void deconnecter()}>Se déconnecter</Action>
            </SectionFiche>
          </div>
        </div>
      </div>
      {vue}
    </Fenetre>
  );
}
