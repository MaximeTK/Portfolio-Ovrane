'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useUIStore } from '@/lib/uiStore';
import { lireApparence, nomTheme } from '@/features/illusion/apparence';
import { useBackgroundStore, urlPhoto } from './backgroundStore';
import { COLOR_PALETTES } from './colorPalettes';
import { baseDe, lancerFond } from './fondVivant';

const FONDU = '2500ms cubic-bezier(0.4, 0, 0.2, 1)';

export function Background({ children }: { children: React.ReactNode }) {
  const currentPalette = useBackgroundStore((state) => state.currentPalette);
  const fond = useBackgroundStore((state) => state.fond);
  const toileRef = useRef<HTMLCanvasElement>(null);
  const photo = fond.startsWith('photo:') ? fond.slice(6) : null;
  // Photos posées : la nouvelle se fond sur l'ancienne, retirée ensuite
  const [posees, setPosees] = useState<string[]>(photo ? [photo] : []);
  if (photo && posees.at(-1) !== photo) setPosees([...posees.filter((p) => p !== photo), photo]);

  const vivant = fond === 'organique' || fond === 'bokeh';
  // Fond vivant : suit la palette, dort ou ralentit, ses bokeh naissent au réveil
  useEffect(() => {
    const toile = toileRef.current;
    if (!toile) return;
    const lire = () => useBackgroundStore.getState().fond;
    return lancerFond(toile, () => useBackgroundStore.getState().currentPalette,
      // Sous le noir de Tron, il ne se dessine plus
      () => (lire() === 'organique' || lire() === 'bokeh') && document.documentElement.dataset.theme !== 'tron',
      () => useUIStore.getState().page !== null, () => useUIStore.getState().appState === 'awake', () => lire() === 'organique');
  }, []);

  // Apparence d'Ovrane posée sur la page entière : teinte, matière et forme
  const teinte = lireApparence((s) => s.teinte);
  const matiere = lireApparence((s) => s.matiere);
  const forme = lireApparence((s) => s.forme);
  // Sombre mat, « fond seul » : les fenêtres gardent le noir de la palette Défaut
  const fondSeul = lireApparence((s) => s.fondSeul) && teinte === 'sombre' && matiere === 'mat';
  const compte = useUIStore((s) => s.compteIllusion);
  const theme = nomTheme(teinte, matiere);
  useLayoutEffect(() => lireApparence.getState().relire(), []);
  useEffect(() => {
    if (compte) void lireApparence.getState().charger();
  }, [compte]);
  useLayoutEffect(() => {
    const d = document.documentElement.dataset;
    d.theme = theme;
    d.matiere = matiere;
    d.forme = forme;
    // Mates, les fenêtres sont pleines : le flou dessous ne se calcule plus
    document.documentElement.classList.toggle('verre-opaque', matiere === 'mat');
    // Les thèmes sombres ont des néons qui luisent ; les clairs, aucun
    if (teinte === 'sombre') d.lueur = '';
    else delete d.lueur;
  }, [theme, teinte, matiere, forme]);

  // Couleurs du fond pour le verre et le dégradé, au rythme du fondu
  const couleurs = {
    '--fond-haut': currentPalette.topColor,
    '--fond-bas': currentPalette.bottomColor,
    '--lumiere': currentPalette.lumiere,
    transition: `--fond-haut ${FONDU}, --fond-bas ${FONDU}, --lumiere ${FONDU}`,
  } as React.CSSProperties;
  const neutre = COLOR_PALETTES.default;
  const dessus = fondSeul ? { ...couleurs, '--fond-haut': neutre.topColor, '--fond-bas': neutre.bottomColor, '--lumiere': neutre.lumiere } as React.CSSProperties : couleurs;

  return (
    <>
      <div className="fixed inset-0 min-h-screen pointer-events-none z-0" style={{ background: baseDe(currentPalette), ...couleurs }}>
        {/* Dégradé d'avant la Bande 16, sous le fond vivant et les photos */}
        <div className={`fond-degrade${currentPalette.arc ? ' arc' : ''}`} />
        <canvas ref={toileRef} className="fond-vivant" data-eteint={!vivant || undefined} aria-hidden="true" />
        {posees.map((p) => (
          <Image key={p} src={urlPhoto(p)} alt="" fill sizes="100vw" className="fond-photo" data-eteint={!photo || undefined}
            onLoad={(e) => { e.currentTarget.dataset.charge = ''; }}
            onTransitionEnd={() => setPosees((l) => (photo === p ? [p] : photo ? l : []))} />
        ))}
        <div className="fond-voile" data-eteint={!photo || undefined} />
        <div className="fond-theme" data-photo={photo ? '' : undefined} />
      </div>

      {/* `data-arc` : en sombre mat, les fenêtres prennent l'arc-en-ciel */}
      <div className="relative z-10" style={dessus} data-arc={currentPalette.arc && !fondSeul ? '' : undefined}>
        {children}
      </div>
    </>
  );
}
