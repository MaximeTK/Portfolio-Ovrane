import { useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { avecAbsent, optionsModele } from './format';

// Un champ de formulaire : libellé, saisie, aide ; `groupe` s'il ne vise pas une seule saisie
export function Champ({ libelle, pour, titre, groupe, aide, className, children, ...div }: Omit<ComponentPropsWithoutRef<'div'>, 'title'> & {
  libelle: ReactNode; pour?: string; titre?: string; groupe?: boolean; aide?: ReactNode;
}) {
  return (
    <div className={`champ${className ? ` ${className}` : ''}`} {...div}>
      {groupe ? <span className="lib-champ" title={titre}>{libelle}</span> : <label htmlFor={pour} title={titre}>{libelle}</label>}
      {children}
      {aide && <p className="aide-champ">{aide}</p>}
    </div>
  );
}

type EnteteChamp = { libelle: ReactNode; titre?: string; aide?: ReactNode; classeChamp?: string };

// Bornes des saisies, les mêmes qu'au serveur : rien d'énorme ne part à l'IA
export const LIMITES = { mot: 100, ligne: 300, adresse: 2000, texte: 5000, note: 20000, consigne: 15000 } as const;

// Un champ et sa seule saisie : le libellé vise la saisie par son id
export function ChampSaisie({ id, libelle, titre, aide, classeChamp, ...input }: ComponentPropsWithoutRef<'input'> & EnteteChamp) {
  return (
    <Champ pour={id} libelle={libelle} titre={titre} aide={aide} className={classeChamp}>
      <input id={id} className="saisie" maxLength={input.type === 'url' ? LIMITES.adresse : LIMITES.ligne} {...input} />
    </Champ>
  );
}

export function ChampListe({ id, libelle, titre, aide, classeChamp, ...select }: ComponentPropsWithoutRef<'select'> & EnteteChamp) {
  return <Champ pour={id} libelle={libelle} titre={titre} aide={aide} className={classeChamp}><select id={id} className="saisie" {...select} /></Champ>;
}

export function ChampZone({ id, libelle, titre, aide, classeChamp, ...zone }: ComponentPropsWithoutRef<'textarea'> & EnteteChamp) {
  return <Champ pour={id} libelle={libelle} titre={titre} aide={aide} className={classeChamp}><textarea id={id} className="saisie" maxLength={LIMITES.texte} {...zone} /></Champ>;
}

// Saisies comptées : texte libre, ni recherche, ni mot de passe, ni nombre
const COMPTEE = /^(text|email|url|tel)$/;
const enFr = (n: number) => n.toLocaleString('fr-FR');

// Le compte d'une saisie bornée, sous son coin droit, tant qu'elle a le focus
export function CompteurSaisie() {
  const [vu, setVu] = useState<{ hote: Element; n: number; max: number; x: number; y: number; dans: boolean } | null>(null);
  useEffect(() => {
    let image = 0;
    // Suivi à chaque image : frappe, collage, défilement et mise en page compris
    const suivre = (champ: HTMLElement, max: number) => {
      const r = champ.getBoundingClientRect();
      const ligne = champ instanceof HTMLInputElement;
      const n = (ligne || champ instanceof HTMLTextAreaElement ? (champ as HTMLInputElement).value : champ.textContent ?? '').length;
      // Une ligne : au-dessus de son coin droit ; une zone : dans son coin bas
      const x = Math.round(ligne ? r.right : r.right - 18), y = Math.round(ligne ? r.top - 4 : r.bottom - 5);
      setVu((v) => (v && v.n === n && v.x === x && v.y === y ? v : { hote: champ.closest('.ov') ?? document.body, n, max, x, y, dans: !ligne }));
      image = requestAnimationFrame(() => suivre(champ, max));
    };
    const entrer = (e: FocusEvent) => {
      cancelAnimationFrame(image);
      const t = e.target as HTMLElement;
      const texte = t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && COMPTEE.test(t.type) && t.getAttribute('role') !== 'combobox');
      const max = texte ? (t as HTMLInputElement).maxLength : t.isContentEditable ? Number(t.dataset.max) : 0;
      if (max > 0) suivre(t, max);
      else setVu(null);
    };
    const sortir = () => {
      cancelAnimationFrame(image);
      setVu(null);
    };
    document.addEventListener('focusin', entrer);
    document.addEventListener('focusout', sortir);
    return () => {
      cancelAnimationFrame(image);
      document.removeEventListener('focusin', entrer);
      document.removeEventListener('focusout', sortir);
    };
  }, []);
  if (!vu) return null;
  const part = vu.n / vu.max;
  return createPortal(
    <span className={`compteur-saisie${vu.dans ? ' dans' : ''}${part >= 1 ? ' plein' : part >= 0.9 ? ' presque' : ''}`} style={{ left: vu.x, top: vu.y }} aria-hidden="true">
      {enFr(vu.n)} / {enFr(vu.max)}
    </span>,
    vu.hote,
  );
}

// Une liste en puces : Entrée ou virgule ajoute, × ou Retour arrière retire
export function Puces({ id, libelle, valeurs, changer, invite, classe, requis }: {
  id: string; libelle: string; valeurs: string[]; changer: (v: string[]) => void; invite: string; classe?: string; requis?: boolean;
}) {
  const [saisie, setSaisie] = useState('');
  const poser = () => {
    const neufs = saisie.split(',').map((s) => s.trim()).filter((s) => s && !valeurs.some((v) => v.toLowerCase() === s.toLowerCase()));
    if (neufs.length) changer([...valeurs, ...neufs]);
    setSaisie('');
  };
  return (
    <span className="saisie saisie-puces">
      {valeurs.map((v) => (
        <span key={v} className={`puce${classe ? ` ${classe}` : ''}`}>{v}<button type="button" aria-label={`Retirer ${v}`} onClick={() => changer(valeurs.filter((x) => x !== v))}>×</button></span>
      ))}
      <input id={id} className="ajout-puce" maxLength={LIMITES.ligne} aria-required={requis} value={saisie} placeholder={invite} title={`${libelle} : ${invite.toLowerCase()}`} onChange={(e) => setSaisie(e.target.value)} onBlur={poser}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            poser();
          } else if (e.key === 'Backspace' && !saisie && valeurs.length) changer(valeurs.slice(0, -1));
        }} />
    </span>
  );
}

// Une section de panneau : son titre, puis son contenu
export function SectionFiche({ titre, classeTitre, className, children, ...div }: Omit<ComponentPropsWithoutRef<'div'>, 'title'> & { titre: ReactNode; classeTitre?: string }) {
  return <div className={`section-f${className ? ` ${className}` : ''}`} {...div}><h3 className={classeTitre}>{titre}</h3>{children}</div>;
}

// Un interrupteur : libellé à gauche, case à droite ; `aide` l'explique dessous
export function Interrupteur({ libelle, aide, title, className, ...input }: ComponentPropsWithoutRef<'input'> & { libelle: ReactNode; aide?: ReactNode }) {
  return (
    <label className={`inter${className ? ` ${className}` : ''}`} title={title}>
      <span>{libelle}{aide && <small className="aide-inter">{aide}</small>}</span>
      <input type="checkbox" {...input} />
    </label>
  );
}

// Un libellé et sa valeur, en lecture seule
export function LibelleValeur({ libelle, as: Balise = 'div', d, children }: { libelle: ReactNode; as?: 'div' | 'li'; d?: boolean; children: ReactNode }) {
  return <Balise><span className="lib-champ">{libelle}</span>{d ? <span className="d">{children}</span> : children}</Balise>;
}

// Un secret jamais relu : `pose` s'il existe, `efface` s'il part à l'enregistrement
export function SaisieSecrete({ id, valeur, pose, efface, changer, effacer, titre }: {
  id: string; valeur: string; pose: boolean; efface: boolean; changer: (v: string) => void; effacer: () => void; titre: string;
}) {
  return (
    <span className="secret">
      <input id={id} className="saisie" type="password" autoComplete="new-password" value={valeur}
        placeholder={efface ? "effacée à l'enregistrement" : pose ? 'enregistrée' : 'non renseignée'} onChange={(e) => changer(e.target.value)} />
      {pose && !efface && !valeur && <button type="button" className="effacer" title={titre} onClick={effacer}>Effacer</button>}
    </span>
  );
}

// Les options d'un choix de modèle ; une valeur sortie du catalogue reste visible
export function OptionsModele({ modeles, vide, valeur, detail = true }: { modeles: { nom: string; modele?: string }[]; vide: string; valeur: string; detail?: boolean }) {
  return <>{avecAbsent(optionsModele(modeles, vide, detail), valeur).map(([o, l]) => <option key={o} value={o}>{l}</option>)}</>;
}
