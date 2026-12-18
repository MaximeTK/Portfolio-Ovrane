'use client';

import { useCallback, useEffect, useRef, useState, type ComponentPropsWithRef, type ReactNode, type RefObject } from 'react';
import { Verre } from '@/features/fenetres/Verre';
import { Champ, LIMITES } from './Champ';
import { ICONES } from './icones';

// Tant que le menu est ouvert, un clic hors de son hôte le ferme
export function useClicDehors(ouvert: boolean, fermer: () => void) {
  const hote = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      if (!hote.current?.contains(e.target as Node)) fermer();
    };
    document.addEventListener('pointerdown', dehors);
    return () => document.removeEventListener('pointerdown', dehors);
  }, [ouvert, fermer]);
  return hote;
}

// Menu autonome : Échap le ferme avant la page ; `arreter` la laisse sourde
export function useMenu(arreter = false) {
  const [ouvert, setOuvert] = useState(false);
  const fermer = useCallback(() => setOuvert(false), []);
  const hote = useClicDehors(ouvert, fermer);
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (arreter) e.stopPropagation();
      fermer();
    };
    document.addEventListener('keydown', echap, true);
    return () => document.removeEventListener('keydown', echap, true);
  }, [ouvert, arreter, fermer]);
  return { ouvert, setOuvert, fermer, hote };
}

// Le menu en verre, posé sous son bouton ; le rayon des halos vient de .menu
export function Menu({ className, ...reste }: ComponentPropsWithRef<'div'>) {
  return <Verre className={`menu${className ? ` ${className}` : ''}`} {...reste} />;
}

// Une ligne de menu ; `actif` l'allume et la dit choisie aux lecteurs d'écran
export function OptionMenu({ actif = false, className, ...reste }: ComponentPropsWithRef<'button'> & { actif?: boolean }) {
  return <button type="button" role="option" aria-selected={actif} className={`menu-option${actif ? ' actif' : ''}${className ? ` ${className}` : ''}`} {...reste} />;
}

// Le bouton d'un filtre : son libellé, sa valeur, son chevron
export function BoutonFiltre({ lib, valeur, actif, icone = ICONES.chevron, ...bouton }: Omit<ComponentPropsWithRef<'button'>, 'value'> & { lib?: ReactNode; valeur: ReactNode; actif?: boolean; icone?: ReactNode }) {
  return (
    <button type="button" className={`filtre${actif ? ' actif' : ''}`} aria-haspopup="listbox" {...bouton}>
      <span>{lib && <span className="lib">{lib}</span>}{valeur}</span>{icone}
    </button>
  );
}

// Le nom d'un groupe, à la place d'un filtre et dessiné comme lui
export function TitreGroupe({ titre }: { titre: ReactNode }) {
  return <p className="filtre titre-groupe"><span><span className="lib">Groupe</span>{titre}</span></p>;
}

export type ChoixMenu = { cle: string; libelle: ReactNode; n?: number; fin?: ReactNode };
type ProprietesFiltre = Omit<ComponentPropsWithRef<'button'>, 'value'> & {
  lib?: string; valeur: ReactNode; actif?: boolean; icone?: ReactNode;
  // Le nom du menu pour les lecteurs d'écran, par défaut le libellé
  titre?: string;
  choix?: ChoixMenu[]; courant?: string; choisir?: (cle: string) => void;
  classeHote?: string; classeMenu?: string; children?: ReactNode;
};

function FiltreEtMenu({ hote, ouvert, basculer, fermer, lib, titre = lib, choix, courant, choisir, classeHote, classeMenu, children, ...bouton }: ProprietesFiltre & {
  hote: RefObject<HTMLDivElement | null>; ouvert: boolean; basculer: () => void; fermer: () => void;
}) {
  return (
    <div ref={hote} className={`menu-hote${classeHote ? ` ${classeHote}` : ''}`}>
      <BoutonFiltre lib={lib} aria-expanded={ouvert} onClick={basculer} {...bouton} />
      {ouvert && (
        <Menu className={classeMenu} role="listbox" aria-label={titre}>
          <div className="menu-liste">
            {choix?.map((c) => (
              <OptionMenu key={c.cle} actif={c.cle === courant} onClick={() => {
                choisir?.(c.cle);
                fermer();
              }}>
                {c.libelle}{c.n !== undefined && <span className="compteur">{c.n}</span>}{c.fin}
              </OptionMenu>
            ))}
            {children}
          </div>
        </Menu>
      )}
    </div>
  );
}

// Un filtre et son menu : clic ailleurs ou Échap le referme
export function MenuFiltre({ arreter, ...filtre }: ProprietesFiltre & { arreter?: boolean }) {
  const { ouvert, setOuvert, fermer, hote } = useMenu(arreter);
  return <FiltreEtMenu hote={hote} ouvert={ouvert} basculer={() => setOuvert((o) => !o)} fermer={fermer} {...filtre} />;
}

// Le même, tenu par la page : un seul de ses menus reste ouvert à la fois
export function MenuTenu({ ouvert, basculer, fermer, ...filtre }: ProprietesFiltre & { ouvert: boolean; basculer: () => void; fermer: () => void }) {
  const hote = useClicDehors(ouvert, fermer);
  return <FiltreEtMenu hote={hote} ouvert={ouvert} basculer={basculer} fermer={fermer} {...filtre} />;
}

// Un choix d'un menu à cases : `classe` porte sa teinte
type ChoixCoche = { cle: string; libelle: string; classe?: string; disabled?: boolean };

// Plusieurs choix à la fois : chaque ligne, un carré puis son libellé
export function MenuCoches({ lib, valeur, titre = lib, choix, coches, basculer }: {
  lib: string; valeur: ReactNode; titre?: string; choix: ChoixCoche[]; coches: string[];
  basculer: (cle: string) => void;
}) {
  const { ouvert, setOuvert, hote } = useMenu(true);
  return (
    <div ref={hote} className="menu-hote menu-coches">
      <BoutonFiltre lib={lib} valeur={valeur} actif={coches.length > 0} aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)} />
      {ouvert && (
        <Menu role="listbox" aria-multiselectable="true" aria-label={titre}>
          <div className="menu-liste">
            {choix.map((c) => (
              <OptionMenu key={c.cle} actif={coches.includes(c.cle)} className={c.classe} disabled={c.disabled} onClick={() => basculer(c.cle)}>
                <span className="carre-m" aria-hidden="true" />{c.libelle}
              </OptionMenu>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}

// Les options d'une page en choix de menu : un compte négatif ne s'affiche pas
export const choixDe = (options: { valeur: string; nom: string; compte: number }[]): ChoixMenu[] =>
  options.map((o) => ({ cle: o.valeur, libelle: o.nom, n: o.compte >= 0 ? o.compte : undefined }));

// Une valeur d'un choix à chercher : son nom, et son nombre s'il en a un
export type OptionChoix = { valeur: string; nom: string; n?: number };
// Sans accents ni casse : « energie » trouve « Énergie »
const plat = (texte: string) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Choix unique à chercher : on tape, la liste se resserre ; clic ou Entrée choisit
// `libre` : le texte tapé se choisit aussi, en tête, comme « contient »
// `nu` : sans libellé au-dessus, la rangée qui le porte le nomme
export function ChoixCherche({ id, libelle, valeur, options, choisir, disabled, libre, nu }: {
  id: string; libelle: string; valeur: string; options: OptionChoix[]; choisir: (valeur: string) => void; disabled?: boolean; libre?: boolean; nu?: boolean;
}) {
  const [q, setQ] = useState('');
  // Le champ a la main : il montre la saisie, la valeur choisie passe en aide
  const [main, setMain] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const [vise, setVise] = useState(0);
  const texte = (o?: OptionChoix) => (!o ? '' : o.n === undefined ? o.nom : `${o.nom} · ${o.n}`);
  const courant = texte(options.find((o) => o.valeur === valeur)) || (libre ? valeur : '');
  const cherche = plat(q.trim());
  const filtres = cherche ? options.filter((o) => plat(o.nom).includes(cherche)) : options;
  const trouves = libre && q.trim() ? [{ valeur: q.trim(), nom: `Contient « ${q.trim()} »` }, ...filtres] : filtres;
  const fermer = () => {
    setOuvert(false);
    setQ('');
    setVise(0);
  };
  const prendre = (o: OptionChoix) => {
    choisir(o.valeur);
    fermer();
  };
  // L'option visée au clavier reste à l'écran dans une longue liste
  useEffect(() => {
    if (ouvert) document.getElementById(`${id}-o${vise}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, ouvert, vise]);
  const champ = (
      <div className="choix-hote">
        <input
          id={id} className={`saisie${ouvert ? ' ouvert' : ''}`} type="text" role="combobox" autoComplete="off" maxLength={LIMITES.ligne} disabled={disabled} title={courant}
          aria-label={nu ? libelle : undefined} placeholder={courant || 'Chercher…'} value={main ? q : courant} aria-autocomplete="list" aria-expanded={ouvert && trouves.length > 0}
          aria-controls={`${id}-liste`} aria-activedescendant={ouvert && trouves[vise] ? `${id}-o${vise}` : undefined}
          onFocus={() => {
            setMain(true);
            setOuvert(true);
          }}
          onClick={() => setOuvert(true)}
          onBlur={() => {
            setMain(false);
            fermer();
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setVise(0);
            setOuvert(true);
          }}
          onKeyDown={(e) => {
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && trouves.length) {
              e.preventDefault();
              setOuvert(true);
              setVise((v) => (v + (e.key === 'ArrowDown' ? 1 : -1) + trouves.length) % trouves.length);
            } else if (e.key === 'Enter' && ouvert && trouves[vise]) {
              e.preventDefault();
              prendre(trouves[vise]);
            } else if (e.key === 'Escape' && ouvert) {
              // Échap ferme la liste, pas la fenêtre qui la porte
              e.preventDefault();
              e.stopPropagation();
              fermer();
            }
          }}
        />
        {ICONES.chevron}
        {ouvert && trouves.length > 0 && (
          // Au-dessus de la page, comme une liste native : la fenêtre ne la coupe pas
          <Menu id={`${id}-liste`} role="listbox" aria-label={libelle} className="menu-choix" popover="manual"
            ref={(menu) => { if (menu && !menu.matches(':popover-open')) menu.showPopover(); }}>
            <div className="menu-liste">
              {trouves.map((o, i) => (
                <OptionMenu key={`${i}:${o.valeur}`} id={`${id}-o${i}`} actif={o.valeur === valeur} className={i === vise ? 'vise' : undefined} tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(o)}>
                  <span className="nom">{o.nom}</span>{o.n !== undefined && <span className="compteur">{o.n}</span>}
                </OptionMenu>
              ))}
            </div>
          </Menu>
        )}
      </div>
  );
  return nu ? champ : <Champ pour={id} libelle={libelle}>{champ}</Champ>;
}
