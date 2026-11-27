'use client';

import './pages-lourdes.css';
import { useState } from 'react';
import { appeler } from '../../api';
import { Fenetre } from '../../dock/Dock';
import type { ProprietesPage } from '../liste';
import { useLecture } from '../commun';
import { useSondage } from '../../activite/sondage';
import { Action } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { ChampSaisie } from '../../elements/Champ';
import { ICONES } from '../../elements/icones';
import { message } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

type Page = { cle: string; url: string; role: string; taille: number; seuil: number; moyenne: number; apercu: string;
  statut: 'en_attente' | 'validee' | 'refusee'; vues?: number };
type Role = { role: string; pages: number; moyenne: number; seuil: number };
type Reglage = { multiple: number; min: number; max: number; roles: Role[] };

const nombre = (n: number) => n.toLocaleString('fr-FR');
const DECISIONS = { validee: 'validée', refusee: 'refusée' } as const;

// Page d'administration : les pages tenues à l'écart de l'IA, validées ou refusées
export default function PagePagesLourdes(_: ProprietesPage) {
  return (
    <PageDock id="pages-lourdes" principal="lourdes" fenetres={{ lourdes: { mini: [560, 360] } }}>
      <Lourdes />
    </PageDock>
  );
}

function Lourdes() {
  const { dire, vue } = useAvis();
  const lecture = useLecture<{ pages: Page[]; reglage: Reglage }>('pages-lourdes', 'liste', '/pages-lourdes');
  useSondage(lecture.relire, 10000);
  const [ouverte, setOuverte] = useState('');
  const [multiple, setMultiple] = useState('');
  const pages = lecture.lu?.pages ?? [];
  const reglage = lecture.lu?.reglage;
  const attente = pages.filter((p) => p.statut === 'en_attente').length;
  const saisi = Number(multiple.replace(',', '.'));
  const valable = !!reglage && multiple.trim() !== '' && saisi >= reglage.min && saisi <= reglage.max && saisi !== reglage.multiple;

  const trancher = async (p: Page, geste: 'valider' | 'refuser') => {
    try {
      await appeler(`/pages-lourdes/${p.cle}/${geste}`, { methode: 'POST' });
      dire(geste === 'valider' ? "Page validée : l'IA la lira." : "Page refusée : l'IA ne la lira pas.");
    } catch (e) {
      dire(message(e), true);
    }
    lecture.relire();
  };
  const regler = async () => {
    try {
      await appeler('/pages-lourdes/reglage', { methode: 'PUT', corps: { multiple: saisi } });
      setMultiple('');
      dire('Seuil enregistré.');
    } catch (e) {
      dire(message(e), true);
    }
    lecture.relire();
  };

  return (
    <Fenetre id="lourdes" as="div" className="pages-lourdes" aria-label="Pages lourdes" titrePrise="Glisser pour détacher les pages lourdes"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).id === 'pl-multiple' && valable) void regler();
      }}>
      <div className="outils">
        <p className="resume"><b>Pages lourdes</b><span>{attente} en attente</span></p>
        <span className="espace" />
        <ChampSaisie id="pl-multiple" classeChamp="multiple" libelle="Multiple de la moyenne" inputMode="decimal" maxLength={5}
          placeholder={reglage ? String(reglage.multiple).replace('.', ',') : '3'} value={multiple} onChange={(e) => setMultiple(e.target.value)} />
        <Action plein className="enregistrer" disabled={!valable} onClick={() => void regler()}>Enregistrer</Action>
      </div>
      <ul className="roles-pl" aria-label="Seuils par rôle">
        {(reglage?.roles ?? []).map((r) => (
          <li key={r.role}><b>{r.role}</b><span>moyenne {nombre(r.moyenne)}</span><span>seuil {nombre(r.seuil)}</span><span>{nombre(r.pages)} pages</span></li>
        ))}
      </ul>
      <ul className="liste-pl" aria-label="Pages">
        {pages.map((p) => (
          <li key={p.cle} className={p.statut === 'en_attente' ? undefined : 'tranchee'}>
            <button type="button" className="adresse-pl" aria-expanded={ouverte === p.cle} title={p.url} onClick={() => setOuverte(ouverte === p.cle ? '' : p.cle)}>
              {p.url.replace(/^https?:\/\/(www\.)?/i, '') || p.cle}
            </button>
            <span>{p.role}</span>
            <span>{nombre(p.taille)} / {nombre(p.seuil)}</span>
            {p.statut === 'en_attente' ? (
              <span className="actions">
                <Action icone={ICONES.valider} onClick={() => trancher(p, 'valider')}>Valider</Action>
                <Action icone={ICONES.croix} onClick={() => trancher(p, 'refuser')}>Refuser</Action>
              </span>
            ) : <span>{DECISIONS[p.statut]}</span>}
            {ouverte === p.cle && <pre className="apercu-pl">{p.apercu}</pre>}
          </li>
        ))}
        {!pages.length && <li className="vide">{lecture.erreur || 'Aucune page lourde.'}</li>}
      </ul>
      {vue}
    </Fenetre>
  );
}
