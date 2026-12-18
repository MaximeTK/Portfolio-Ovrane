'use client';

import './barre-outils.css';
import type { ComponentProps, ComponentPropsWithoutRef, ReactNode } from 'react';
import { Action } from './Action';
import { ChampRecherche } from './ChampRecherche';
import { ICONES } from './icones';

// Fenêtre principale : la recherche à gauche, l'ajout et les icônes à droite
// `filtre` : posé juste à droite de la recherche
export function BarreOutils({ recherche, filtre, ajout, children }: {
  recherche: ComponentProps<typeof ChampRecherche>;
  filtre?: ReactNode;
  ajout?: ComponentPropsWithoutRef<'button'> & { libelle: string };
  children?: ReactNode;
}) {
  const { libelle, ...bouton } = ajout ?? { libelle: '' };
  return (
    <div className={`outils barre-outils${filtre ? ' a-filtre' : ''}`}>
      <label className="recherche">
        {ICONES.loupe}
        <ChampRecherche {...recherche} />
      </label>
      {filtre}
      <div className="actions" role="group" aria-label="Actions">
        {ajout && <Action className="bo-ajout" iconeApres={ICONES.plus} {...bouton}><span className="bo-lib">{libelle}</span></Action>}
        {children}
      </div>
    </div>
  );
}
