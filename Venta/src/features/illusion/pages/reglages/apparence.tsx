'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useBackgroundStore, type Fond } from '@/features/fond/backgroundStore';
import { COLOR_PALETTES } from '@/features/fond/colorPalettes';
import { DEPART, useApparence } from '../../apparence';
import type { DefFenetre } from '../../dock/moteur';
import { Confirmer } from '../../dock/Panneau';
import { Action } from '../../elements/Action';
import type { Dire } from '../../elements/Avis';
import { Champ, Interrupteur, SectionFiche } from '../../elements/Champ';
import { message } from '../../elements/format';

// Les tailles de la fenêtre Réglages
export const FENETRES_REGLAGES: Record<string, DefFenetre> = { reglages: { mini: [540, 320], pref: [780, 420], flot: [900, 600] } };

const PALETTES = Object.values(COLOR_PALETTES);
// L'arc-en-ciel montre toutes ses couleurs, pas celles qu'il prête au verre
const ARC = 'linear-gradient(135deg,#ff4d4d,#ffb31a,#f5f53d,#3dff7a,#2ee6ff,#5c6bff,#c04dff)';
const nomFond = (f: Fond) => (f === 'organique' ? 'Organique' : f === 'bokeh' ? 'Bokeh' : 'Dégradé');

// Sans effet sur ce thème : grisé à sa place, inerte
function SelonTheme({ actif, children }: { actif: boolean; children: React.ReactNode }) {
  return (
    <div className={actif ? 'selon' : 'selon indispo'}>
      <div inert={!actif || undefined}>{children}</div>
    </div>
  );
}

// Une bascule à deux choix, à droite de sa ligne
function Bascule<T extends string>({ nom, libelle, choix, courant, choisir }: {
  nom: string; libelle: string; choix: [T, string][]; courant: T; choisir: (v: T) => void;
}) {
  return (
    <Champ groupe libelle={libelle}>
      <div className="bascule" role="radiogroup" aria-label={libelle}>
        {choix.map(([v, l]) => (
          <label key={v} className="choix">
            <input type="radio" name={nom} className="cache" checked={courant === v} onChange={() => choisir(v)} />
            {l}
          </label>
        ))}
      </div>
    </Champ>
  );
}

// Thème, fond et palette d'Ovrane, gardés avec le compte dès qu'ils changent
export function useApparenceReglages({ actif, dire }: { actif: boolean; dire: Dire }) {
  const palette = useBackgroundStore((s) => s.currentPalette);
  const fond = useBackgroundStore((s) => s.fond);
  const teinte = useApparence((s) => s.teinte);
  const matiere = useApparence((s) => s.matiere);
  const forme = useApparence((s) => s.forme);
  const fondSeul = useApparence((s) => s.fondSeul);
  const [confirmer, setConfirmer] = useState(false);
  // Palette et fond déjà gardés, pour n'envoyer que ce qui change
  const gardee = useRef<{ palette: string; fond: Fond } | null>(null);

  // Enregistre ce qui a changé depuis le dernier envoi, lu dans les magasins
  const garder = useCallback(async () => {
    const g = gardee.current, f = useBackgroundStore.getState(), a = useApparence.getState(), e = a.enregistre;
    if (!g) return;
    if (f.currentPalette.id !== g.palette) f.choisirFond(f.currentPalette.id);
    if (f.fond !== g.fond) f.garderFond(f.fond);
    gardee.current = { palette: f.currentPalette.id, fond: f.fond };
    if (a.teinte !== e.teinte || a.matiere !== e.matiere || a.forme !== e.forme || a.fondSeul !== e.fondSeul) {
      await a.enregistrer({ teinte: a.teinte, matiere: a.matiere, forme: a.forme, fondSeul: a.fondSeul });
    }
  }, []);

  useEffect(() => {
    if (!actif) return;
    const { currentPalette, fond: courant } = useBackgroundStore.getState();
    gardee.current = { palette: currentPalette.id, fond: courant };
    // En quittant, le dernier choix part aussi
    return () => {
      void garder().catch(() => undefined);
      gardee.current = null;
    };
  }, [actif, garder]);

  // Chaque choix s'enregistre seul, une fois posé
  useEffect(() => {
    if (!actif) return;
    const minuteur = window.setTimeout(() => {
      garder().catch((e) => dire(`Apparence non enregistrée : ${message(e)}`, true));
    }, 600);
    return () => window.clearTimeout(minuteur);
  }, [actif, garder, dire, palette.id, fond, teinte, matiere, forme, fondSeul]);

  const essayer = (f: Fond) => useBackgroundStore.getState().essayerFond(f);
  const { choisir } = useApparence.getState();

  return {
    corps: (
      <div className="apparence">
        <SectionFiche titre="Thème">
          <Bascule nom="teinte" libelle="Thème" choix={[['clair', 'Clair'], ['sombre', 'Sombre']]} courant={teinte} choisir={(v) => choisir({ teinte: v })} />
          <Bascule nom="matiere" libelle="Matière" choix={[['verre', 'Glassmorphisme'], ['mat', 'Mat']]} courant={matiere} choisir={(v) => choisir({ matiere: v })} />
          <Bascule nom="forme" libelle="Forme" choix={[['brut', 'Brut'], ['rond', 'Arrondis']]} courant={forme} choisir={(v) => choisir({ forme: v })} />
          <SelonTheme actif={teinte === 'sombre' && matiere === 'mat'}>
            <Interrupteur libelle="Colorer le fond uniquement" aide="Disponible uniquement en thème sombre, couleur Mat" checked={fondSeul}
              onChange={(e) => choisir({ fondSeul: e.target.checked })} />
          </SelonTheme>
        </SectionFiche>
        <SectionFiche titre={<>Fond<span className="val">{nomFond(fond)}</span></>}>
          <Interrupteur libelle="Bokeh animés" checked={fond === 'organique' || fond === 'bokeh'} onChange={(e) => essayer(e.target.checked ? 'organique' : 'degrade')} />
          <Interrupteur libelle="Fond organique" checked={fond === 'organique'} disabled={fond !== 'organique' && fond !== 'bokeh'}
            aide="Le fond organique dessine les coulisses d'Ovrane dans les bokeh. Sans bokeh, le dégradé de la palette."
            onChange={(e) => essayer(e.target.checked ? 'organique' : 'bokeh')} />
        </SectionFiche>
        <SectionFiche titre={<>Palette<span className="val">{palette.name}</span></>}>
          <div className="champ large">
            <div className="palettes" role="radiogroup" aria-label="Palettes">
              {PALETTES.map((p) => (
                <label key={p.id} className="choix palette" title={p.name}
                  style={{ background: p.arc ? ARC : `linear-gradient(135deg,${p.lumiere} 0 22%,${p.bottomColor} 22% 62%,${p.topColor} 62%)` }}>
                  <input type="radio" name="palette" className="cache" aria-label={p.name} checked={p.id === palette.id}
                    onChange={() => useBackgroundStore.getState().setBackground(p.id)} />
                </label>
              ))}
            </div>
          </div>
        </SectionFiche>
      </div>
    ),
    pied: (
      <>
        <Action className="gauche" onClick={() => setConfirmer(true)}>Par défaut</Action>
        {confirmer && (
          <Confirmer question="Revenir à l'apparence par défaut ?" detail="Thème sombre en glassmorphisme, angles droits, fond organique et palette Défaut."
            action="Revenir" onAnnuler={() => setConfirmer(false)} onConfirmer={() => {
              setConfirmer(false);
              useBackgroundStore.getState().setBackground('default');
              essayer('organique');
              choisir(DEPART);
            }} />
        )}
      </>
    ),
  };
}
