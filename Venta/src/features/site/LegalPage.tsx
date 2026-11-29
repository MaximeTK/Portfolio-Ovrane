'use client';

import { ETIQUETTE, Info, PageSite, allerA } from './elements';
import { Verre } from '@/features/fenetres/Verre';

const CONTACT = 'maxime.thiong-kay@proton.me';
const MAJ = '22 novembre 2026';

const SECTIONS = [
  { id: 'mentions', titre: 'Mentions légales' },
  { id: 'donnees', titre: 'Données personnelles' },
  { id: 'traceurs', titre: 'Traceurs' },
  { id: 'ia', titre: 'Intelligence artificielle' },
  { id: 'propriete', titre: 'Propriété intellectuelle' },
];

const HEBERGEURS = [
  { role: 'Site', nom: 'Vercel Inc.', adresse: '440 N Barranca Ave #4133, Covina, CA 91723, États-Unis', contact: '+1 559-288-7060' },
  { role: 'Serveur', nom: 'Render Services, Inc.', adresse: '525 Brannan St, Suite 300, San Francisco, CA 94107, États-Unis', contact: '+1 415-319-8186' },
  { role: 'Base de données', nom: 'MongoDB, Inc. (MongoDB Atlas)', adresse: '1633 Broadway, 38th Floor, New York, NY 10019, États-Unis', contact: '+1 646-727-4092' },
];

const TRAITEMENTS = [
  {
    titre: 'Votre visite',
    donnees: "Un jeton de session aléatoire gardé dans un cookie de votre navigateur, la date et le nombre de vos visites, les pages ouvertes, le fond choisi, le nombre de messages. Votre adresse IP n'est pas enregistrée pour une simple visite : elle sert, en mémoire, à limiter les abus, sur 24 heures au plus.",
    pourquoi: 'Reprendre votre conversation et vos préférences quand vous revenez.',
    base: 'Intérêt légitime : faire fonctionner le service que vous utilisez.',
    duree: '90 jours après votre dernière visite, puis suppression automatique ; plus tôt sur simple demande.',
  },
  {
    titre: 'Vos conversations',
    donnees: "Vos messages et les réponses de l'IA.",
    pourquoi: "Vous répondre et garder l'historique de la messagerie.",
    base: 'Exécution du service que vous demandez.',
    duree: '90 jours après votre dernière visite, puis suppression automatique ; plus tôt sur simple demande.',
  },
  {
    titre: 'Votre compte (facultatif)',
    donnees: 'Pseudo, adresse e-mail, mot de passe conservé uniquement sous forme hachée, illisible même pour moi, et, si vous les activez, la double authentification (secret chiffré, codes de secours hachés) et vos comptes Google ou Microsoft rattachés. Les liens et codes envoyés par e-mail ne sont gardés que le temps de leur validité, hachés. Un journal de sécurité note les actions sensibles (connexion, changement d’adresse ou de mot de passe…) avec l’adresse IP et l’appareil.',
    pourquoi: 'Vous reconnecter, depuis n’importe quel appareil, protéger votre compte et vous envoyer les liens et codes que vous demandez.',
    base: 'Exécution du service que vous demandez ; intérêt légitime pour le journal de sécurité.',
    duree: 'Jusqu’à la suppression du compte ; après 90 jours sans visite, ses conversations et ses traces de connexion sont effacées. Un compte jamais vérifié est supprimé après 7 jours ; le journal de sécurité est gardé un an.',
  },
  {
    titre: 'Les liens de mes candidatures',
    donnees: "Quand vous ouvrez un lien envoyé avec une de mes candidatures (CV, lettre, LinkedIn, GitHub, portfolio) : le lien, sa destination, la date, la référence de la candidature, et si l'ouverture vient d'un robot (scanner de messagerie, aperçu de lien). Ni votre adresse IP ni votre navigateur ne sont gardés.",
    pourquoi: 'Savoir si ma candidature a été consultée.',
    base: "Intérêt légitime : suivre mes propres candidatures. Vous pouvez vous y opposer : les adresses affichées sur le CV et la lettre s'ouvrent aussi en les tapant, sans passer par ce site, et vos clics s'effacent sur simple demande à l'adresse de contact.",
    duree: "90 jours après la dernière activité liée à la candidature (visite, clic, réponse reçue), puis suppression automatique.",
  },
  {
    titre: 'Illusion',
    donnees: "Pour les comptes qui l'utilisent : le profil de candidature (identité, coordonnées, parcours, réponses types), les CV et lettres produits, les offres et entreprises suivies, les mails de candidature relevés et envoyés, les comptes créés pour vous sur les sites (adresse utilisée, jamais le mot de passe : les mots de passe restent chiffrés sur votre PC), et les transcriptions des appels, faites sur votre PC par le logiciel Ovrane une fois l'appel fini : le son ne quitte jamais votre PC, seul le texte va au serveur. Les questions sensibles (handicap, origine, casier judiciaire, statut d'ancien combattant) acceptent toujours « Je préfère ne pas répondre ».",
    pourquoi: "Automatiser votre recherche d'emploi : trouver des offres, préparer et envoyer vos candidatures, suivre les réponses.",
    base: "Exécution du service que vous demandez ; votre consentement explicite pour les réponses aux questions sensibles, que vous retirez en les effaçant.",
    duree: "Jusqu'à la suppression du compte ; un dossier de candidature sans activité depuis 90 jours est effacé automatiquement.",
  },
];

const DESTINATAIRES = [
  ['OpenAI', 'vos messages, pour générer les réponses, et la voix en dernier recours'],
  ['Cartesia', 'le texte des réponses, pour la voix'],
  ['ElevenLabs', 'le texte des réponses, quand cette voix prend le relais'],
  ["Fournisseurs de modèles d'IA d'Illusion (OpenAI, Anthropic, Google…)", "pour les comptes d'Illusion : les données du profil et de l'offre nécessaires à chaque candidature"],
  ['Brevo', 'votre adresse e-mail et votre pseudo, pour envoyer les e-mails du compte (vérification, mot de passe oublié, avis de sécurité)'],
  ['Google, Microsoft', 'si vous vous connectez avec eux : ils transmettent votre adresse e-mail et votre nom'],
  ['Vercel, Render, MongoDB', 'l’hébergement du site, du serveur et de la base'],
];

const LIEN = 'underline decoration-white/40 underline-offset-2 hover:decoration-white';
const TEXTE = 'max-w-[68ch] leading-relaxed text-white/80';
const MAIL = <a className={LIEN} href={`mailto:${CONTACT}`}>{CONTACT}</a>;

// Une rubrique de la page : son ancre, son titre, son contenu
function RubriqueLegale({ id, titre, children }: { id: string; titre: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-10 border-t border-white/10 py-10">
      <h2 className="text-2xl font-semibold tracking-tight">{titre}</h2>
      {children}
    </section>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-white/10 px-1 text-[0.9em]">{children}</code>;
}

export function LegalPage() {
  return (
      <PageSite id="legal-titre" etiquette={<>Annexe · mise à jour le {MAJ}</>} titre="Informations légales">
        <p className={`mt-4 ${TEXTE}`}>Qui édite ce site, ce qu&apos;il garde de votre visite, et comment le faire effacer.</p>

        <nav aria-label="Sommaire" className="mb-10 mt-8 flex flex-wrap gap-2">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" onClick={() => allerA(`legal-${s.id}`)} className="rounded-full border border-white/15 bg-black/30 px-3 py-1.5 text-xs text-white/75 transition hover:border-white/40 hover:text-white">{s.titre}</button>
          ))}
        </nav>

        <RubriqueLegale id="legal-mentions" titre="Mentions légales">
          <dl className="mt-6 grid gap-6 sm:grid-cols-2">
            <Info libelle="Éditeur" classeValeur="text-white/85">Maxime Thiong-kay, particulier. Site personnel édité à titre non professionnel.</Info>
            <Info libelle="Directeur de la publication" classeValeur="text-white/85">Maxime Thiong-kay</Info>
            <Info libelle="Contact" className="sm:col-span-2" classeValeur="text-white/85">{MAIL}</Info>
          </dl>
          <h3 className={`${ETIQUETTE} mt-8`}>Hébergement</h3>
          <ul className="mt-3 grid gap-3 md:grid-cols-3">
            {HEBERGEURS.map((h) => (
              <Verre as="li" key={h.nom} className="p-4 text-sm">
                <p className="text-white/60">{h.role}</p>
                <p className="mt-1 font-semibold text-white">{h.nom}</p>
                <p className="mt-1 leading-relaxed text-white/75">{h.adresse}</p>
                <p className="mt-1 text-white/75">{h.contact}</p>
              </Verre>
            ))}
          </ul>
        </RubriqueLegale>

        <RubriqueLegale id="legal-donnees" titre="Données personnelles">
          <p className={`mt-4 ${TEXTE}`}>
            Le responsable du traitement est Maxime Thiong-kay ({MAIL}).
            Aucune donnée n&apos;est vendue ni utilisée pour de la publicité.
          </p>
          <div className="mt-6 space-y-3">
            {TRAITEMENTS.map((t) => (
              <Verre as="article" key={t.titre} className="p-5">
                <h3 className="font-semibold text-white">{t.titre}</h3>
                <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm leading-relaxed sm:grid-cols-2">
                  <Info libelle="Données" className="sm:col-span-2" classeValeur="text-white/80">{t.donnees}</Info>
                  <Info libelle="Pourquoi" classeValeur="text-white/80">{t.pourquoi}</Info>
                  <Info libelle="Base légale" classeValeur="text-white/80">{t.base}</Info>
                  <Info libelle="Conservation" className="sm:col-span-2" classeValeur="text-white/80">{t.duree}</Info>
                </dl>
              </Verre>
            ))}
          </div>

          <h3 className={`${ETIQUETTE} mt-8`}>Qui y a accès</h3>
          <ul className="mt-3 space-y-2 text-white/80">
            {DESTINATAIRES.map(([qui, quoi]) => <li key={qui}><span className="font-semibold text-white">{qui}</span> : {quoi}.</li>)}
          </ul>
          <p className={`mt-4 ${TEXTE}`}>
            Ces prestataires traitent les données aux États-Unis. Les transferts reposent sur le cadre de protection des données UE–États-Unis
            (Data Privacy Framework) ou sur les clauses contractuelles types de la Commission européenne prévues dans leurs conditions.
            Le son des appels n&apos;en fait jamais partie : il ne quitte pas votre PC.
          </p>

          <h3 className={`${ETIQUETTE} mt-8`}>Vos droits</h3>
          <p className={`mt-3 ${TEXTE}`}>
            Vous pouvez accéder à vos données, les corriger, les faire effacer, en limiter l&apos;usage, vous y opposer ou les récupérer :
            écrivez à {MAIL}, réponse sous un mois. Si la réponse ne vous satisfait pas,
            vous pouvez saisir la <a className={LIEN} href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a>.
          </p>
        </RubriqueLegale>

        <RubriqueLegale id="legal-traceurs" titre="Traceurs">
          <ul className={`mt-4 list-disc space-y-2 pl-5 ${TEXTE}`}>
            <li>Un cookie de session, <Code>ovrane_session</Code>, illisible par les scripts de la page, garde votre visite : sans lui, la conversation ne peut pas reprendre.</li>
            <li>Un cookie de session, <Code>ovrane_jeton</Code>, n&apos;est posé que si vous arrivez par le lien d&apos;une de mes candidatures : il sert à vous accueillir en conséquence.</li>
            <li>Un cookie de sécurité, <Code>ovrane_appareil</Code>, illisible par les scripts de la page, n&apos;est posé qu&apos;après une connexion à un compte et dure un an : il signale un appareil déjà connu, pour que des essais de mot de passe faits ailleurs ne bloquent pas votre connexion ici. Il ne contient que l&apos;identifiant interne du compte, signé.</li>
            <li>Le stockage local de votre navigateur garde vos réglages d&apos;affichage (voix coupée ou non, teinte des boîtes) et, si vous utilisez Illusion, les brouillons de ses formulaires, rangés sous votre compte et effacés à la déconnexion.</li>
            <li>Aucun cookie publicitaire, aucune mesure d&apos;audience tierce (ni Google Analytics, ni équivalent).</li>
          </ul>
          <p className={`mt-4 ${TEXTE}`}>Pour tout effacer, supprimez les données de ce site dans les réglages de votre navigateur.</p>
        </RubriqueLegale>

        <RubriqueLegale id="legal-ia" titre="Intelligence artificielle">
          <ul className={`mt-4 list-disc space-y-2 pl-5 ${TEXTE}`}>
            <li>Sur l&apos;accueil, vous échangez avec une intelligence artificielle, pas avec moi.</li>
            <li>Ses réponses sont générées automatiquement par un modèle d&apos;OpenAI à partir de mes contenus. Elles peuvent contenir des erreurs : les pages projets et mon CV font foi.</li>
            <li>La voix est une voix de synthèse, générée par IA.</li>
            <li>Dans Illusion, l&apos;IA rédige les candidatures et remplit les formulaires à partir de votre profil. Une donnée absente du profil n&apos;est supposée que pour un champ obligatoire, et vous est signalée pour être complétée.</li>
            <li>Un appel n&apos;est transcrit qu&apos;après en avoir prévenu votre interlocuteur, par le logiciel Ovrane sur votre PC, une fois l&apos;appel fini ; seul le texte va au serveur, jamais le son.</li>
            <li>Ne partagez pas d&apos;informations sensibles dans la conversation.</li>
          </ul>
        </RubriqueLegale>

        <RubriqueLegale id="legal-propriete" titre="Propriété intellectuelle">
          <p className={`mt-4 ${TEXTE}`}>
            Les textes, maquettes, visuels et le code de ce site appartiennent à Maxime Thiong-kay, sauf mention contraire ; toute reproduction
            demande son accord. Hikup est un projet d&apos;équipe Epitech : ses visuels appartiennent à leurs auteurs. Les captures d&apos;applications
            tierces, comme Proloquo2Go, restent la propriété de leurs éditeurs et ne sont reproduites qu&apos;à des fins d&apos;analyse.
          </p>
        </RubriqueLegale>
      </PageSite>
  );
}

// Faits que le code ne donne pas, à remplir avant la mise en ligne
const EDITEUR = '[À compléter : nom ou dénomination de l’éditeur]';
const CONTACT_DOCUMENTS = '[À compléter : adresse e-mail de contact]';
const VIGUEUR = '[À compléter : date d’entrée en vigueur]';
const PARAGRAPHE = `mt-4 ${TEXTE}`;
const LISTE = `mt-4 list-disc space-y-2 pl-5 ${TEXTE}`;

function SommaireDocument({ prefixe, sections }: { prefixe: string; sections: { id: string; titre: string }[] }) {
  return (
    <nav aria-label="Sommaire" className="mb-10 mt-8 flex flex-wrap gap-2">
      {sections.map((s) => (
        <button key={s.id} type="button" onClick={() => allerA(`${prefixe}-${s.id}`)} className="rounded-full border border-white/15 bg-black/30 px-3 py-1.5 text-xs text-white/75 transition hover:border-white/40 hover:text-white">{s.titre}</button>
      ))}
    </nav>
  );
}

const SECTIONS_CGU = [
  { id: 'objet', titre: 'Objet et éditeur' },
  { id: 'compte', titre: 'Votre compte' },
  { id: 'securite', titre: 'Sécurité' },
  { id: 'mandat', titre: 'Candidatures en votre nom' },
  { id: 'ia', titre: 'Contenus produits par l’IA' },
  { id: 'adresses', titre: 'Adresses Ovrane' },
  { id: 'envoi', titre: 'Envoi depuis votre messagerie' },
  { id: 'appels', titre: 'Appels' },
  { id: 'logiciel', titre: 'Logiciel Ovrane' },
  { id: 'engagements', titre: 'Vos engagements' },
  { id: 'service', titre: 'Disponibilité et responsabilité' },
  { id: 'fin', titre: 'Suspension et suppression' },
  { id: 'contenus', titre: 'Vos contenus' },
  { id: 'modifications', titre: 'Modifications' },
  { id: 'droit', titre: 'Droit applicable et litiges' },
];

export function ConditionsPage() {
  return (
    <PageSite id="cgu-titre" etiquette={<>Annexe · en vigueur le {VIGUEUR}</>} titre="Conditions d’utilisation">
      <p className={PARAGRAPHE}>Les règles d’usage d’Ovrane, d’Illusion et du logiciel Ovrane, que vous acceptez en créant un compte.</p>
      <SommaireDocument prefixe="cgu" sections={SECTIONS_CGU} />

      <RubriqueLegale id="cgu-objet" titre="Objet et éditeur">
        <p className={PARAGRAPHE}>
          Ces conditions s’appliquent à tout usage d’Ovrane : le site www.ovrane.net, où une intelligence artificielle répond à vos messages ;
          Illusion, le service qui automatise votre recherche d’emploi, des offres au suivi des réponses ; le logiciel Ovrane pour Windows,
          qui exécute sur votre PC les gestes décidés par Illusion.
        </p>
        <dl className="mt-6 grid gap-6 sm:grid-cols-2">
          <Info libelle="Éditeur" classeValeur="text-white/85">{EDITEUR}</Info>
          <Info libelle="Forme juridique" classeValeur="text-white/85">[À compléter : forme juridique]</Info>
          <Info libelle="Adresse" classeValeur="text-white/85">[À compléter : adresse postale]</Info>
          <Info libelle="Immatriculation" classeValeur="text-white/85">[À compléter : SIRET ou RCS]</Info>
          <Info libelle="Directeur de la publication" classeValeur="text-white/85">[À compléter : nom]</Info>
          <Info libelle="Contact" classeValeur="text-white/85">{CONTACT_DOCUMENTS}</Info>
          <Info libelle="Prix" className="sm:col-span-2" classeValeur="text-white/85">[À compléter : gratuité, ou tarifs et conditions de paiement]</Info>
        </dl>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-compte" titre="Votre compte">
        <ul className={LISTE}>
          <li>La création d’un compte est ouverte à toute personne âgée d’au moins [À compléter : âge minimum] ans.</li>
          <li>Pour créer un compte, vous cochez la case qui accepte ces conditions et la politique de confidentialité ; sans elle, aucun compte n’est créé, par e-mail comme par Google ou Microsoft. La date de votre accord est enregistrée.</li>
          <li>Vous choisissez un pseudo et donnez une adresse e-mail qui est la vôtre ; les adresses jetables sont refusées. Confirmez-la avec le code reçu, valable 30 minutes, ou le lien du même e-mail, valable 24 heures : Illusion ne s’ouvre qu’une fois l’adresse confirmée, et un compte qui ne l’est pas dans les 7 jours est supprimé. Une adresse garantie par Google ou Microsoft est confirmée d’office.</li>
          <li>Votre compte est personnel. Ce que vous indiquez, dans le compte comme dans votre profil de candidature, doit être exact et à jour : Illusion le transmet tel quel aux recruteurs.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-securite" titre="Sécurité">
        <ul className={LISTE}>
          <li>Votre mot de passe compte au moins 12 caractères, dont 5 différents. Réservez-le à Ovrane et ne le confiez à personne : vous répondez de l’usage de votre compte.</li>
          <li>Activez la double authentification dans Illusion › Compte : un code de votre application d’authentification est alors demandé à chaque connexion, et dix codes de secours, à garder hors de l’ordinateur, vous dépannent. Elle est obligatoire pour les administrateurs, et Ovrane peut l’exiger pour accéder à Illusion.</li>
          <li>Ovrane vous écrit à chaque changement sensible : mot de passe, adresse e-mail, double authentification, codes de secours, connexion Google ou Microsoft rattachée ou retirée. Si vous n’y êtes pour rien, le lien de cet e-mail, valable 7 jours, ferme toutes vos sessions et vous permet de reprendre la main.</li>
          <li>Illusion › Compte › Appareils montre où votre compte est connecté : vous y fermez une session, ou toutes les autres. Si vous pensez votre compte compromis, changez votre mot de passe et écrivez à {CONTACT_DOCUMENTS}.</li>
          <li>Le logiciel Ovrane chiffre ce qu’il garde sur votre PC pour votre session Windows : quiconque ouvre cette session, ou un programme qui y tourne, peut y accéder. Protégez l’accès à votre PC.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-mandat" titre="Candidatures en votre nom">
        <p className={PARAGRAPHE}>
          En lançant des candidatures, ou en mettant l’écoute en marche pour qu’Illusion candidate aussitôt à chaque offre qui entre dans sa file,
          vous chargez l’éditeur d’agir en votre nom sur les sites des recruteurs et des plateformes d’emploi. Par le logiciel Ovrane, Illusion peut alors :
        </p>
        <ul className={LISTE}>
          <li>ouvrir l’offre, remplir le formulaire avec les données de votre profil et y joindre votre CV et votre lettre ;</li>
          <li>créer un compte à votre nom quand le site l’exige, sauf si vous coupez « Créer un compte si l’ATS l’exige » dans Illusion › Réglages ; ces comptes sont listés dans Illusion › Jobboards ;</li>
          <li>accepter en entier les bandeaux de cookies de ces sites, et cocher les acceptations qu’ils exigent pour candidater, comme leurs conditions ou leur déclaration de confidentialité ; les cases facultatives, lettres d’information ou alertes, restent décochées ;</li>
          <li>passer par « Postuler avec LinkedIn » ou un service équivalent quand vous y avez un compte ;</li>
          <li>envoyer la candidature une fois le formulaire rempli, sans relecture de votre part.</li>
        </ul>
        <p className={PARAGRAPHE}>
          Vous restez responsable de chaque candidature envoyée en votre nom : exactitude des informations et des documents, réponses aux questions
          des formulaires, choix des offres et des recherches qui alimentent la file.
        </p>
        <p className={PARAGRAPHE}>
          Les sites tiers ont leurs propres conditions, que vous acceptez en y candidatant ou en y ouvrant un compte, et certains interdisent les outils
          automatisés. Il vous revient de les respecter ; l’éditeur ne répond pas des mesures qu’un site prendrait contre vous ou contre un compte ouvert
          en votre nom. Ovrane ne ferme pas ces comptes : retirer l’un d’eux de la liste d’Illusion le laisse ouvert sur le site, à qui sa fermeture se demande.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-ia" titre="Contenus produits par l’IA">
        <p className={PARAGRAPHE}>
          Illusion s’appuie sur des modèles d’intelligence artificielle pour juger les offres, analyser les entreprises, rédiger vos CV et lettres,
          répondre aux formulaires, préparer des brouillons de réponse et de relance, préparer vos entretiens et résumer vos appels.
        </p>
        <ul className={LISTE}>
          <li>Ces contenus peuvent être inexacts, incomplets ou mal venus : relisez-les. Une candidature part sans relecture, et ce qu’elle contient vous engage.</li>
          <li>Quand un formulaire exige une donnée absente de votre profil, l’IA peut la déduire de ce que vous y avez mis : un profil complet limite ces déductions.</li>
          <li>Les brouillons de réponse et de relance ne partent jamais seuls : c’est vous qui les envoyez, depuis Illusion › Mails ou depuis votre messagerie.</li>
          <li>Sur le site, la messagerie de l’accueil est une IA : ses réponses, générées automatiquement, peuvent se tromper.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-adresses" titre="Adresses Ovrane">
        <ul className={LISTE}>
          <li>Illusion peut vous attribuer des adresses en @ovrane.net : une adresse principale, vers laquelle vous pouvez faire suivre votre boîte, et une adresse par site pour les comptes ouverts en votre nom.</li>
          <li>Ces adresses ne font que recevoir : aucun message ne part d’ovrane.net. Ce que vous envoyez depuis Illusion part de votre propre messagerie.</li>
          <li>Les messages reçus sont rangés dans Illusion › Mails. N’y arrive que ce que vous faites suivre vers votre adresse principale, ou ce qu’on écrit à vos adresses Ovrane : Illusion ne relève pas votre boîte personnelle.</li>
          <li>Dans Illusion › Adresses, vous coupez ou réactivez une adresse ; un message envoyé à une adresse coupée est refusé.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-envoi" titre="Envoi depuis votre messagerie">
        <ul className={LISTE}>
          <li>Si vous réglez une boîte d’envoi (Illusion › Réglages), « Envoyer » dans Illusion › Mails fait écrire le message dans votre messagerie web par le logiciel Ovrane, dans le navigateur qu’il pilote sur votre PC, qui l’envoie de votre adresse.</li>
          <li>Rien ne part sans votre clic. Pour répondre, Ovrane cherche le fil dans votre boîte ; faute de le trouver, il écrit un nouveau message dont l’objet commence par « Re: ».</li>
          <li>Une copie cachée part vers votre adresse principale Ovrane, sauf si vous la coupez. Le nombre d’envois est limité par heure et par jour.</li>
          <li>Ovrane tape le mot de passe de votre boîte s’il est dans le coffre de votre PC, et ne le retente jamais après un refus ; sinon, vous vous connectez vous-même dans sa fenêtre.</li>
          <li>Un envoi qui échoue laisse son brouillon dans votre boîte. Vous restez responsable des messages envoyés en votre nom et du respect des conditions de votre fournisseur de messagerie.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-appels" titre="Appels">
        <p className={PARAGRAPHE}>
          Dans Illusion › Appels, le logiciel Ovrane enregistre l’appel que vous lancez pour en tirer des notes : le micro de votre PC et, pour un appel
          passé depuis le PC, le son qu’il diffuse. Le son est transcrit sur votre PC, puis effacé une fois le texte transmis à Illusion.
        </p>
        <p className={PARAGRAPHE}>
          Avant d’enregistrer, prévenez votre interlocuteur et demandez son accord : Ovrane vous montre la phrase « Je prends des notes avec un outil de
          transcription, cela vous convient ? » et n’ouvre le micro qu’une fois son accord confirmé. S’il refuse, rien n’est enregistré ; s’il change
          d’avis pendant l’appel, « Abandonner » efface l’enregistrement sans le transcrire. Enregistrer sans son accord des paroles prononcées à titre
          privé est puni par l’article 226-1 du Code pénal.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-logiciel" titre="Logiciel Ovrane">
        <ul className={LISTE}>
          <li>Le logiciel Ovrane pilote, dans une fenêtre visible, un navigateur installé sur votre PC (Opera GX, Brave, Chrome ou Edge) avec un profil réservé à Ovrane. Si vous le demandez, ce profil reprend l’historique de votre navigateur habituel, ou son historique et tous ses cookies pour retrouver vos sessions ouvertes ; jamais vos mots de passe enregistrés ni vos cartes.</li>
          <li>Il se met à jour de lui-même, sans interrompre une candidature ou un appel en cours. Fermer sa fenêtre le laisse tourner dans la zone de notification ; « Quitter » l’arrête.</li>
          <li>L’éditeur vous accorde un droit personnel et non exclusif d’utiliser le logiciel pour le service, le temps de votre compte. Vous ne pouvez ni le modifier, ni le décompiler, ni le redistribuer, hors des cas que la loi autorise.</li>
          <li>Supprimer votre compte n’efface pas ce que le logiciel garde sur votre PC : désinstallez-le en acceptant d’effacer ses données.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-engagements" titre="Vos engagements">
        <p className={PARAGRAPHE}>Vous vous engagez à :</p>
        <ul className={LISTE}>
          <li>n’utiliser Ovrane que pour votre propre recherche d’emploi, avec vos propres informations ;</li>
          <li>ne jamais candidater ni ouvrir de compte au nom d’une autre personne ;</li>
          <li>respecter les personnes dont Illusion garde des informations pour vous (recruteurs, contacts, interlocuteurs d’un appel, personnes repérées sur LinkedIn), et n’en faire usage que pour votre recherche d’emploi ;</li>
          <li>respecter les conditions des sites sur lesquels Ovrane agit pour vous ;</li>
          <li>ne pas chercher à accéder aux données d’autres comptes, à contourner les limites du service ni à en gêner le fonctionnement.</li>
        </ul>
        <p className={PARAGRAPHE}>Ovrane fixe des limites d’usage, comme une dépense quotidienne en modèles d’IA par compte.</p>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-service" titre="Disponibilité et responsabilité">
        <p className={PARAGRAPHE}>
          Ovrane est fourni en l’état, sans garantie de disponibilité ni de résultat : rien ne garantit qu’une candidature parte ou aboutisse, les sites
          tiers changeant sans prévenir. Le service peut être interrompu pour maintenance, mise à jour ou panne.
        </p>
        <p className={PARAGRAPHE}>Dans les limites permises par la loi, l’éditeur ne répond pas :</p>
        <ul className={LISTE}>
          <li>du contenu des candidatures envoyées en votre nom ;</li>
          <li>des décisions des recruteurs et des sites tiers ;</li>
          <li>des suites d’un manquement aux règles de ces sites ;</li>
          <li>des dommages indirects, comme une occasion manquée ;</li>
          <li>d’une perte de données due à votre PC ou à votre navigateur.</li>
        </ul>
        <p className={PARAGRAPHE}>
          Ces limites ne valent ni en cas de faute lourde ou intentionnelle de l’éditeur, ni contre les droits que la loi vous garantit sans dérogation possible.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-fin" titre="Suspension et suppression">
        <ul className={LISTE}>
          <li>Vous pouvez supprimer votre compte à tout moment dans Illusion › Compte › Suppression, après avoir confirmé votre mot de passe, sauf dans les 10 minutes qui suivent une connexion. Le compte, ses sessions et toutes ses données d’Illusion sont effacés aussitôt, et un e-mail vous le confirme ; ce qui subsiste ensuite est décrit dans la politique de confidentialité.</li>
          <li>L’éditeur peut suspendre un compte qui enfreint ces conditions ou met en danger le service, ses utilisateurs ou des tiers : la connexion est refusée et les sessions fermées, les données sont gardées, et vous en êtes prévenu par e-mail.</li>
          <li>L’éditeur peut aussi mettre fin à votre compte ou au service, en vous prévenant [À compléter : délai et moyen de prévenance].</li>
          <li>Un compte dont l’adresse n’est pas confirmée dans les 7 jours suivant l’inscription est supprimé automatiquement.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-contenus" titre="Vos contenus">
        <p className={PARAGRAPHE}>
          Vous gardez vos droits sur ce que vous apportez : profil, CV, documents, notes. Vous autorisez l’éditeur à les conserver, à les traiter et à les
          transmettre aux recruteurs et aux prestataires du service, dans la seule mesure où le service l’exige. Les CV, lettres et autres contenus
          produits pour vous sont à votre disposition pour votre recherche d’emploi. Les textes, le code et les visuels du site appartiennent à l’éditeur,
          sauf mention contraire.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-modifications" titre="Modifications">
        <p className={PARAGRAPHE}>
          L’éditeur peut faire évoluer ces conditions, en particulier quand le service change ; la version en vigueur est celle de cette page, datée en tête.
          Avant qu’un changement important ne s’applique, vous en êtes informé [À compléter : moyen et délai d’information]. Si vous le refusez, vous pouvez
          supprimer votre compte.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="cgu-droit" titre="Droit applicable et litiges">
        <p className={PARAGRAPHE}>
          Ces conditions sont soumises au droit français. En cas de différend, écrivez d’abord à {CONTACT_DOCUMENTS} pour chercher une solution amiable.
          [À compléter : médiateur de la consommation et ses coordonnées, si le service est fourni par un professionnel à des consommateurs.] À défaut
          d’accord, le litige relève des tribunaux français compétents, sous réserve des règles qui vous protègent comme consommateur.
        </p>
      </RubriqueLegale>
    </PageSite>
  );
}

const SECTIONS_CONFIDENTIALITE = [
  { id: 'responsable', titre: 'Responsable du traitement' },
  { id: 'donnees', titre: 'Données traitées' },
  { id: 'pc', titre: 'Sur votre PC' },
  { id: 'destinataires', titre: 'Destinataires' },
  { id: 'transferts', titre: 'Transferts hors de l’Union européenne' },
  { id: 'traceurs', titre: 'Cookies et stockage' },
  { id: 'tiers', titre: 'Recruteurs et contacts' },
  { id: 'apres', titre: 'Après la suppression du compte' },
  { id: 'securite', titre: 'Sécurité' },
  { id: 'droits', titre: 'Vos droits' },
  { id: 'modifications', titre: 'Modifications' },
];

const FICHES = [
  {
    titre: 'Votre visite',
    donnees: 'Un identifiant de visiteur aléatoire et le jeton de session gardé dans un cookie, la date et le nombre de vos visites, leurs adresses d’arrivée (100 au plus), le fond choisi, le nombre de messages envoyés. Votre adresse IP n’est pas enregistrée pour une simple visite : elle sert, en mémoire, à limiter les abus, sur 24 heures au plus.',
    pourquoi: 'Reprendre votre conversation et vos préférences quand vous revenez ; protéger le service des robots et des abus.',
    base: 'Intérêt légitime : faire fonctionner et protéger le service que vous utilisez.',
    duree: '90 jours après votre dernière visite, puis suppression automatique.',
  },
  {
    titre: 'La messagerie',
    donnees: 'Vos messages et les réponses de l’IA, 50 messages au plus. Chaque message part chez OpenAI avec vos huit derniers échanges, votre pseudo et votre nombre de visites.',
    pourquoi: 'Vous répondre et garder l’historique de la conversation.',
    base: 'Exécution du service que vous demandez.',
    duree: '90 jours après votre dernière visite, puis suppression automatique, avec ou sans compte.',
  },
  {
    titre: 'Votre compte',
    donnees: 'Pseudo, adresse e-mail, mot de passe gardé seulement haché, illisible même pour l’éditeur, photo si vous en ajoutez une, dates de création, d’acceptation des conditions et de confirmation de l’adresse, changement d’adresse en attente, rôle et état du compte. Pour la double authentification : le secret de l’application, chiffré, et les codes de secours, hachés. Pour une connexion par Google ou Microsoft : l’identifiant que le fournisseur vous attribue et l’adresse qu’il transmet.',
    pourquoi: 'Vous connecter depuis n’importe quel appareil, vous ouvrir Illusion, vous écrire au sujet de votre compte.',
    base: 'Exécution du contrat : les conditions d’utilisation.',
    duree: 'Jusqu’à la suppression du compte. Sans adresse confirmée, le compte est supprimé 7 jours après l’inscription.',
  },
  {
    titre: 'Sessions et sécurité',
    donnees: 'Pour chaque session : une empreinte du jeton, jamais le jeton lui-même, le type d’appareil (« Chrome · Windows », sans version), les dates d’ouverture et de dernière utilisation. Les liens et codes à usage unique ne sont gardés qu’en empreinte, jusqu’à leur échéance, d’une minute à 7 jours. Le journal de sécurité note chaque geste sensible sur le compte (mot de passe, double authentification, adresse, sessions fermées, connexions rattachées, autorisation du logiciel, suppression, décision d’un administrateur) avec son auteur, l’adresse IP, le type d’appareil et la date.',
    pourquoi: 'Garder votre connexion, vous montrer vos appareils, repérer et bloquer les accès frauduleux.',
    base: 'Intérêt légitime : la sécurité des comptes.',
    duree: 'Une session prend fin après 30 jours sans usage, et au plus tard 180 jours après son ouverture. Le journal de sécurité est gardé un an, même après la suppression du compte.',
  },
  {
    titre: 'Aide et commentaires',
    donnees: 'Ce que vous envoyez par « Obtenir de l’aide » ou « Envoyer un commentaire » : le texte, la page d’Illusion ouverte, la date et l’adresse e-mail du compte. Les administrateurs le reçoivent aussi par e-mail, avec votre pseudo.',
    pourquoi: 'Vous répondre et améliorer Ovrane.',
    base: 'Intérêt légitime : l’aide aux utilisateurs et l’amélioration du service.',
    duree: 'Un an, ou jusqu’à la suppression du compte.',
  },
  {
    titre: 'Liens suivis des candidatures',
    donnees: 'Quand un recruteur ouvre un lien suivi d’un CV ou d’une lettre : le lien, sa destination, la date, la référence de la candidature, et si l’ouverture vient d’un robot (scanner de messagerie, aperçu de lien) ; ni son adresse IP ni son navigateur. Pour une candidature d’Illusion dont les liens sont suivis, l’offre, l’entreprise, le texte et le PDF du CV et de la lettre sont rangés pour accueillir le recruteur ; la messagerie du site s’en sert, par OpenAI, pour lui répondre.',
    pourquoi: 'Savoir si une candidature a été consultée ; présenter le site au recruteur selon la candidature reçue.',
    base: 'Intérêt légitime du candidat à suivre ses candidatures. Dans Illusion, ce suivi est coupé par défaut (« Suivre les liens des CV », dans Réglages).',
    duree: 'Tant que la candidature reste active ; 90 jours après sa dernière activité (envoi, visite, réponse reçue), ses clics et ses pièces rangées sont effacés.',
  },
  {
    titre: 'Illusion : profil et candidatures',
    donnees: 'Votre profil de candidature (identité, coordonnées, situation, disponibilité, autorisation de travail, permis, mobilité, parcours, compétences, langues, liens, prétentions salariales, motivations, réponses types), vos CV, lettres et notes, vos critères de recherche, l’identifiant de connexion de chaque site, les offres et entreprises suivies avec vos notes, et pour chaque candidature les réponses données au formulaire et son déroulé complet : échanges avec l’IA, texte des pages, étapes. Une page trop longue pour l’IA attend l’accord d’un administrateur, qui en voit l’adresse et le début du texte. S’y ajoutent la liste des comptes ouverts pour vous sur des sites tiers (site, adresse utilisée, date, jamais le mot de passe), vos réglages et votre consommation de modèles d’IA.',
    pourquoi: 'Automatiser votre recherche d’emploi : trouver des offres, préparer et envoyer vos candidatures, suivre les réponses.',
    base: 'Exécution du contrat.',
    duree: 'Le profil, les réglages, les entreprises suivies et la liste des comptes ouverts restent jusqu’à ce que vous les supprimiez, ou votre compte. Un dossier de candidature sans activité depuis 90 jours est effacé (offre, candidature, CV et lettre, réponses, déroulé, mails et appels liés) ; il en reste un bilan sans texte (intitulé, statut, dates, compétences) qui, comme votre consommation, part avec le compte. Les analyses d’offres faites par l’IA sont gardées 180 jours après la première lecture de l’offre. Une page trop longue pour l’IA garde son adresse et le début de son texte au plus 90 jours après son dernier blocage ; il ne reste ensuite que le verdict de l’administrateur.',
  },
  {
    titre: 'Illusion : réponses sensibles',
    donnees: 'Les formulaires posent parfois des questions sur un handicap (RQTH), l’origine, le casier judiciaire ou le statut d’ancien combattant ; votre profil y répond, et « Je préfère ne pas répondre » est toujours possible. Ces réponses font partie du profil transmis à l’IA qui remplit les formulaires, et aux recruteurs qui posent la question.',
    pourquoi: 'Répondre aux formulaires qui posent ces questions.',
    base: 'Votre consentement explicite, que vous retirez en choisissant « Je préfère ne pas répondre ».',
    duree: 'Comme le profil.',
  },
  {
    titre: 'Illusion : mails',
    donnees: 'Les messages reçus sur vos adresses Ovrane (expéditeur, destinataires, objet, corps, pièces jointes, message d’origine), leur classement, les brouillons de réponse ou de relance préparés pour vous, et les messages que vous envoyez par votre boîte (destinataire, objet, corps, pièces jointes, état et preuve de l’envoi, journal). De votre boîte, Illusion ne garde que le domaine de sa page de connexion et la date de la dernière session vue.',
    pourquoi: 'Suivre les réponses des recruteurs, vous aider à y répondre et envoyer de votre messagerie ce que vous demandez.',
    base: 'Exécution du contrat.',
    duree: 'Avec leur dossier de candidature, sinon 90 jours après le dernier message du fil. Supprimer un mail de la liste efface aussitôt son message d’origine et ses pièces jointes. Un envoi s’efface 30 jours après sa fin, ou après 90 jours sans activité ; ses pièces jointes partent dès l’envoi ou son annulation. L’empreinte illisible de chacune de vos adresses Ovrane reste après la suppression du compte : une adresse n’est jamais redonnée à quelqu’un d’autre.',
  },
  {
    titre: 'Illusion : appels',
    donnees: 'Le texte de vos appels, découpé par interlocuteur et horodaté, le nom des interlocuteurs, la durée et l’analyse faite par l’IA. Le son n’atteint jamais le serveur : il est transcrit sur votre PC.',
    pourquoi: 'Garder les notes de vos échanges et en tirer l’essentiel.',
    base: 'Exécution du contrat ; l’accord de votre interlocuteur, que vous recueillez.',
    duree: 'Avec leur dossier de candidature, sinon 90 jours après l’appel.',
  },
  {
    titre: 'Illusion : Radar (LinkedIn)',
    donnees: 'Ce que Radar relève sur LinkedIn, dans votre navigateur et avec votre session, en simple lecture : des publications (auteur, titre, lien du profil, photo, texte) et les personnes trouvées par vos recherches (nom, titre, photo, entreprise, degré de relation).',
    pourquoi: 'Repérer des offres publiées dans des posts et des personnes utiles à votre recherche.',
    base: 'Exécution du contrat.',
    duree: '90 jours après leur relevé.',
  },
  {
    titre: 'Illusion : relations',
    donnees: 'Si vous tenez une base de relations : la fiche de chaque personne (nom, entreprise, poste, lien LinkedIn, e-mails, téléphones, notes, résumé par l’IA) et vos échanges avec elle. Elle se remplit à la main, par l’import de vos relations LinkedIn, ou, si vous l’activez, à partir de vos mails et appels.',
    pourquoi: 'Suivre vos contacts professionnels.',
    base: 'Exécution du contrat.',
    duree: 'Sans limite de durée : jusqu’à ce que vous les supprimiez, ou votre compte.',
  },
];

const DESTINATAIRES_POLITIQUE = [
  ['[À compléter : hébergeurs du site, du serveur et d’Illusion]', 'l’hébergement et le fonctionnement du service'],
  ['MongoDB Atlas [À compléter : société et région d’hébergement]', 'la base de données : comptes, conversations, données d’Illusion'],
  ['Brevo', 'votre adresse e-mail, votre pseudo et le contenu des e-mails du compte (codes, liens, avis de sécurité), et vos messages d’aide ou de commentaire, transmis aux administrateurs'],
  ['Google, Microsoft', 'si vous vous connectez par eux : ils savent que vous utilisez Ovrane, et lui transmettent votre identifiant chez eux, votre adresse e-mail et votre nom, dont il tire un pseudo'],
  ['OpenAI', 'les messages de la messagerie, avec vos derniers échanges, votre pseudo et votre nombre de visites, et, quand un recruteur arrive par le lien d’une candidature, cette candidature ; la voix, en dernier recours'],
  ['Cartesia, ElevenLabs', 'le texte des réponses dites à voix haute, qui peut contenir votre pseudo'],
  ['Fournisseurs de modèles d’IA d’Illusion : OpenAI, Anthropic, Google (Gemini), DeepSeek, OpenRouter [À compléter : ceux réellement employés]', 'le texte dont chaque tâche a besoin : votre profil, réponses sensibles comprises, et l’offre pour juger une offre et remplir un formulaire ; le texte des pages de formulaire ; votre profil, l’identité réduite au nom, au titre et à la ville, avec l’offre et l’analyse de l’entreprise pour une lettre ; les mails à classer ou auxquels répondre ; les boutons et les champs de votre messagerie, sans vos messages, quand Ovrane apprend à y écrire ; le texte d’un appel à analyser ; les publications LinkedIn à trier. Jamais d’image ni de son'],
  ['Géoplateforme de l’IGN', 'le texte que vous tapez dans un champ d’adresse d’Illusion, pour vous proposer des lieux'],
  ['Recruteurs et sites d’emploi', 'votre candidature : les données du profil que demande le formulaire, votre CV, votre lettre, vos réponses, les comptes ouverts en votre nom et les messages que vous leur envoyez ; chacun en devient responsable pour son propre usage'],
  ['Votre fournisseur de messagerie', 'les messages que vous envoyez depuis Illusion, que le logiciel Ovrane écrit dans votre boîte'],
  ['LinkedIn', 'l’activité de Radar, qui lit LinkedIn dans votre navigateur avec votre session'],
  ['GitHub, Hugging Face', 'votre adresse IP, quand le logiciel Ovrane cherche ses mises à jour (GitHub) ou télécharge son modèle de transcription (Hugging Face)'],
  ['Administrateurs d’Ovrane', 'la liste des comptes (pseudo, adresse, dates de création et de dernière visite, double authentification, rôle, état) et les mesures d’Illusion de chaque compte (offres, statuts, dates, compétences, visites des liens, durée et coût des appels), et les pages trop longues pour l’IA (adresse et début du texte), pour les accepter ou les refuser ; vos messages d’aide et vos commentaires'],
];

export function ConfidentialitePage() {
  return (
    <PageSite id="confidentialite-titre" etiquette={<>Annexe · en vigueur le {VIGUEUR}</>} titre="Politique de confidentialité">
      <p className={PARAGRAPHE}>Ce qu’Ovrane garde de vous, pourquoi, qui le reçoit, combien de temps, et comment exercer vos droits.</p>
      <SommaireDocument prefixe="conf" sections={SECTIONS_CONFIDENTIALITE} />

      <RubriqueLegale id="conf-responsable" titre="Responsable du traitement">
        <p className={PARAGRAPHE}>
          Le responsable du traitement est {EDITEUR}, [À compléter : adresse postale]. Pour toute question sur vos données : {CONTACT_DOCUMENTS}.
          [À compléter : délégué à la protection des données, s’il en est désigné un.] Aucune donnée n’est vendue ni utilisée pour de la publicité.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-donnees" titre="Données traitées">
        <div className="mt-6 space-y-3">
          {FICHES.map((t) => (
            <Verre as="article" key={t.titre} className="p-5">
              <h3 className="font-semibold text-white">{t.titre}</h3>
              <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm leading-relaxed sm:grid-cols-2">
                <Info libelle="Données" className="sm:col-span-2" classeValeur="text-white/80">{t.donnees}</Info>
                <Info libelle="Pourquoi" classeValeur="text-white/80">{t.pourquoi}</Info>
                <Info libelle="Base légale" classeValeur="text-white/80">{t.base}</Info>
                <Info libelle="Conservation" className="sm:col-span-2" classeValeur="text-white/80">{t.duree}</Info>
              </dl>
            </Verre>
          ))}
        </div>
        <p className={PARAGRAPHE}>
          Pour les offres que vos recherches trouvent, l’IA juge si elles correspondent à votre profil avant qu’Illusion n’y candidate. Elle agit pour vous,
          sur les critères que vous fixez, et vous pouvez arrêter l’écoute ou retirer une offre à tout moment.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-pc" titre="Sur votre PC">
        <p className={PARAGRAPHE}>Le logiciel Ovrane garde sur votre PC, sans les envoyer au serveur :</p>
        <ul className={LISTE}>
          <li>ses réglages, et le jeton de votre session Illusion, chiffré par Windows (DPAPI) pour votre seule session Windows ;</li>
          <li>son coffre, chiffré de la même façon : les mots de passe des sites que vous y saisissez, et de quoi recalculer ceux qu’Ovrane génère. Un mot de passe généré se calcule à partir de deux moitiés de clé, l’une tirée sur votre PC, qui ne le quitte jamais, l’autre venue du serveur avec un compteur par site ; le mot de passe lui-même n’est enregistré nulle part ;</li>
          <li>le profil du navigateur piloté, avec ses propres cookies et son historique et, si vous le demandez, une copie de l’historique (choix « Sécurisé ») ou de l’historique et de tous les cookies (choix « Identique ») de votre navigateur habituel ; jamais vos mots de passe enregistrés, vos saisies automatiques ni vos cartes ;</li>
          <li>l’enregistrement d’un appel, le temps de sa transcription : effacé dès que le texte est arrivé au serveur, ou gardé jusqu’au prochain essai si l’envoi échoue ; effacé sans être transcrit si vous abandonnez l’appel ; le modèle de transcription, téléchargé une fois ;</li>
          <li>le CV et la lettre d’une candidature, ou les pièces jointes d’un mail, le temps de les déposer : ils sont effacés à la fin de chaque offre ou de chaque envoi.</li>
        </ul>
        <p className={PARAGRAPHE}>
          Le serveur ne reçoit pas vos mots de passe. Il connaît la liste des sites dont votre PC garde un mot de passe et l’identifiant de connexion de chaque
          site, et garde chiffrés sa moitié de clé et les compteurs. Un mot de passe que vous lui auriez confié auparavant est versé dans le coffre de votre PC,
          puis effacé du serveur.
        </p>
        <p className={PARAGRAPHE}>
          Pour décider de chaque geste, le logiciel envoie au serveur le contenu des pages qu’il pilote (textes, champs et leurs valeurs, champs cachés compris,
          jamais la valeur d’un champ de mot de passe), leur adresse et leur titre, le résultat de chaque geste, une capture de la page quand le serveur la
          demande, et un identifiant aléatoire de votre PC. Les pages de votre messagerie ne font que passer par le serveur, en mémoire, sans jamais
          être rangées ; quand l’IA doit apprendre l’une d’elles, elle n’en reçoit que les libellés des boutons et des champs et les textes courts ; le contenu des champs, chaque message et toute adresse e-mail ne lui parviennent que réduits à leur longueur.
        </p>
        <p className={PARAGRAPHE}>
          Ce que le logiciel garde reste sur votre PC tant qu’il y est installé : se déconnecter n’efface que la session, et supprimer votre compte n’efface rien
          sur le PC. À la désinstallation, le logiciel vous demande s’il doit tout effacer ; sans votre accord, ces données restent.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-destinataires" titre="Destinataires">
        <ul className="mt-4 space-y-2 text-white/80">
          {DESTINATAIRES_POLITIQUE.map(([qui, quoi]) => <li key={qui}><span className="font-semibold text-white">{qui}</span> : {quoi}.</li>)}
        </ul>
        <p className={PARAGRAPHE}>
          Les services de recherche d’offres et de données d’entreprises (France Travail, APEC, Adzuna, Algolia pour Welcome to the Jungle, API Recherche
          d’entreprises, BODACC, Wikipédia, moteurs de recherche…) ne reçoivent que des mots-clés, des lieux et des noms d’entreprises, jamais votre identité.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-transferts" titre="Transferts hors de l’Union européenne">
        <p className={PARAGRAPHE}>
          Certains de ces prestataires peuvent traiter vos données hors de l’Union européenne. [À compléter : pour chacun, pays de traitement et garantie
          du transfert (décision d’adéquation, cadre de protection des données UE–États-Unis, clauses contractuelles types).]
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-traceurs" titre="Cookies et stockage">
        <ul className={LISTE}>
          <li><Code>ovrane_session</Code> garde votre visite ou votre connexion. Illisible par les scripts de la page, il dure 180 jours au plus ; la session elle-même prend fin après 30 jours sans usage.</li>
          <li><Code>ovrane_appareil</Code>, posé pour un an après une connexion à un compte et illisible par les scripts, signale un appareil déjà connu : des essais de mot de passe faits ailleurs ne bloquent pas votre connexion ici. Il ne contient que l’identifiant interne du compte, signé.</li>
          <li><Code>ovrane_jeton</Code> n’est posé que si vous arrivez par le lien d’une candidature, jusqu’à la fermeture du navigateur : il sert à vous accueillir selon cette candidature.</li>
          <li>Le stockage local du navigateur garde vos réglages d’affichage (voix coupée, apparence d’Illusion) et les brouillons des formulaires d’Illusion, rangés sous votre compte et effacés à la déconnexion ; le stockage de session garde la page à rouvrir après une connexion.</li>
          <li>Dans le logiciel Ovrane, la fenêtre garde les cookies du site dans son propre profil ; ils sont effacés à la déconnexion.</li>
          <li>Aucun cookie publicitaire, aucune mesure d’audience : le site ne charge rien depuis un service tiers.</li>
        </ul>
        <p className={PARAGRAPHE}>
          Ces traceurs servent au fonctionnement du service ou à sa sécurité : ils ne demandent donc pas votre consentement. Pour les effacer, supprimez les
          données de ce site dans les réglages de votre navigateur.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-tiers" titre="Recruteurs et contacts">
        <p className={PARAGRAPHE}>Ovrane traite aussi des informations sur des personnes qui n’ont pas de compte :</p>
        <ul className={LISTE}>
          <li>les recruteurs qui ouvrent un lien suivi ou écrivent dans la messagerie du site ;</li>
          <li>les personnes qui écrivent aux adresses Ovrane d’un utilisateur, qu’il appelle, ou dont il garde une fiche de relation ;</li>
          <li>les auteurs des publications et les personnes que Radar relève sur LinkedIn.</li>
        </ul>
        <p className={PARAGRAPHE}>
          Ces informations ne servent qu’à la recherche d’emploi de l’utilisateur concerné et suivent les durées indiquées plus haut. Pour exercer vos droits,
          écrivez à {CONTACT_DOCUMENTS}.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-apres" titre="Après la suppression du compte">
        <p className={PARAGRAPHE}>Supprimer votre compte efface aussitôt le compte, ses sessions et toutes ses données d’Illusion. Il en reste :</p>
        <ul className={LISTE}>
          <li>les lignes du journal de sécurité, un an ;</li>
          <li>une marque de votre adresse, 180 jours, pour qu’Illusion refuse ses anciennes sessions ;</li>
          <li>ce que le logiciel Ovrane garde sur votre PC, jusqu’à sa désinstallation ;</li>
          <li>ce que les recruteurs et les sites tiers ont reçu, et les comptes ouverts chez eux en votre nom : adressez-vous à eux ;</li>
          <li>[À compléter : sauvegardes de la base et journaux techniques des serveurs, avec leur durée de conservation].</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="conf-securite" titre="Sécurité">
        <ul className={LISTE}>
          <li>Mots de passe hachés (bcrypt), jamais gardés en clair ; sessions et liens à usage unique gardés en empreinte seulement.</li>
          <li>Secret de double authentification et secrets d’Illusion chiffrés (AES-256-GCM) ; coffre du logiciel chiffré par Windows.</li>
          <li>Échanges entre le site, son serveur et Illusion en https, sauf à l’intérieur d’une même machine.</li>
          <li>Limites contre les essais de mot de passe et les robots.</li>
          <li>Journal d’Illusion expurgé des secrets et des coordonnées du profil.</li>
        </ul>
      </RubriqueLegale>

      <RubriqueLegale id="conf-droits" titre="Vos droits">
        <p className={PARAGRAPHE}>
          Vous pouvez accéder à vos données, les corriger, les effacer, en limiter l’usage, vous opposer à un traitement fondé sur l’intérêt légitime, les
          recevoir dans un format lisible par une machine, retirer à tout moment un consentement donné, et définir des directives sur le sort de vos données
          après votre décès.
        </p>
        <ul className={LISTE}>
          <li>Illusion › Compte : pseudo, photo, adresse e-mail (un lien de confirmation part à la nouvelle, un avis à l’ancienne), mot de passe, appareils connectés, suppression du compte.</li>
          <li>Illusion › Profil : votre profil de candidature, réponses sensibles comprises.</li>
          <li>Les pages Offres, Documents, Mails, Appels et Jobboards d’Illusion : supprimer ce qu’elles montrent ; Documents et Mails : télécharger vos CV, lettres et pièces jointes.</li>
        </ul>
        <p className={PARAGRAPHE}>
          Pour le reste, et pour obtenir une copie complète de vos données, écrivez à {CONTACT_DOCUMENTS} : réponse sous un mois. Si la réponse ne vous
          satisfait pas, vous pouvez saisir la <a className={LIEN} href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a>.
        </p>
      </RubriqueLegale>

      <RubriqueLegale id="conf-modifications" titre="Modifications">
        <p className={PARAGRAPHE}>
          Cette politique suit l’évolution du service ; la date en tête indique la version en vigueur. [À compléter : information des utilisateurs en cas
          de changement important.]
        </p>
      </RubriqueLegale>
    </PageSite>
  );
}
