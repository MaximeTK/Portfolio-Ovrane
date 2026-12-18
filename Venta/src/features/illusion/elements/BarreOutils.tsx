'use client';

import './barre-outils.css';
import type { ComponentProps, ComponentPropsWithoutRef, ReactNode } from 'react';
import { BoutonFermer } from '../dock/Panneau';
import { Action, Repli } from './Action';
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
        {ajout && (
          <Action className="bo-ajout" iconeApres={ICONES.plus} title={libelle} {...bouton}>
            <Repli libelle={libelle} />
          </Action>
        )}
        {children}
      </div>
    </div>
  );
}

// Barre d'une sélection : annuler, le nombre, tout sélectionner, puis supprimer
// `children` : les gestes propres à la page, posés avant Supprimer
export function BarreSelection({
  n, feminin, toutes, toutSelectionner, vider, supprimer, children,
}: {
  n: number;
  feminin?: boolean;
  // Tout est déjà coché : « Tout sélectionner » s'éteint sans bouger
  toutes: boolean;
  toutSelectionner: () => void;
  vider: () => void;
  supprimer?: ComponentPropsWithoutRef<'button'> & { libelle?: string };
  children?: ReactNode;
}) {
  if (!n) return null;
  const { libelle = 'Supprimer', ...bouton } = supprimer ?? {};
  return (
    <div className="barre-sel" role="group" aria-label="Sélection">
      <BoutonFermer titre="Tout désélectionner" onClick={vider} />
      <span className="bs-n">
        {n.toLocaleString('fr-FR')} sélectionné{feminin ? 'e' : ''}{n > 1 ? 's' : ''}
      </span>
      <Action className="bs-tout" disabled={toutes} onClick={toutSelectionner}>
        Tout sélectionner
      </Action>
      {children}
      {supprimer && <Action rouge icone={ICONES.supprimer} {...bouton}>{libelle}</Action>}
    </div>
  );
}
