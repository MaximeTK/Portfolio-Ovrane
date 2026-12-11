"""Le logiciel hors ligne : copie du site (public/sw.js) contre `next start`.

Après `npm run build` : python tests/test_hors_ligne.py
CHROMIUM : un Chromium déjà installé, si celui de Playwright manque.
"""

from __future__ import annotations

import http.client
import os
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
    page.evaluate("Promise.allSettled([fetch('/api/session'), fetch('/__ovrane/prompt/essai'), fetch('/API/x')])")
    time.sleep(1)
    vus = _caches(page)
    assert list(vus) == [f"logiciel-{BUILD}"], vus
    chemins = vus[f"logiciel-{BUILD}"]
    assert any(c.startswith("/_next/static/") for c in chemins), chemins
    assert not [c for c in chemins if c.lower().startswith(("/api/", "/__ovrane/"))], chemins
    # Serveur arrêté : la page se recharge depuis la copie, ses fichiers compris.
    relais.arreter()
    erreurs: list[str] = []
    page.on("requestfailed", lambda r: erreurs.append(r.url) if "/_next/static/" in r.url else None)
    reponse = page.reload()
    assert reponse is not None and reponse.status == 200 and BUILD in reponse.text(), reponse
    assert "content-security-policy" in reponse.headers, "la copie a perdu ses en-têtes"
    page.wait_for_load_state("load")
    assert not erreurs, erreurs
    # L'API, jamais copiée, échoue hors ligne comme sans service worker.
    statut = page.evaluate("fetch('/api/session').then((r) => r.status, () => 'echec')")
    assert statut == "echec", statut
    # En ligne, une nouvelle version efface l'ancienne copie.
    relais.version = BUILD[::-1]
    relais.demarrer()
    reponse = page.reload()
    assert reponse is not None and relais.version in reponse.text(), "en ligne, la copie a répondu"
    _attendre(lambda: list(_caches(page)) == [f"logiciel-{relais.version}"])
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


def main() -> int:
    port = _port()
    serveur = subprocess.Popen(["npx", "next", "start", "-p", str(port)], cwd=VENTA,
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
        serveur.terminate()
        serveur.wait(10)
    print(f"{echecs} échec(s)" if echecs else "tout est vert")
    return 1 if echecs else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main())
