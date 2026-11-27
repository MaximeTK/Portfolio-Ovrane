'use client';

import { useId, useLayoutEffect, useRef, useState, type ComponentPropsWithRef } from 'react';
import { createPortal } from 'react-dom';
import { repris, useGarder } from '../stockage';
import { LIMITES } from './Champ';
import { Menu, OptionMenu } from './Menu';

// Sans accents ni casse : « energie » trouve « Énergie »
const plat = (texte: string) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Recherches gardées par section, et suggestions montrées au plus
const RECENTES_MAX = 8;
const MONTREES_MAX = 8;

type ProprietesRecherche = Omit<ComponentPropsWithRef<'input'>, 'value' | 'onChange' | 'type'> & {
  // Les recherches récentes se gardent sous « section:recentes »
  section: string;
  // Ce que la page a déjà lu : noms, entreprises, intitulés…
  suggestions: string[];
  valeur: string;
  changer: (texte: string) => void;
  // Appelée par Entrée ou une suggestion, quand la page attend un geste
  valider?: (texte: string) => void;
};

// Champ de barre de recherche : recherches récentes, puis valeurs lues
export function ChampRecherche({ section, suggestions, valeur, changer, valider, ref, onFocus, onBlur, onKeyDown, ...champ }: ProprietesRecherche) {
  const id = useId();
  const ancre = `--recherche-${id.replace(/[^\w-]/g, '')}`;
  const moi = useRef<HTMLInputElement | null>(null);
  // La liste vit dans la racine de la page : ses styles la suivent
  const [hote, setHote] = useState<Element | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [vise, setVise] = useState(-1);
  const [recentes, setRecentes] = useState(() => repris<string[]>(`${section}:recentes`, []));
  useGarder(section, { recentes });
  // Les valeurs lues s'ajoutent : un rechargement ne vide pas la liste
  const lues = useRef(new Set<string>());
  for (const s of suggestions) lues.current.add(s);

  // Vide : les récentes ; tapée : récentes puis valeurs qui la contiennent
  const q = plat(valeur.trim());
  const liste: string[] = [];
  const vus = new Set<string>();
  for (const brut of q ? [...recentes, ...lues.current] : recentes) {
    const texte = brut.replace(/\s+/g, ' ').trim();
    const cle = plat(texte);
    if (!cle || vus.has(cle) || (q && (cle === q || !cle.includes(q)))) continue;
    vus.add(cle);
    liste.push(texte);
    if (liste.length === MONTREES_MAX) break;
  }
  const montre = ouvert && liste.length > 0;

  // La barre entière sert d'ancre : la liste prend sa largeur, juste dessous
  useLayoutEffect(() => {
    const barre = moi.current?.parentElement;
    if (!montre || !barre) return;
    setHote(barre.closest('.ov'));
    barre.style.setProperty('anchor-name', ancre);
    return () => {
      barre.style.removeProperty('anchor-name');
    };
  }, [montre, ancre]);

  const retenir = (texte: string) => {
    const t = texte.trim();
    if (t.length < 2) return;
    setRecentes((r) => [t, ...r.filter((x) => plat(x) !== plat(t))].slice(0, RECENTES_MAX));
  };
  const fermer = () => {
    setOuvert(false);
    setVise(-1);
  };
  const prendre = (texte: string) => {
    changer(texte);
    retenir(texte);
    valider?.(texte);
    fermer();
  };

  return (
    <>
      <input
        maxLength={LIMITES.ligne}
        {...champ}
        ref={(el) => {
          moi.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        type="search" role="combobox" autoComplete="off" value={valeur}
        aria-autocomplete="list" aria-expanded={montre} aria-controls={`${id}-liste`}
        aria-activedescendant={montre && vise >= 0 ? `${id}-o${vise}` : undefined}
        onChange={(e) => {
          changer(e.target.value);
          setVise(-1);
          setOuvert(true);
        }}
        onFocus={(e) => {
          setOuvert(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          retenir(valeur);
          fermer();
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && liste.length) {
            e.preventDefault();
            setOuvert(true);
            setVise((v) => (e.key === 'ArrowDown' ? (v + 1) % liste.length : v <= 0 ? liste.length - 1 : v - 1));
            return;
          }
          if (e.key === 'Enter') {
            if (montre && liste[vise]) {
              e.preventDefault();
              prendre(liste[vise]);
              return;
            }
            retenir(valeur);
            valider?.(valeur);
            fermer();
          } else if (e.key === 'Escape' && montre) {
            // Échap ferme la liste, pas la fenêtre qui porte la barre
            e.preventDefault();
            e.stopPropagation();
            fermer();
            return;
          }
          onKeyDown?.(e);
        }}
      />
      {montre && hote && createPortal(
        // Au-dessus de la page : la fenêtre ne coupe pas la liste
        <Menu id={`${id}-liste`} role="listbox" aria-label="Suggestions de recherche" className="menu-choix" popover="manual" style={{ positionAnchor: ancre }}
          ref={(menu) => { if (menu && !menu.matches(':popover-open')) menu.showPopover(); }}>
          <div className="menu-liste">
            {liste.map((texte, i) => (
              <OptionMenu key={texte} id={`${id}-o${i}`} className={i === vise ? 'vise' : undefined} tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(texte)}>
                <span className="nom">{texte}</span>
              </OptionMenu>
            ))}
          </div>
        </Menu>,
        hote,
      )}
    </>
  );
}
