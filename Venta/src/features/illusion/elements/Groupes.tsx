'use client';

import './groupes.css';
import { useState, type ComponentProps, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from 'react';
import { useModeDock, usePanneau } from '../dock/Dock';
import { MarqueAdmin } from '../dock/Panneau';
import { Action } from './Action';
import { ICONES } from './icones';

export type GroupeSommaire = { cle: string; titre: string; admin?: boolean };

// Réglages : le sommaire des parties et de leurs groupes, puis le groupe
export function CadreReglages({ parties, groupe, choisir, ouvert = false, titre, admin, aide, pied, children }: {
  parties: [string, GroupeSommaire[]][]; groupe: string; choisir: (cle: string) => void; ouvert?: boolean;
  titre: ReactNode; admin?: boolean; aide?: ReactNode; pied?: ReactNode; children: ReactNode;
}) {
  // Téléphone : la liste des groupes d'abord, puis le groupe avec son retour
  const [liste, setListe] = useState(!ouvert);
  return (
    <div className={`rg${liste ? ' liste' : ''}`}>
      <nav className="som" aria-label="Parties des réglages">
        {parties.map(([partie, groupes]) => (
          <div key={partie} className="som-partie">
            <h2 className="som-cat">{partie}</h2>
            {groupes.map((g) => (
              <button key={g.cle} type="button" className={`rub${g.cle === groupe ? ' actif' : ''}`} aria-current={g.cle === groupe ? 'page' : undefined}
                onClick={() => {
                  choisir(g.cle);
                  setListe(false);
                }}>
                <span className="rub-lib">{g.titre}</span>{g.admin && <MarqueAdmin />}{ICONES.chevron}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="zone">
        <header className="rg-tete">
          <div className="rg-ligne">
            <button type="button" className="rg-retour" aria-label="Revenir aux réglages" onClick={() => setListe(true)}>{ICONES.fleche}</button>
            <h2 className="rg-titre">{titre}{admin && <MarqueAdmin />}</h2>
          </div>
          {aide && <p className="rg-aide">{aide}</p>}
        </header>
        <div className="defile"><div className="contenu">{children}</div></div>
        {pied}
      </div>
    </div>
  );
}

// Cadre des pages à groupes : la navigation à gauche, le contenu à droite
export function CorpsGroupes({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  return (
    <div className="corps-groupes">
      <nav className="groupes" aria-label="Groupes">{nav}</nav>
      {children}
    </div>
  );
}

// Une entrée de la navigation : `actif` pour le groupe montré
export function Rubrique({ actif, allume, className, ...bouton }: ComponentPropsWithoutRef<'button'> & { actif?: boolean; allume?: boolean }) {
  return <button type="button" className={`rubrique${actif ? ' actif' : ''}${allume ? ' allume' : ''}${className ? ` ${className}` : ''}`} aria-current={actif ? 'page' : undefined} {...bouton} />;
}

// Une entrée qui ouvre un onglet du panneau, ou le referme
export function RubriqueOnglet({ cle, ...bouton }: ComponentPropsWithoutRef<'button'> & { cle: string }) {
  const { onglet, ouvrir, fermer } = usePanneau();
  return <Rubrique allume={onglet === cle} aria-expanded={onglet === cle} onClick={() => (onglet === cle ? fermer() : ouvrir(cle))} {...bouton} />;
}

// Comme une fiche : gauche, la fenêtre choisie ; droit, une nouvelle fenêtre
// Mode fixe : un dialogue au centre, sans clic droit ; `avant` prépare l'onglet
export function useOuvreur() {
  const { ouvrir, ouvrirFenetre } = usePanneau();
  const { fixe, ouvrirDialogue } = useModeDock();
  return (cle: string, avant?: () => void) => ({
    onClick: () => {
      avant?.();
      if (fixe) ouvrirDialogue(cle);
      else ouvrir(cle);
    },
    onContextMenu: (e: MouseEvent) => {
      if (fixe) return;
      e.preventDefault();
      avant?.();
      ouvrirFenetre(cle);
    },
  });
}

// Bouton qui ouvre un onglet, allumé tant qu'une fenêtre le montre
export function ActionOnglet({ cle, ...action }: ComponentProps<typeof Action> & { cle: string }) {
  const { estOuvert } = usePanneau();
  const ouvreur = useOuvreur();
  return <Action allume={estOuvert(cle)} txt aria-haspopup="dialog" aria-expanded={estOuvert(cle)} {...ouvreur(cle)} {...action} />;
}

// Le pied d'un groupe : ce qui attend, sinon `repos`, et son bouton
export function PiedGroupe({ libelles, repos = '', ...bouton }: ComponentPropsWithoutRef<'button'> & { libelles: string[]; repos?: string }) {
  const n = libelles.length;
  return (
    <div className="pied-groupe">
      <span className="etat-changes">{n ? `${n} changement${n > 1 ? 's' : ''} non enregistré${n > 1 ? 's' : ''} : ${libelles.slice(0, 3).join(', ')}${n > 3 ? '…' : ''}` : repos}</span>
      <Action plein className="enregistrer" {...bouton}>Enregistrer</Action>
    </div>
  );
}
