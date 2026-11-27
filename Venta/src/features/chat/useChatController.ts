'use client';

import { useCallback, useState } from 'react';
import type { ChatStatus, Command, Message, MessageRole, TexteSigne, TTSData } from './types';
import { useBackgroundStore } from '@/features/fond/backgroundStore';
import { useUIStore } from '@/lib/uiStore';
import { CHAT_UI, INDISPONIBLE } from '@/lib/messages';
import { resoudreDefi } from '@/lib/defi';
import { estCommandeImage } from '@/lib/images';
import { lireJson, posterJson } from '@/lib/reseau';

const HISTORY_LIMIT = 20;

/** Réponse du chat ou de l'arrivée ; activeUserId ne sert qu'à l'affichage */
interface Reponse {
  reply?: string;
  // Signature de la réponse par le serveur, sans laquelle sa voix ne la lit pas
  voix?: string;
  error?: string;
  commands?: Command[];
  tts?: TTSData;
  activeUserId?: string;
  userProfile?: { isNewUser?: boolean };
  // Refus d'une création de visiteur ou de compte : la preuve de travail à fournir
  defi?: string;
  difficulte?: number;
  // Mot de passe juste, double authentification active : l'étape du code
  deuxiemeFacteur?: boolean;
  etape?: string;
}

type HistoryItem = { role: MessageRole; content: string; timestamp?: string | number; commands?: Command[] };

function createMessage(role: MessageRole, content: string, timestamp = Date.now(), commands?: Command[]): Message {
  return { id: `${timestamp}-${Math.random().toString(36).slice(2, 9)}`, role, content, timestamp, commands };
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Écoute d'une réponse en flux : texte, audio PCM base64, voix de secours */
interface EcouteReponse {
  texte: (complet: string) => void;
  audio: (pcm: string) => void;
  secours: () => void;
}

// Événements SSE d'un corps de réponse, au fil de leur arrivée
async function* lireEvenements(corps: ReadableStream<Uint8Array>) {
  const lecteur = corps.getReader();
  // Un caractère accentué coupé entre deux morceaux est recollé par le décodage
  const decodeur = new TextDecoder();
  let reste = '';
  for (let morceau = await lecteur.read(); !morceau.done; morceau = await lecteur.read()) {
    reste += decodeur.decode(morceau.value, { stream: true });
    for (let fin = reste.indexOf('\n\n'); fin >= 0; fin = reste.indexOf('\n\n')) {
      const bloc = reste.slice(0, fin);
      reste = reste.slice(fin + 2);
      const type = bloc.match(/^event: (.+)$/m)?.[1];
      const donnees = bloc.match(/^data: (.+)$/m)?.[1];
      if (type && donnees) yield { type, donnees: JSON.parse(donnees) };
    }
  }
}

async function fetchHistory(skip: number): Promise<Message[]> {
  const data = await lireJson<{ history?: unknown }>(`/api/chat/history?limit=${HISTORY_LIMIT}&skip=${skip}`);
  if (!Array.isArray(data?.history)) return [];
  return (data.history as HistoryItem[])
    .filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
    .map((h) =>
      createMessage(h.role, h.content, new Date(h.timestamp ?? NaN).getTime() || Date.now(), Array.isArray(h.commands) ? h.commands : undefined),
    );
}

export function useChatController() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [currentTranscript, setCurrentTranscript] = useState('');
  const [currentTTS, setCurrentTTS] = useState<TTSData | null>(null);
  const [currentVoix, setCurrentVoix] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isNewProfile, setIsNewProfile] = useState(false);
  const [historySkip, setHistorySkip] = useState(0);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);

  // Une réponse attendue : ce qui reste de la précédente s'efface
  const preparerReponse = useCallback(() => {
    setStatus('streaming');
    setCurrentTranscript('');
    setCurrentTTS(null);
    setCurrentVoix(null);
  }, []);

  // Réponse du chat ou de l'arrivée : profil, commandes, puis texte à dire
  const applyResponse = useCallback((data: Reponse, text: string) => {
    const ui = useUIStore.getState();
    const fond = useBackgroundStore.getState();
    const message = createMessage('assistant', text, Date.now(), data.commands);

    const userId = data.activeUserId;
    if (userId && userId !== currentUserId) {
      ui.closeAllWindows();
      setCurrentUserId(userId);
      setIsNewProfile(!!data.userProfile?.isNewUser);
      setMessages([message]);
      setHistorySkip(0);
      setHasMoreMessages(false);
      const { origin, pathname, search } = window.location;
      posterJson('/api/tracking/visit', { link: `${origin}${pathname}${search}` })
        .catch((err) => console.error('[suivi] visite :', err));
      if (data.userProfile?.isNewUser) {
        fond.resetBackground();
      } else {
        fond.loadPreference();
        // L'accueil reste le dernier message, sauf s'il figure déjà dans l'historique
        fetchHistory(0)
          .then((history) => {
            const known = history.some((m) => m.role === 'assistant' && normalize(m.content) === normalize(text));
            setMessages(known ? history : [...history, message]);
            setHistorySkip(history.length);
            setHasMoreMessages(history.length >= HISTORY_LIMIT);
          })
          .catch((err) => console.error('[chat] historique :', err));
      }
    } else {
      setMessages((prev) => [...prev, message]);
    }

    let images = 0;
    for (const { command, parameter } of data.commands ?? []) {
      const nom = command.toLowerCase();
      if (nom === 'setbackground') fond.setBackground(parameter);
      if (estCommandeImage(command)) {
        const decalage = 100 + 50 * images++;
        ui.addWindow('image', parameter, { x: decalage, y: decalage });
      }
      if (nom === 'lockinterface') {
        ui.setAppLocked(true, text);
        ui.setViewMode('dashboard');
      }
    }

    setCurrentTTS(data.tts ?? null);
    // Un texte écrit ici n'a pas de signature : le navigateur le dit lui-même
    setCurrentVoix(data.voix && text === data.reply?.trim() ? data.voix : null);
    setCurrentTranscript(text);
    setStatus('idle');
  }, [currentUserId]);

  const send = useCallback(async (prompt: string, ecoute?: EcouteReponse) => {
    if (!prompt.trim() || status === 'streaming') return;
    setMessages((prev) => [...prev, createMessage('user', prompt)]);
    setHistorySkip((n) => n + 1);
    preparerReponse();

    // Texte et voix arrivent en cours d'écriture ; la réponse complète clôt le flux
    let data: Reponse = {};
    try {
      const res = await posterJson('/api/chat/flux', { prompt });
      if (res.ok && res.body && res.headers.get('Content-Type')?.startsWith('text/event-stream')) {
        let complet = '';
        for await (const { type, donnees } of lireEvenements(res.body)) {
          if (type === 'texte') {
            complet += donnees.delta;
            ecoute?.texte(complet);
          }
          if (type === 'audio') ecoute?.audio(donnees.pcm);
          if (type === 'secours') ecoute?.secours();
          if (type === 'fin') data = donnees;
        }
      } else if (res.ok) {
        data = (await res.json().catch(() => null)) || {};
      }
    } catch (err) {
      console.error('[chat] envoi :', err);
    }
    const text = data.reply?.trim() || (data.commands?.length ? CHAT_UI.applyRequestFallback : '');
    if (text) setHistorySkip((n) => n + 1);
    // Réponse vide ou en erreur : message lisible, dit, puis retour au repos
    applyResponse(data, text || INDISPONIBLE);
  }, [status, applyResponse, preparerReponse]);

  const sendAuth = useCallback(async (mode: 'register' | 'login' | 'login/code' | 'oauth/lier' | 'visitor', body: Record<string, unknown>, welcome?: Promise<TexteSigne | null>) => {
    preparerReponse();
    const envoyer = (corps: Record<string, unknown>) => posterJson(`/api/auth/${mode}`, corps)
      .catch((err) => {
        console.error(`[auth] ${mode} :`, err);
        return null;
      });
    let res = await envoyer(body);
    let data: Reponse | null = await res?.json().catch(() => null);
    // Nouveau visiteur ou compte : le serveur exige d'abord une preuve de travail
    if ((mode === 'visitor' || mode === 'register') && res?.status === 403 && data?.defi) {
      const { defi, difficulte = 0 } = data;
      const solution = await resoudreDefi(defi, difficulte).catch(() => '');
      res = solution ? await envoyer({ ...body, defi, solution }) : null;
      data = await res?.json().catch(() => null);
    }
    if (!res?.ok || !data) {
      setStatus('idle');
      throw new Error(data?.error || INDISPONIBLE);
    }
    // Pas encore de session : la page demande le code, le chat ne change pas
    if (data.deuxiemeFacteur) {
      setStatus('idle');
      return data;
    }
    // L'accueil du recruteur, s'il est fourni, remplace celui du backend
    const recruteur = await welcome;
    applyResponse(recruteur ? { ...data, reply: recruteur.texte, voix: recruteur.voix } : data, recruteur?.texte || data.reply || '');
    return data;
  }, [applyResponse, preparerReponse]);

  const loadMoreMessages = useCallback(async () => {
    if (!hasMoreMessages) return;
    try {
      const older = await fetchHistory(historySkip);
      setMessages((prev) => [...older, ...prev]);
      setHistorySkip((n) => n + older.length);
      setHasMoreMessages(older.length >= HISTORY_LIMIT);
    } catch (err) {
      console.error('[chat] messages précédents :', err);
    }
  }, [hasMoreMessages, historySkip]);

  return {
    messages,
    status,
    send,
    sendAuth,
    currentTranscript,
    currentTTS,
    currentVoix,
    currentUserId,
    isNewProfile,
    loadMoreMessages,
    hasMoreMessages,
  };
}

export type EnvoiAuth = ReturnType<typeof useChatController>['sendAuth'];
