'use client';

import { useState } from 'react';
import { deconnecterTout, pont, poser, useLogiciel, type EtatLogiciel, type Pont } from '@/features/logiciel/pont';
import { Action } from '../../elements/Action';
import type { Dire } from '../../elements/Avis';
import { Champ, Interrupteur, SectionFiche } from '../../elements/Champ';
import { message } from '../../elements/format';

// Ce que dit la version après « Chercher une mise à jour »
const RECHERCHE: Record<string, string> = {
  en_cours: 'recherche…',
  a_jour: 'à jour',
  erreur: 'recherche impossible, réessayez plus tard',
  indisponible: 'hors installation, rien à mettre à jour',
};

// Réglages du logiciel Ovrane, appliqués aussitôt, comme dans sa fenêtre
export function ReglagesLogiciel({ dire }: { dire: Dire }) {
  const vu = useLogiciel((s) => s.etat);
  const [details, setDetails] = useState(false);
  // Le profil choisi reste affiché le temps de l'alignement
  const [profilVoulu, setProfilVoulu] = useState<string | null>(null);
  if (!vu) return <p className="aide-groupe">Lecture du logiciel…</p>;
  const { reglages: r, profil: p } = vu;
  const occupe = vu.etat === 'marche' || vu.etat === 'attente';

  // Tout passe par le logiciel ; un refus se dit dans l'avis des réglages
  const agir = async (geste: (api: Pont) => Promise<unknown>) => {
    try {
      await geste(await pont());
    } catch (e) {
      dire(message(e), true);
    }
  };
  // Le réglage s'affiche aussitôt ; le logiciel le confirme au relevé suivant
  const regler = <C extends keyof EtatLogiciel['reglages']>(cle: C, valeur: EtatLogiciel['reglages'][C]) =>
    void agir((api) => poser((e) => ({ ...e, reglages: { ...e.reglages, [cle]: valeur } }), api.regler(cle, valeur)));
  const choisirProfil = (mode: string) => {
    setProfilVoulu(mode);
    void agir(async (api) => {
      const rendu = await api.choisir_profil(mode);
      if (rendu.ok) await poser((e) => ({ ...e, profil: { ...e.profil, mode } }));
      else dire(rendu.erreur || 'Profil inchangé', true);
    }).finally(() => setProfilVoulu(null));
  };

  // Identique, tous les cookies ; sécurisé, aucun ; et la date de l'alignement
  const de = p.repris ? `${/^[aeiouy]/i.test(p.repris) ? 'd’' : 'de '}${p.repris}` : '';
  const contenu = p.mode === 'identique' ? `Tous vos cookies et votre historique ${de}`.trim() : `Aucun de vos cookies${de ? `, votre historique ${de}` : ''}`;
  const trouvee = `${vu.suivante} trouvée, ${vu.etat === 'marche' ? 'installée à la fin des candidatures' : 'installation…'}`;
  const version = [vu.version || '—', vu.recherche === 'trouvee' ? trouvee : RECHERCHE[vu.recherche]].filter(Boolean).join(' · ');

  return (
    <div className="form-colonnes logiciel">
      <div className="colonne-f">
        <SectionFiche titre="Navigateur">
          <Champ pour="lg-navigateur" libelle="Navigateur">
            <select id="lg-navigateur" className="saisie" value={r.navigateur} onChange={(e) => regler('navigateur', e.target.value)}>
              {/* Un navigateur réglé mais absent du PC reste affiché, sans être choisi */}
              {!r.navigateurs.some(([valeur]) => valeur === r.navigateur) && <option value={r.navigateur} disabled>{p.navigateur}</option>}
              {r.navigateurs.map(([valeur, nom]) => (
                <option key={valeur} value={valeur}>{nom}</option>
              ))}
            </select>
          </Champ>
          <Champ pour="lg-profil" libelle="Profil du navigateur" titre={occupe ? "Arrêtez d'abord les candidatures" : contenu}>
            <select id="lg-profil" className="saisie" value={profilVoulu ?? (p.mode || 'securise')} disabled={occupe || profilVoulu !== null}
              onChange={(e) => choisirProfil(e.target.value)}>
              <option value="securise">Sécurisé</option>
              <option value="identique">Identique</option>
            </select>
          </Champ>
          <Champ groupe libelle="Mots de passe des sites" titre="Gardés sur ce PC, jamais envoyés">
            <Action onClick={() => void agir((api) => api.ouvrir_coffre())}>Gérer</Action>
          </Champ>
        </SectionFiche>
      </div>
      <div className="colonne-f">
        <SectionFiche titre="Ce PC">
          <Interrupteur libelle="Lancer avec Windows" checked={r.lancement} onChange={(e) => regler('lancement', e.target.checked)} />
          <Interrupteur libelle="Me prévenir à chaque envoi" checked={r.alertes} onChange={(e) => regler('alertes', e.target.checked)} />
        </SectionFiche>
      </div>
      <div className="colonne-f">
        <SectionFiche titre={<>Version<span className="val">{version}</span></>} classeTitre="h3-val">
          <Action disabled={vu.recherche === 'en_cours' || !!vu.maj}
            onClick={() => void agir(async (api) => {
              const vu = await api.chercher_mise_a_jour();
              await poser(() => vu);
            })}>
            Chercher une mise à jour
          </Action>
          <Interrupteur libelle="Détails techniques" checked={details} onChange={(e) => setDetails(e.target.checked)} />
          {details && <pre className="mono lg-details">{vu.lignes.join('\n')}</pre>}
        </SectionFiche>
      </div>
      <div className="colonne-f">
        <SectionFiche titre="Compte">
          <Action rouge onClick={() => void agir(() => deconnecterTout())}>Se déconnecter</Action>
        </SectionFiche>
      </div>
    </div>
  );
}
