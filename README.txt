GTA 6 Map - offline viewer
==========================
Unzip, then double-click index.html. It opens in any browser and needs no internet or server.

Controls: mouse wheel / + - buttons / double-click to zoom, drag to pan,
the arrows button shows the whole map. The address bar keeps your position (#zoom/x/y),
so a bookmark returns to the same spot.

Contents: index.html, leaflet/ (map library, v1.9.4), tiles/in-game/{z}/{x}/{y}.webp (zoom 0-6).
Map tiles: gtadb.org and contributors, CC BY 4.0 (via GTABase).

SCOOP containers and style magazines (scoop.json, scoop/*.webp, styles.json, styles/*.webp): map data from Open GTA 6 Map (fbritoferreira),
CC BY 4.0, https://github.com/fbritoferreira/gta6 - https://creativecommons.org/licenses/by/4.0/
Changes: only the SCOOP containers and the style magazines (Lucia, Jason, tattoo) were taken, with the Polish texts from its l10n-pl.json,
reformatted into scoop.json and styles.json. In styles.json: two duplicate entries were
dropped (magazine-062, magazine-143), four magazines filed as ordinary magazines were added
(magazine-036, -047, -060, -083), and some style names were filled in from public guides.

Easter eggs and random events (eggs.json, events.json): from the same Open GTA 6 Map data, CC BY 4.0.
Changes: positions are deliberately blurred into circles (the centre is moved up to 0.7 x radius
from the real spot) and a neighbourhood and county name was added from gtadb.org's
sections data, and a "where to look" hint from the nearest street and landmark in gtadb.org's
roads and landmarks data (gtadb.org and contributors, CC BY 4.0); radius 3.5 map units; Polish texts from its l10n-pl.json.
eggs.json / events.json are rebuilt with tools/build_areas.py (see its header for inputs).
"Duo or solo" (tools/party.json) is hand-checked from the source descriptions; most entries don't say.

Znajdźki z neta (net.json): places the map owner picked from social media posts; the positions come
from Open GTA 6 Map (CC BY 4.0), the descriptions were written here. No images from the posts are used.

Synchronizacja między urządzeniami (sync.js)
- Postęp (odwiedzone budynki, ręcznie dodane budynki, wszystkie znajdźki) trafia do
  prywatnego gista "gta6-map-sync.json" na koncie GitHub właściciela tokena.
- Na każdym urządzeniu wkleja się raz token GitHub z samym uprawnieniem "gist".
  Token zostaje tylko w localStorage tej przeglądarki.
- Scalanie: zmiany z tego urządzenia od ostatniej synchronizacji (dodane i usunięte)
  nakładają się na zawartość gista, więc odznaczenie też się przenosi.

Nazwy dzielnic (labels.js, labels.json)
- Nazwy i granice dzielnic oraz hrabstw: gtadb.org (sections), CC BY 4.0.
- Przebudowa: python3 tools/build_labels.py --gtadb <katalog z sections.json> --out labels.json

Bez sklepów i restauracji
- Z listy budynków pomijane są biznesy (sklepy, restauracje, bary, banki, sklepy z bronią,
  lombardy itp.): buildings.json → "skip". Wyszukuje je tools/find_shops.py (punkty biznesów
  z Open GTA 6 Map na obrysach budynków); nazwy w tools/removed_shops.json.


TRASA PO ZNAJDŹKI
route.js + roads.json: graf dróg z gtadb.org (CC BY 4.0), zbudowany przez tools/build_roads.py
(tylko drogi dla aut, łańcuchy odcinków scalone). Przystanki w pobliżu linii A-B są ustawiane
w kolejności o najmniejszym koszcie jazdy (najbliższy sąsiad + 2-opt, Dijkstra po grafie).

PROFILE
profiles.js: kilka osób na jednym urządzeniu. Aktywny profil trzyma dane pod zwykłymi kluczami,
pozostałe czekają pod "gta6-p:<id>:<klucz>". Osobne są postępy, "nie ma tu tego", trasa,
przypomnienie i synchronizacja (token). Przełączanie używa oryginalnych metod localStorage
(skrypt ładuje się przed sync.js), więc nie uruchamia synchronizacji i nie miesza gistów.

PROFILE (sync)
Z włączoną synchronizacją lista profili jest w gist w pliku gta6-map-profiles.json,
a postępy każdego profilu w osobnym pliku (pierwszy profil: gta6-map-sync.json, reszta
gta6-map-sync-<sid>.json). Token i id gista są wspólne dla urządzenia.
Trasa: przystanki nie przypinają się do autostrad i dróg ekspresowych (pole 6 krawędzi w roads.json).

GRUPY I DUPLIKATY (easter eggi / spotkania)
Pole "group": to samo widziane w wielu miejscach. Odhaczenie jednego miejsca odhacza całą grupę,
licznik w panelu liczy rzeczy, nie miejsca. "Nie ma tu tego" pokazuje tylko pozostałe miejsca grupy.
tools/moves.json: rzeczy wpisane i jako easter egg, i jako spotkanie trafiają do jednej kategorii
(postacie, zwierzęta i zdarzenia do spotkań; miejsca i przedmioty do easter eggów).
tools/groups_extra.json: ręczne łączenia (aliasy, np. Dumpster Man = Dumpster Lawyer).

QUESTY POBOCZNE
quests.json z tools/build_quests.py: starty i kroki linii pobocznych (pozycje z Open GTA 6 Map,
CC BY 4.0, opisy własne po polsku). Link #odhacz=<kategoria>:<id>,<id> odhacza podane punkty
(działa też przez "Wklej link" w sekcji trasy).

CODZIENNA AKTUALIZACJA SPOTKAŃ I EASTER EGGÓW
sh tools/update_areas.sh <katalog roboczy>: pobiera najnowsze Open GTA 6 Map, dopisuje nowe kontenery SCOOP, przebudowuje eggs.json
i events.json (dane gtadb są w tools/src/gtadb). Linie NEW: to nowe miejsca bez polskiego opisu:
wpisz je do tools/pl_extra.json ({"id": {"n": nazwa, "d": opis}}) i uruchom skrypt jeszcze raz.
🔊 "najpierw usłyszysz" (pole 14): tools/cue.py z opisu, ręczne poprawki w tools/cues.json.
Niepewne spotkania i easter eggi (tools/extra_events.json, tools/extra_eggs.json): brakujące w otwartych danych, miejsce ustalone z opisu
w innym poradniku (np. gta6encounters.com), opisy własne; w dymku oznaczone "⚠️ Niepewne".
