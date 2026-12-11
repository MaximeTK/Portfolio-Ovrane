'use client';

import { Fragment, type CSSProperties } from 'react';
import { create } from 'zustand';
import { ICONES } from '../../elements/icones';

export type Version = 'sd' | 'sdxl' | 'nai';
export const VERSIONS: { id: Version; nom: string }[] = [{ id: 'sd', nom: 'SD 1.5' }, { id: 'sdxl', nom: 'SDXL' }, { id: 'nai', nom: 'NovelAI' }];
export const nomVersion = (v: Version) => VERSIONS.find((x) => x.id === v)?.nom ?? '';
// La version d'à côté, en boucle : -1 la précédente, 1 la suivante
export const voisine = (v: Version, pas: number) => VERSIONS[(VERSIONS.findIndex((x) => x.id === v) + pas + VERSIONS.length) % VERSIONS.length].id;
export const FLECHE_G = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>;
export const FLECHE_D = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>;

// Le dossier d'une version sur ce PC : pas choisi, ou lu par le logiciel
export type Acces = 'aucun' | 'ok';
// Chaque version a deux dossiers : ses wildcards et leurs images
export type Sorte = 'wildcards' | 'images';
// Ce que la page Prompt partage avec la barre de sa section ; les fonctions viennent d'elle
type Section = {
  version: Version; dossiers: string[]; dossier: string; ouverts: string[]; source: string; images: string; occupe: boolean;
  changer: ((v: Version) => void) | null; choisirSource: ((s: Sorte) => void) | null;
};
export const useSection = create<Section>(() => ({
  version: 'sdxl', dossiers: [], dossier: '', ouverts: [], source: '', images: '', occupe: false, changer: null, choisirSource: null,
}));

const parent = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

// Dans la barre : la version des wildcards, puis l'arbre de ses dossiers
export function ArbrePrompt({ fermer }: { fermer: () => void }) {
  const version = useSection((s) => s.version);
  const dossiers = useSection((s) => s.dossiers);
  const dossier = useSection((s) => s.dossier);
  const ouverts = useSection((s) => s.ouverts);
  const source = useSection((s) => s.source);
  const images = useSection((s) => s.images);
  const bloque = useSection((s) => s.occupe || !s.choisirSource);
  const fils = new Map<string, string[]>();
  for (const d of dossiers) {
    const l = fils.get(parent(d));
    if (l) l.push(d);
    else fils.set(parent(d), [d]);
  }
  const changer = (pas: number) => useSection.getState().changer?.(voisine(version, pas));
  const plier = (p: string) => useSection.setState((s) => ({ ouverts: s.ouverts.includes(p) ? s.ouverts.filter((x) => x !== p) : [...s.ouverts, p] }));
  // Le dossier choisi reste visible : ses parents se déplient
  const choisir = (p: string) => {
    const lignee: string[] = [];
    for (let x = p; x; x = parent(x)) lignee.push(x);
    useSection.setState((s) => ({ dossier: p, ouverts: [...new Set([...s.ouverts, ...lignee])] }));
    fermer();
  };
  const ligne = (p: string, niveau: number): React.ReactNode => {
    const enfants = fils.get(p) ?? [], ouvert = !p || ouverts.includes(p), nom = p ? p.slice(p.lastIndexOf('/') + 1) : 'Wildcards';
    return (
      <Fragment key={p || '/'}>
        <div className={`bl-dossier${p === dossier ? ' actif' : ''}`} style={{ '--niveau': niveau } as CSSProperties}>
          <button type="button" className="bl-d-nom" title={p || 'Toutes les wildcards'} aria-current={p === dossier || undefined} onClick={() => choisir(p)}>
            <span className="bl-lib">{nom}</span>
          </button>
          {p && enfants.length > 0 && (
            <button type="button" className="bl-d-plier" title={ouvert ? 'Replier' : 'Déplier'} aria-label={`${ouvert ? 'Replier' : 'Déplier'} ${nom}`} aria-expanded={ouvert} onClick={() => plier(p)}>
              {ICONES.chevron}
            </button>
          )}
        </div>
        {ouvert && enfants.map((e) => ligne(e, niveau + 1))}
      </Fragment>
    );
  };
  return (
    <div className="bl-prompt">
      <div className="bl-versions" role="group" aria-label="Dossier de wildcards">
        <button type="button" title="Version précédente" aria-label="Version précédente" onClick={() => changer(-1)}>{FLECHE_G}</button>
        <span>{nomVersion(version)}</span>
        <button type="button" title="Version suivante" aria-label="Version suivante" onClick={() => changer(1)}>{FLECHE_D}</button>
      </div>
      <button type="button" className="bl-source" disabled={bloque} onClick={() => useSection.getState().choisirSource?.('wildcards')}
        title={`Choisir le dossier de wildcards de ${nomVersion(version)}`}>
        {ICONES.dossier}<span className="bl-lib">{source || 'Choisir le dossier'}</span>
      </button>
      <button type="button" className="bl-source" disabled={bloque} onClick={() => useSection.getState().choisirSource?.('images')}
        title={`Choisir le dossier d'images de ${nomVersion(version)}`}>
        {ICONES.image}<span className="bl-lib">{images || "Choisir le dossier d'images"}</span>
      </button>
      <div className="bl-arbre" role="group" aria-label={`Dossiers de wildcards ${nomVersion(version)}`}>{ligne('', 0)}</div>
    </div>
  );
}
