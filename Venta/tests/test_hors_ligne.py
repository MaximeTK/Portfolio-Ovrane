"""Le logiciel hors ligne : copie du site (public/sw.js) contre `next start`.

Après `npm run build` : python tests/test_hors_ligne.py
CHROMIUM : un Chromium déjà installé, si celui de Playwright manque.
"""

from __future__ import annotations

import http.client
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

VENTA = Path(__file__).resolve().parents[1]
AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36 Ovrane-Logiciel/1.0"
NAVIGATEUR = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36"
BUILD = (VENTA / ".next" / "BUILD_ID").read_text().strip()


def _port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Relais:
    """Le serveur vu du logiciel : arrêtable, et d'une autre version à la demande."""

    def __init__(self, cible: int) -> None:
        self.cible, self.port, self.version, self._serveur = cible, _port(), "", None

    def demarrer(self) -> None:
        relais = self

        class Gestion(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                connexion = http.client.HTTPConnection("127.0.0.1", relais.cible, timeout=30)
                entetes = {k: v for k, v in self.headers.items() if k.lower() not in ("accept-encoding", "host")}
                connexion.request("GET", self.path, headers={**entetes, "Host": f"localhost:{relais.port}"})
                reponse = connexion.getresponse()
                corps = reponse.read()
                if relais.version and "text/html" in (reponse.getheader("content-type") or ""):
                    corps = corps.replace(BUILD.encode(), relais.version.encode())
                self.send_response(reponse.status)
                for cle, valeur in reponse.getheaders():
                    if cle.lower() not in ("content-length", "transfer-encoding", "connection"):
                        self.send_header(cle, valeur)
                self.send_header("Content-Length", str(len(corps)))
                self.end_headers()
                self.wfile.write(corps)

            def log_message(self, *_) -> None:
                pass

        ThreadingHTTPServer.allow_reuse_address = True
        self._serveur = ThreadingHTTPServer(("127.0.0.1", self.port), Gestion)
        threading.Thread(target=self._serveur.serve_forever, daemon=True).start()

    def arreter(self) -> None:
        if self._serveur:
            self._serveur.shutdown()
            self._serveur.server_close()
            self._serveur = None

    @property
    def adresse(self) -> str:
        return f"http://localhost:{self.port}/"


def _attendre(condition, delai: float = 20) -> None:
    fin = time.monotonic() + delai
    while time.monotonic() < fin:
        if condition():
            return
        time.sleep(0.2)
    raise AssertionError("délai dépassé")


def _caches(page) -> dict[str, list[str]]:
    return page.evaluate("""async () => {
        const vus = {};
        for (const nom of await caches.keys()) {
            vus[nom] = (await (await caches.open(nom)).keys()).map((r) => new URL(r.url).pathname);
        }
        return vus;
    }""")


def _controlee(page) -> None:
    _attendre(lambda: page.evaluate("!!navigator.serviceWorker.controller"))


def test_la_copie_sert_hors_ligne_sans_api_et_change_avec_la_version(navigateur, relais) -> None:
    contexte = navigateur.new_context(user_agent=AGENT, service_workers="allow")
    page = contexte.new_page()
    # La page appelle elle-même l'API et Prompt : jamais gardés, jamais servis par lui.
    page.goto(relais.adresse)
    _controlee(page)
    _attendre(lambda: f"logiciel-{BUILD}" in _caches(page) and "/" in _caches(page)[f"logiciel-{BUILD}"])
    vues: list = []
    page.on("response", lambda r: vues.append((r.url.split(str(relais.port), 1)[1], r.from_service_worker)))
    # La page appelle elle-même l'API et Prompt : jamais servis ni gardés par lui.
    sondes = ["/api/auth/compte", "/__ovrane/prompt/wildcards/sdxl", "/API/x", "/%61pi/x", "/robots.txt"]
    page.evaluate(f"Promise.allSettled({sondes}.map((a) => fetch(a)))")
    _attendre(lambda: {a for a, _ in vues} >= set(sondes))
    par_sw = {a: sw for a, sw in vues if a in sondes}
    assert par_sw == {**{a: False for a in sondes[:-1]}, "/robots.txt": True}, par_sw
    time.sleep(1)
    vus = _caches(page)
    assert list(vus) == [f"logiciel-{BUILD}"], vus
    chemins = vus[f"logiciel-{BUILD}"]
    assert any(c.startswith("/_next/static/") for c in chemins) and "/robots.txt" in chemins, chemins
    assert not [c for c in chemins if c.lower().startswith(("/api/", "/__ovrane/", "/%61pi/"))], chemins
    # Serveur arrêté : la page se recharge depuis la copie, ses fichiers compris.
    relais.arreter()
    erreurs: list[str] = []
    page.on("requestfailed", lambda r: erreurs.append(r.url) if "/_next/static/" in r.url else None)
    vues.clear()
    reponse = page.reload()
    assert reponse is not None and reponse.status == 200 and BUILD in reponse.text(), reponse
    assert reponse.from_service_worker and "content-security-policy" in reponse.headers, "copie sans ses en-têtes"
    page.wait_for_load_state("load")
    statiques = [sw for a, sw in vues if a.startswith("/_next/static/")]
    assert statiques and all(statiques) and not erreurs, (vues, erreurs)
    # L'API, jamais copiée, échoue hors ligne comme sans service worker.
    statut = page.evaluate("fetch('/api/auth/compte').then((r) => r.status, () => 'echec')")
    assert statut == "echec", statut
    # En ligne, une nouvelle version efface l'ancienne copie.
    relais.version = BUILD[::-1]
    relais.demarrer()
    reponse = page.reload()
    assert reponse is not None and relais.version in reponse.text(), "en ligne, la copie a répondu"
    _attendre(lambda: list(_caches(page)) == [f"logiciel-{relais.version}"])
    contexte.close()


def test_une_page_d_une_version_ne_range_rien_dans_la_copie_d_une_autre(navigateur, relais) -> None:
    contexte = navigateur.new_context(user_agent=AGENT, service_workers="allow")
    ancienne = contexte.new_page()
    ancienne.goto(relais.adresse)
    _controlee(ancienne)
    _attendre(lambda: f"logiciel-{BUILD}" in _caches(ancienne))
    # Le site change de version ; une autre fenêtre l'ouvre et la copie la suit.
    relais.version = BUILD[::-1]
    neuve = contexte.new_page()
    neuve.goto(relais.adresse)
    _attendre(lambda: list(_caches(neuve)) == [f"logiciel-{relais.version}"])
    neuve.evaluate(f"caches.open('logiciel-{relais.version}').then((c) => c.delete('/robots.txt'))")
    # Un fichier demandé par la page de l'ancienne version n'entre pas dans la nouvelle copie.
    ancienne.evaluate("fetch('/robots.txt')")
    time.sleep(1)
    assert "/robots.txt" not in _caches(neuve)[f"logiciel-{relais.version}"], "fichier d'une autre version gardé"
    neuve.evaluate("fetch('/robots.txt')")
    _attendre(lambda: "/robots.txt" in _caches(neuve)[f"logiciel-{relais.version}"])
    contexte.close()


def test_hors_du_logiciel_rien_n_est_garde(navigateur, relais) -> None:
    contexte = navigateur.new_context(user_agent=NAVIGATEUR, service_workers="allow")
    page = contexte.new_page()
    page.goto(relais.adresse)
    page.wait_for_load_state("networkidle")
    time.sleep(1)
    assert page.evaluate("navigator.serviceWorker.getRegistrations().then((r) => r.length)") == 0
    assert _caches(page) == {}
    contexte.close()


# Le pont du logiciel, comme pywebview l'expose ; ses gestes Prompt sont notés.
PONT = """
(() => {
  window.__appels = [];
  const etat = {etat: 'erreur', envois: 0, libelle: '', lignes: [], besoin_connexion: false, maj: '', progression: 0,
    relance_dans: 30, version: '1.0.99', recherche: '', suivante: '', email: '',
    reglages: {navigateur: '', navigateurs: [], lancement: false, alertes: false},
    profil: {repris: '', proposer: false, navigateur: '', mode: ''}, appel: null};
  const gestes = {
    etat: async () => etat,
    passage: async () => ({erreur: 'Serveur injoignable'}),
    deconnecter: async () => { window.__appels.push(['deconnecter']); },
    agrandie: async () => true,
    prompt_choisir: async (s, v) => { window.__appels.push(['choisir', s, v]); return {ok: true, nom: 'mes wildcards'}; },
    prompt_ecrire: async (v, f, t) => { window.__appels.push(['ecrire', v, f, t]); return {ok: true}; },
    prompt_liens: async () => ({ok: true, groupes: []}),
  };
  // Sans « then » : attendu, le pont ne doit pas passer pour une promesse.
  const api = new Proxy(gestes, {get: (o, nom) => nom === 'then' ? undefined : o[nom] ?? (async () => null)});
  window.pywebview = {api};
  window.addEventListener('DOMContentLoaded', () => window.dispatchEvent(new Event('pywebviewready')));
})();
"""
CLE = "ovrane:admin-garde"
JOUR_MS = 24 * 3600 * 1000


class Serveur:
    """L'API vue de la page : un admin, un autre compte, déconnecté ou muette."""

    def __init__(self) -> None:
        self.mode, self.ecrit = "admin", ""

    def api(self, route) -> None:
        chemin = route.request.url.split("/api/", 1)[1].split("?")[0]
        if self.mode == "muet":
            return route.abort("connectionrefused")
        if self.mode == "relais":
            return route.fulfill(status=502, body="")
        if self.mode in ("panne", "session502") and chemin == "illusion/app/session":
            return route.fulfill(status=500 if self.mode == "panne" else 502, json={"detail": "Panne"})
        if chemin == "auth/compte":
            if self.mode == "refus":
                return route.fulfill(status=401, json={"error": "Non connecté"})
            return route.fulfill(json={"compte": {"email": "admin@exemple.fr"} if self.mode != "deconnecte" else None})
        if chemin == "illusion/app/session":
            if self.mode in ("deconnecte", "expire"):
                return route.fulfill(status=401, json={"detail": "Non connecté"})
            return route.fulfill(json={"email": "admin@exemple.fr", "serveur": self.mode == "admin", "pseudo": ""})
        if chemin == "auth/logout":
            return route.fulfill(json={"ok": True})
        return route.fulfill(status=404, json={"error": "absent"})

    def prompt(self, route) -> None:
        # Comme prompt.servir : liste du dossier, texte d'une wildcard, en JSON.
        chemin = route.request.url.split("/__ovrane/prompt/", 1)[1].split("?")[0]
        if chemin == "wildcards/sdxl":
            corps = {"ok": True, "nom": "mes wildcards", "fichiers": [["couleurs.txt", "rouge\nvert\n"]], "ecartes": 0}
        elif chemin == "wildcards/sdxl/couleurs.txt":
            corps = {"ok": True, "texte": "rouge\nvert\n"}
        else:
            corps = {"ok": False, "aucun": True}
        route.fulfill(json=corps)


def _logiciel(navigateur, serveur: Serveur, agent: str = AGENT):
    contexte = navigateur.new_context(user_agent=agent, service_workers="block", viewport={"width": 1600, "height": 900})
    contexte.add_init_script(PONT)
    contexte.route("**/api/**", serveur.api)
    contexte.route("**/__ovrane/prompt/**", serveur.prompt)
    return contexte, contexte.new_page()


def _garde(page):
    return page.evaluate(f"JSON.parse(localStorage.getItem('{CLE}'))")


def _hub(page, prompt: bool) -> None:
    page.wait_for_selector("button.hub-b >> text=Système Illusion", timeout=20000)
    _attendre(lambda: page.locator("[role=alert].hub-panne").count() == 0, 10)
    assert page.locator("button.hub-b", has_text="Prompt").count() == (1 if prompt else 0)


def test_serveur_muet_l_admin_garde_ouvre_le_hub_et_prompt(navigateur, relais) -> None:
    serveur = Serveur()
    contexte, page = _logiciel(navigateur, serveur)
    page.goto(relais.adresse)
    _attendre(lambda: (_garde(page) or {}).get("email") == "admin@exemple.fr")
    garde = _garde(page)
    assert garde["admin"] is True and abs(garde["le"] - time.time() * 1000) < 60000, garde
    # Serveur arrêté : le hub s'affiche pour ce compte, Prompt compris.
    serveur.mode = "muet"
    page.reload()
    _hub(page, prompt=True)
    page.wait_for_timeout(3500)
    page.locator("button.hub-b", has_text="Prompt").click()
    # Prompt lit le dossier servi par le logiciel, puis y écrit par le pont.
    page.get_by_role("button", name="Éditer __couleurs__").click(timeout=20000)
    page.get_by_label("Contenu de couleurs, SDXL").fill("rouge\nbleu")
    page.get_by_role("button", name="Enregistrer").click()
    _attendre(lambda: page.evaluate("window.__appels.filter((a) => a[0] === 'ecrire').length") == 1)
    assert page.evaluate("window.__appels.find((a) => a[0] === 'ecrire')") == ["ecrire", "sdxl", "couleurs.txt", "rouge\nbleu\n"]
    # Un relais sans serveur derrière (502) sert aussi le compte gardé.
    serveur.mode = "relais"
    page.reload()
    _hub(page, prompt=True)
    contexte.close()


def test_un_refus_un_compte_non_admin_ou_la_deconnexion_effacent_le_cache(navigateur, relais) -> None:
    for mode in ("deconnecte", "refus", "expire", "membre"):
        serveur = Serveur()
        contexte, page = _logiciel(navigateur, serveur)
        page.goto(relais.adresse)
        _attendre(lambda: _garde(page) is not None)
        serveur.mode = mode
        page.reload()
        _attendre(lambda: _garde(page) is None)
        serveur.mode = "muet"
        page.reload()
        page.wait_for_selector("[role=alert].hub-panne", timeout=20000)
        contexte.close()
    # La déconnexion du logiciel efface le cache.
    serveur = Serveur()
    contexte, page = _logiciel(navigateur, serveur)
    page.goto(relais.adresse)
    _attendre(lambda: _garde(page) is not None)
    # Une panne du serveur (500) n'est ni un refus ni un silence : le cache reste.
    serveur.mode = "panne"
    page.reload()
    page.wait_for_selector("[role=alert].hub-panne", timeout=20000)
    assert _garde(page) is not None, "une panne 500 a effacé le cache"
    page.get_by_role("button", name="Se déconnecter").click(timeout=20000)
    _attendre(lambda: page.evaluate("window.__appels.some((a) => a[0] === 'deconnecter')"))
    assert _garde(page) is None, "la déconnexion a laissé le cache"
    contexte.close()


def test_un_cache_de_plus_de_30_jours_ne_sert_pas(navigateur, relais) -> None:
    serveur = Serveur()
    contexte, page = _logiciel(navigateur, serveur)
    page.goto(relais.adresse)
    _attendre(lambda: _garde(page) is not None)
    serveur.mode = "muet"
    for age, sert in ((29, True), (31, False)):
        page.evaluate(f"localStorage.setItem('{CLE}', JSON.stringify({{email: 'admin@exemple.fr', admin: true,"
                      f" le: Date.now() - {age} * {JOUR_MS}}}))")
        page.reload()
        if sert:
            _hub(page, prompt=True)
        else:
            page.wait_for_selector("[role=alert].hub-panne", timeout=20000)
    contexte.close()


def test_le_compte_garde_d_un_autre_ne_sert_pas_et_un_502_garde_son_texte(navigateur, relais) -> None:
    serveur = Serveur()
    contexte, page = _logiciel(navigateur, serveur)
    page.goto(relais.adresse)
    _attendre(lambda: _garde(page) is not None)
    # Le site dit admin@, Illusion répond 502 : l'admin gardé d'un autre ne sert pas,
    # et l'écran dit le refus d'Illusion comme avant.
    page.evaluate(f"localStorage.setItem('{CLE}', JSON.stringify({{email: 'autre@exemple.fr', admin: true, le: Date.now()}}))")
    serveur.mode = "session502"
    page.reload()
    page.wait_for_selector("[role=alert].hub-panne", timeout=20000)
    assert "Panne" in page.inner_text("[role=alert].hub-panne"), "le texte d'un serveur muet a changé"
    assert page.locator("button.hub-b", has_text="Prompt").count() == 0
    contexte.close()


def test_sans_l_agent_du_logiciel_aucun_repli(navigateur, relais) -> None:
    serveur = Serveur()
    contexte, page = _logiciel(navigateur, serveur, NAVIGATEUR)
    # Le compte admin est bien lu : il ne doit pas être gardé pour autant.
    with page.expect_request("**/api/illusion/app/session", timeout=20000):
        page.goto(relais.adresse + "illusion/accueil")
    page.wait_for_load_state("networkidle")
    assert _garde(page) is None, "hors du logiciel, le compte admin lu a été gardé"
    # Un admin gardé et un serveur muet : le site dit qu'Ovrane ne répond pas.
    page.evaluate(f"localStorage.setItem('{CLE}', JSON.stringify({{email: 'admin@exemple.fr', admin: true, le: Date.now()}}))")
    serveur.mode = "muet"
    page.goto(relais.adresse + "illusion/accueil")
    _attendre(lambda: "Ovrane ne répond pas pour le moment" in page.inner_text("body"))
    assert "Tableau de bord" not in page.inner_text("body"), "hors du logiciel, l'admin gardé a servi"
    contexte.close()


def main() -> int:
    port = _port()
    serveur = subprocess.Popen([shutil.which("npx") or "npx", "next", "start", "-p", str(port)], cwd=VENTA,
                               stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    echecs = 0
    try:
        def pret() -> bool:
            try:
                return urllib.request.urlopen(f"http://127.0.0.1:{port}/robots.txt", timeout=2).status == 200
            except OSError:
                return False

        _attendre(pret, 60)
        with sync_playwright() as p:
            navigateur = p.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
            for nom, test in [(n, t) for n, t in globals().items() if n.startswith("test_") and callable(t)]:
                relais = Relais(port)
                relais.demarrer()
                try:
                    test(navigateur, relais)
                    print(f"✓ {nom}")
                except Exception as exc:  # noqa: BLE001 — un essai raté se dit, les suivants tournent
                    echecs += 1
                    print(f"✗ {nom} : {type(exc).__name__} : {exc}")
                finally:
                    relais.arreter()
            navigateur.close()
    finally:
        if os.name == "nt":  # sous Windows, terminate laisse vivre le node de npx.cmd
            subprocess.run(["taskkill", "/PID", str(serveur.pid), "/T", "/F"], capture_output=True)
        else:
            serveur.terminate()
        serveur.wait(10)
    print(f"{echecs} échec(s)" if echecs else "tout est vert")
    return 1 if echecs else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main())
