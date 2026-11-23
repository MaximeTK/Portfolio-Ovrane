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
    donnees: "Un jeton de session aléatoire gardé dans un cookie de votre navigateur, la date et le nombre de vos visites, les pages ouvertes, le fond choisi, le nombre de messages. Votre adresse IP n'est pas conservée : elle ne sert qu'à limiter les abus, le temps de la requête.",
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
    donnees: 'Pseudo, adresse e-mail, mot de passe conservé uniquement sous forme hachée, illisible même pour moi. Un lien « mot de passe oublié » n’est gardé que 30 minutes, lui aussi haché.',
    pourquoi: 'Vous reconnecter, depuis n’importe quel appareil, et vous envoyer le lien pour changer de mot de passe si vous le demandez.',
    base: 'Exécution du service que vous demandez.',
    duree: 'Jusqu’à la suppression du compte ; après 90 jours sans visite, ses conversations et ses traces de connexion sont effacées.',
  },
  {
    titre: 'Les liens de mes candidatures',
    donnees: "Quand vous ouvrez un lien envoyé avec une de mes candidatures (CV, lettre, LinkedIn, GitHub, portfolio) : le lien, sa destination, la date, la référence de la candidature, et si l'ouverture vient d'un robot (scanner de messagerie, aperçu de lien). Ni votre adresse IP ni votre navigateur ne sont gardés.",
    pourquoi: 'Savoir si ma candidature a été consultée.',
    base: "Intérêt légitime : suivre mes propres candidatures. Vous pouvez vous y opposer : les adresses affichées sur le CV et la lettre s'ouvrent aussi en les tapant, sans passer par ce site, et vos clics s'effacent sur simple demande à l'adresse de contact.",
    duree: "90 jours après la dernière activité liée à la candidature (visite, clic, réponse reçue), puis suppression automatique.",
  },
  {
    titre: 'Illusion (sur invitation)',
    donnees: "Pour les comptes qui l'utilisent : le profil de candidature (identité, coordonnées, parcours, réponses types), les CV et lettres produits, les offres et entreprises suivies, les mails de candidature relevés et envoyés, les identifiants des plateformes, chiffrés, et les transcriptions des appels, faites sur votre PC par le logiciel Ovrane une fois l'appel fini : le son ne quitte jamais votre PC, seul le texte va au serveur. Les questions sensibles (handicap, origine, casier judiciaire, statut d'ancien combattant) acceptent toujours « Je préfère ne pas répondre ».",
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
  ['Resend', 'votre adresse e-mail et votre pseudo, pour envoyer le lien « mot de passe oublié »'],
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
