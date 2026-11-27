'use client';

import './reglages.css';
import { Dock, Fenetre } from '../../dock/Dock';
import { RacineIllusion } from '../../ossature/RacineIllusion';
import { FENETRES_REGLAGES, useApparenceReglages } from './apparence';
import { useAvis } from '../../elements/Avis';
import { CadreReglages } from '../../elements/Groupes';

// Réglages d'un visiteur d'Ovrane : la même fenêtre, l'apparence seule
export default function ReglagesVisiteur() {
  return (
    <RacineIllusion page="reglages-visiteur">
      <Dock id="reglages-visiteur" principal="reglages" fenetres={FENETRES_REGLAGES}>
        <Contenu />
      </Dock>
    </RacineIllusion>
  );
}

function Contenu() {
  const { dire, vue } = useAvis('avis', true);
  const apparence = useApparenceReglages({ actif: true, dire });
  return (
    <Fenetre id="reglages" className="reglages-page" aria-label="Réglages" titrePrise="Glisser pour détacher les réglages">
      <CadreReglages parties={[['Ovrane', [{ cle: 'apparence', titre: 'Apparence' }]]]} groupe="apparence" choisir={() => {}}
        titre="Apparence" pied={<footer className="pied">{apparence.pied}</footer>}>
        {apparence.corps}
      </CadreReglages>
      {vue}
    </Fenetre>
  );
}
