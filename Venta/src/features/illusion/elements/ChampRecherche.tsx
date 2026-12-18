'use client';

import { useId, useLayoutEffect, useRef, useState, type ComponentPropsWithRef } from 'react';
import { createPortal } from 'react-dom';
import { repris, useGarder } from '../stockage';
import { LIMITES } from './Champ';
import { ICONES } from './icones';
import { Menu, OptionMenu } from './Menu';

// Sans accents ni casse : « energie » trouve « Énergie »
const plat = (texte: string) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Recherches gardées par section, suggestions montrées et retirées gardées au plus
const RECENTES_MAX = 8;
const MONTREES_MAX = 5;
const RETIREES_MAX = 50;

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
  const cadre = useRef<HTMLSpanElement>(null);
  const fantome = useRef<HTMLSpanElement>(null);
  // La liste vit dans la racine de la page : ses styles la suivent
  const [hote, setHote] = useState<Element | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [vise, setVise] = useState(-1);
  // La fin proposée se tait après un effacement ou un curseur déplacé
  const [completer, setCompleter] = useState(true);
  const [recentes, setRecentes] = useState(() => repris<string[]>(`${section}:recentes`, []));
  // Retirées à la croix : elles ne reviennent plus, sauf recherchées de nouveau
  const [retirees, setRetirees] = useState(() => repris<string[]>(`${section}:retirees`, []));
  useGarder(section, { recentes, retirees });
  // Les valeurs lues s'ajoutent : un rechargement ne vide pas la liste
  const lues = useRef(new Set<string>());
  for (const s of suggestions) lues.current.add(s);

  // Vide : les récentes ; tapée : récentes puis valeurs qui la contiennent
  const q = plat(valeur.trim());
  const debut = plat(valeur);
  const liste: string[] = [];
  // La première qui commence par la saisie la prolonge, en gris après elle
  let complete = '';
  if (ouvert) {
    const vus = new Set(retirees.map(plat));
    for (const brut of q ? [...recentes, ...lues.current] : recentes) {
      const texte = brut.replace(/\s+/g, ' ').trim();
      const cle = plat(texte);
      if (!cle || vus.has(cle) || (q && (cle === q || !cle.includes(q)))) continue;
      vus.add(cle);
      if (liste.length < MONTREES_MAX) liste.push(texte);
      if (!complete && q && cle.startsWith(debut)) complete = texte;
      if (liste.length === MONTREES_MAX && (complete || !q)) break;
    }
  }
  const montre = ouvert && liste.length > 0;
  const juste = complete && plat(complete.slice(0, valeur.length)) === debut;
  const prolonge = completer && vise < 0 && juste ? complete.slice(valeur.length) : '';

  // La fin proposée prend la police du champ ; plus long que lui, elle se tait
  useLayoutEffect(() => {
    const el = moi.current, f = fantome.current;
    if (!el || !f) return;
    const s = getComputedStyle(el);
    Object.assign(f.style, {
      fontFamily: s.fontFamily, fontSize: s.fontSize, fontWeight: s.fontWeight,
      letterSpacing: s.letterSpacing,
      paddingLeft: `${parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth)}px`,
      visibility: el.scrollWidth > el.clientWidth ? 'hidden' : '',
    });
  }, [prolonge, valeur]);

  // La barre entière sert d'ancre : la liste prend sa largeur, juste dessous
  useLayoutEffect(() => {
    const barre = cadre.current?.parentElement;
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
    const ailleurs = (x: string) => plat(x) !== plat(t);
    setRetirees((r) => (r.every(ailleurs) ? r : r.filter(ailleurs)));
  };
  const retirer = (texte: string) => {
    const cle = plat(texte);
    setRecentes((r) => r.filter((x) => plat(x) !== cle));
    setRetirees((r) => [texte, ...r.filter((x) => plat(x) !== cle)].slice(0, RETIREES_MAX));
    setVise(-1);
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
    <span ref={cadre} className="cr">
      <input
        maxLength={LIMITES.ligne}
        {...champ}
        ref={(el) => {
          moi.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        type="search" role="combobox" autoComplete="off" value={valeur}
        aria-autocomplete="both" aria-expanded={montre} aria-controls={`${id}-liste`}
        aria-activedescendant={montre && vise >= 0 ? `${id}-o${vise}` : undefined}
        onChange={(e) => {
          changer(e.target.value);
          setVise(-1);
          setOuvert(true);
          // Une frappe en bout de champ propose une fin ; un effacement la tait
          const efface = (e.nativeEvent as InputEvent).inputType?.startsWith('delete');
          setCompleter(!efface && e.target.selectionStart === e.target.value.length);
        }}
        onSelect={(e) => {
          const { selectionStart: de, selectionEnd: a, value } = e.currentTarget;
          if (de !== value.length || a !== value.length) setCompleter(false);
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
          // Tab, ou → en bout de champ : la suggestion visée, sinon la fin proposée
          const { selectionStart: de, value } = e.currentTarget;
          const auBout = de === value.length && e.currentTarget.selectionEnd === value.length;
          const prise = (montre && liste[vise]) || (prolonge && complete);
          if (prise && ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'ArrowRight' && auBout))) {
            e.preventDefault();
            changer(prise);
            setVise(-1);
            setCompleter(true);
            return;
          }
          if (e.key === 'Delete' && e.shiftKey && montre && liste[vise]) {
            e.preventDefault();
            retirer(liste[vise]);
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
          } else if (e.key === 'Escape' && (montre || prolonge)) {
            // Échap ferme la liste et tait la fin, pas la fenêtre qui porte la barre
            e.preventDefault();
            e.stopPropagation();
            fermer();
            return;
          }
          onKeyDown?.(e);
        }}
      />
      {prolonge && (
        <span ref={fantome} className="cr-fantome" aria-hidden="true">
          <span>{valeur}</span>{prolonge}
        </span>
      )}
      {montre && hote && createPortal(
        // Au-dessus de la page : la fenêtre ne coupe pas la liste
        <Menu id={`${id}-liste`} role="listbox" aria-label="Suggestions de recherche" className="menu-choix" popover="manual" style={{ positionAnchor: ancre }}
          ref={(menu) => { if (menu && !menu.matches(':popover-open')) menu.showPopover(); }}>
          <div className="menu-liste">
            {liste.map((texte, i) => (
              <div key={texte} className="sugg" role="none">
                <OptionMenu id={`${id}-o${i}`} className={i === vise ? 'vise' : undefined}
                  tabIndex={-1} onMouseDown={(e) => e.preventDefault()}
                  onClick={() => prendre(texte)}>
                  <span className="nom">{texte}</span>
                </OptionMenu>
                <button type="button" className="sugg-x" tabIndex={-1} title="Retirer"
                  aria-label={`Retirer « ${texte} » des suggestions`}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => retirer(texte)}>
                  {ICONES.croix}
                </button>
              </div>
            ))}
          </div>
        </Menu>,
        hote,
      )}
    </span>
  );
}
