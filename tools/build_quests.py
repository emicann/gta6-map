#!/usr/bin/env python3
"""Build quests.json: side-quest lines (starts and steps), written by hand in Polish.

Positions come from Open GTA 6 Map (fbritoferreira, CC BY 4.0, https://github.com/fbritoferreira/gta6),
locations.json; chapters where its descriptions say "Unlocked: Chapter N". Descriptions are our own words.
Item: [id, x, y, name, desc, shot, who (chapter / status line), approx radius or 0]
"""
import json, sys

Q = [
  # ---- chapter 1
  ('q-kirk', 430.81, 633.56, 'Kirk: Skunk Apeology 101', 'Ulotka Kirka o Skunk Ape (tu: bar Skeeter\'s w Hamlet; inne wiszą w barach, na stacjach i przy bankomatach). Przeczytaj, zadzwoń do Kirka, spotkanie nocą przy jego pickupie nad Pelican River. Potem zgłaszasz mu obserwacje Skunk Ape.', 'Rozdział 1', 0),
  ('q-cal', 441.2, 676.6, 'Cal: Ring the Bell!', 'Cal z baru Rusty Anchor. Misja poboczna z rozdziału 1 (odwozisz go do domu), potem wyzwanie wędkarskie. Po „Ring the Bell!” w barze kupisz koszulki i czapkę.', 'Rozdział 1', 3),
  # ---- chapter 2
  ('q-kyle', 344.25, 403.44, 'Kyle: farma McKittrick', 'Ogłoszenie Kyle\'a przy recepcji motelu Starlet: praca przy opylaniu pól. Jeśli przejdziesz wszystkie jego misje i zostawisz go przy życiu, później znajdziesz go z łatwym łupem.', 'Rozdział 2', 0),
  ('q-missing', 345.06, 403.94, 'Zaginieni turyści z Gellhorn', 'Plakat w biurze Lindy w motelu Starlet: dodaje kontakt Kelly County Tip Line. Nie zwlekaj z tą misją.', 'Rozdział 2', 0),
  ('q-alvan', 418.12, 292.75, 'Duch Alvana', 'Kilka dni w grze po zakończeniu „Zaginionych turystów” wejdź nocą do szybu kopalni.', 'Rozdział 2 · po zaginionych turystach', 0),
  ('q-ufo-1', 331.09, 396.31, 'Porwanie przez UFO: porzucone auto', 'Auto z otwartymi drzwiami i ślad ubrań do lasu. Drugie możliwe miejsce: okolice Belville.', 'Rozdział 2 · etap 1', 0),
  ('q-ufo-sen', 344.22, 403.06, 'Porwanie przez UFO: koszmar', 'Po spotkaniu z UFO prześpij się tą samą postacią kilka dni później: przyśni się koszmar.', 'Rozdział 2', 0),
  ('q-ufo-bud', 326.03, 412.28, 'Porwanie przez UFO: Bud', 'Nocą Bud pije na masce auta i opowiada o porwaniu; jego wskazówka prowadzi dalej.', 'Rozdział 2 · dalszy ciąg', 0),
  ('q-ufo-bud2', 401.0, 261.78, 'Porwanie przez UFO: Bud, drugie spotkanie', 'Dalszy ciąg linii z Budem.', 'Rozdział 2 · dalszy ciąg', 2),
  ('q-ufo-home', 300.81, 393.09, 'Porwanie przez UFO: dom Buda', 'Po skończeniu misji Bud jest tutaj.', 'Rozdział 2 · po misji', 0),
  ('q-manhunt', 481.09, 468.78, 'Manhunt: kobieta z kanapą', 'Pomagasz załadować kanapę i zostajesz porwana do gry w stylu „Piły”. Inne możliwe miejsca: Southside, okolice Hamlet, wschód miasta.', 'Rozdział 2', 0),
  ('q-satan', 313.97, 375.34, 'Pokonaj Szatana', 'Dom „Circles of Hell” w północnym Port Gellhorn, późno w nocy, gdy garaż jest otwarty: dwóch metali i impreza, której nie zapomnisz.', 'Rozdział 2', 0),
  ('q-shirley', 440.09, 685.22, 'Shirley, sąsiadka', 'Dwie prace: przynieś jej rum i ukradnij skuter jej koleżanki. W zamian możesz jeździć jej autem. Później zostaje po niej pies Arugula.', 'Rozdział 2', 0),
  ('q-pillvan', 316.38, 419.97, 'Van z dilerami tabletek', 'Gdy pierwszy raz szukasz miejsc do obrabowania, tędy przejeżdża van. Jedź za nim: prowadzi do nielegalnego interesu w motelu La Cascara.', 'Rozdział 2 · łatwo przegapić', 0),
  ('q-kolt', 325.88, 394.09, 'Zasadzka Kolt & Associates', 'Po misji „Slam Dunk”, gdy możesz napadać na ich interesy, mszczą się zasadzką na autostradzie. Inne miejsca: okolice sklepu w Port Gellhorn.', 'Rozdział 2 · po „Slam Dunk”', 0),
  # ---- chapter 3
  ('q-stuntman', 561.06, 522.91, 'Kaskader w Ocean Beach', 'Kaskader robi pokaz promocyjny i potrzebuje pomocy.', 'Rozdział 3', 0),
  ('q-chimp', 441.66, 564.34, 'Dodos Rising: rezerwat szympansów', 'Protestujący przy autostradzie na południu lotniska. Potem czekaj na wiadomość od Noaha.', 'Rozdział 3', 0),
  ('q-sisters', 514.53, 566.69, 'Dodos Rising: Sisters of the Sea', 'Protestujący przed Oceanarium na Catalan Key. Potem czekaj na wiadomość od Rosebud.', 'Rozdział 3', 0),
  ('q-russo-1', 500.9, 514.4, 'Bunkry prezydenta Russo, krok 1: Jose Bermudez', 'Pijany starszy pan pod murem przy pomniku Friends of Freedom: zapytaj, co naprawdę się stało.', 'Rozdział 3', 0),
  ('q-russo-2', 475.66, 518.88, 'Bunkry prezydenta Russo, krok 2: pokój Jose', 'Motel: schodami po prawej, drugie drzwi. Przeszukaj pokój.', 'Rozdział 3', 0),
  ('q-russo-3', 516.19, 346.16, 'Bunkry prezydenta Russo, krok 3: Sharktooth Island', 'Właz, kod 010317. Włącz zasilanie, usiądź na krześle, odbierz telefon, idź za dźwiękiem do radia.', 'Rozdział 3', 0),
  ('q-russo-4', 335.09, 562.38, 'Bunkry prezydenta Russo, krok 4: Big Pine', 'Klawiatura na drzewie obok włazu, kod 085355. Nagroda: czołg Hauners Ridgway w hangarze bunkra.', 'Rozdział 3', 0),
  ('q-randy', 429.7, 485.3, 'Randy: lista aut (Wish List)', 'Randy prosi o konkretne auta (często trzeba klonera kluczyków). Za całą listę dostajesz garaż Domestic Timbers i Tempestę.', 'Rozdział 3 · od „Clonin\' Keys, Makin\' Gs”', 0),
  # ---- chapter not known from the data
  ('q-flush', 556.03, 457.59, 'The Final Flush (#NoFlushers)', 'Zeskanuj w WAiNK ulotkę #NoFlushers (tu: łazienka Ajax Gym; są też w innych łazienkach). Kontakt czeka we Frank\'s Waffles w Tequesta. Po misji „Don\'t Flush” wraca Dr. Merle.', 'rozdział nieznany', 0),
  ('q-capri', 295.06, 505.72, 'By Invitation Only (policja z Capri)', 'Zdobądź 1–2 gwiazdki od policji w centrum Capri i się poddaj: budzisz się w ukrytych celach. Przy wyjściu strzelba CPD Moreland 850.', 'rozdział nieznany', 0),
  ('q-wanted', 346.06, 477.78, 'Listy gończe przy Xero Food Mart', 'Dwa listy gończe przy wejściu: obejrzyj je, żeby odblokować misję.', 'rozdział nieznany', 0),
  ('q-dart', 459.91, 226.59, 'Porwanie strzałką usypiającą', 'Tylko Jasonem: podejdź do drewnianej skrzyni na plaży, dostajesz strzałką i musisz przetrwać.', 'rozdział nieznany · tylko Jason', 0),
  ('q-ghost-1', 533.41, 316.25, 'Statek widmo, krok 1: latarnia', 'Nocą przy latarni słychać głosy, duchy zostawiają wskazówki.', 'rozdział nieznany · noc', 0),
  ('q-ghost-2', 528.38, 311.44, 'Statek widmo, krok 2: dom ducha', 'Po latarni szukaj tu dziennika, 22:00–4:00.', 'rozdział nieznany · 22–4', 0),
  ('q-ghost-3', 548.19, 309.75, 'Statek widmo, krok 3: statek', 'Łodzią na wschód do statku widmo; zanurkuj po przeklęty nóż, z nim wróć na szczyt latarni.', 'rozdział nieznany', 2),
  ('q-tower-1', 393.44, 268.84, 'Wieże przeciwpożarowe: Moreau', 'Nocą radio na wieży nadaje niepokojące nagranie. Część tajemnicy wież.', 'rozdział nieznany · noc', 0),
  ('q-tower-2', 416.28, 289.84, 'Wieże przeciwpożarowe: Mount Kalaga', 'Dziennik strażnika na biurku na szczycie wieży.', 'rozdział nieznany', 0),
  ('q-tower-3', 432.16, 315.47, 'Wieże przeciwpożarowe: Switchback', 'Dziennik strażnika na szczycie wieży.', 'rozdział nieznany', 0),
  ('q-kenton', 449.5, 690.5, 'Kenton: skarby z wraków', 'Kenton z Key Lento: misje z nurkowaniem i wykrywaczem metali (wraki u wybrzeża Keys), akcja ratunkowa na morzu. Po jego ostatniej misji w zatopionym kontenerze czeka kokaina i wyrzutnia.', 'rozdział nieznany', 0),
  ('q-bret', 424.8, 281.5, 'Bret Vogel: polowania', 'Killtelligence Provisions. Bret wysyła 15 zestawów celów do upolowania (dokładne obszary zaznacza w grze). Za pierwszą misję Jasonem karabin SM-69, za całość auto Karin Rebel.', 'rozdział nieznany', 0),
  ('q-tyrone', 486.7, 467.6, 'Tyrone (La Perle)', 'Paser w La Perle: zlecenia na interesy gangów (m.in. Kitty Litter, M7). Nagroda: jego pistolet W-10.', 'rozdział nieznany', 0),
  ('q-pete', 487.6, 374.8, 'Pete: The Last Mile', 'Misja Pete\'a „The Last Mile” (pistolet KZ-59 na stole przy sejfie). Prawdopodobnie to Pilot Pete z poradników; jego paser jest w Port Gellhorn.', 'rozdział nieznany', 2),
  ('q-freddie', 435.7, 342.4, 'Freddie: bunker', 'Bunkier Freddiego (stoi w nim jego Dubsta na koniec świata). Po „tygodniu w bunkrze” linia ma dalszy ciąg: nie mam go w danych.', 'rozdział nieznany · w toku', 2),
  ('q-ritual', 305.3, 496.1, 'Rytuał ofiarny', 'W budynku jest ikona: przynieś do niej zwłoki, a zacznie się krótka misja.', 'rozdział nieznany', 0),
  ('q-hustler', 304.78, 514.59, 'Red Hot Hustler', 'Zagazowany dom, w którym kręci się w głowie. Zdjęcia w garażu i karta hotelu w sypialni prowadzą za hotel La Costa Capri.', 'rozdział nieznany', 0),
  ('q-antichasse', 423.78, 619.28, 'Kod QR „Antichasse”', 'Kod QR zadania o ochronie DNA.', 'rozdział nieznany', 0),
  # Vice City Portal = LPL substations (one secret line)
  ('q-portal-0', 429.19, 700.44, 'Vice City Portal: wieża Badger R&D (start)', 'Wysoka wieża w Key Lento: wejdź do pokoju u góry, pociągnij przełącznik za drzwiami i naciśnij przycisk obok miejsca karty. Dalej gra sama podpowie.', 'rozdział nieznany · start', 0),
] + [
  (f'q-portal-{i}', x, y, f'Vice City Portal: podstacja LPL {i:02d} ({t})', d, 'rozdział nieznany', 0) for i, x, y, t, d in [
    (1, 482.62, 532.38, 'L', 'Downtown, pod węzłem estakad. Przycisk oznaczony D.'),
    (2, 427.31, 481.59, 'iF', 'Balsero, przy stacji Ron niedaleko granicy hrabstwa.'),
    (3, 447.62, 687.81, 'Ei', 'Key Lento, na północ od sklepu nurkowego. Trzeba się włamać: włącza się alarm.'),
    (4, 544.62, 441.28, 'S', 'Mały budynek na północy Penmarch Isle. Przycisk oznaczony A.'),
    (5, 493.03, 464.0, 'P', 'Crosstown: dźwignie na zewnętrznej ścianie, ta z kropką. Będzie alarm.'),
    (6, 309.0, 403.5, 'A', 'Port Gellhorn, dwie przecznice na północ od warsztatu Mosesa. Dźwignia A na zewnątrz.'),
    (7, 443.47, 617.84, 'Ss', 'Wschodni skraj Hamlet, za sklepem Big Shots.'),
    (8, 534.75, 554.5, 'iN', 'Oczyszczalnia na Gloriana Key: mały budynek po południowo-wschodniej stronie.'),
    (9, 418.41, 611.0, 'G', 'Zachodnie Hamlet, na północ od Boone Speedway. Dźwignie z tyłu.'),
    (10, 309.34, 426.84, 'Me', 'Przy Gellhorn Raceway. Dźwignia W.'),
    (11, 423.69, 624.09, 'B', 'Południowy skraj Hamlet, na zachód od second-handu i lombardu.'),
    (12, 394.5, 565.25, 'Y', 'Ostatnia: północ Mariana County, na południe od kamieniołomu. Dźwignia pod Y. Potem przychodzi SMS.'),
  ]
] + [
  ('q-portal-13', 462.47, 624.25, 'Vice City Portal: Reactor 2', 'Elektrownia Tortoise Head na wschód od Hamlet, po SMS-ie „U-235 REACTOR2”.', 'rozdział nieznany', 0),
  ('q-portal-14', 462.94, 625.47, 'Vice City Portal: finał', 'Po wszystkich krokach przyjdź tu między 19:00 a 6:00: przenosisz się do starego Vice City (koszula i motocykl Tommy\'ego).', 'rozdział nieznany · 19–6', 1),
]

# later steps stay hidden on the map until the step before is ticked
AFTER = {'q-alvan': 'q-missing', 'q-ufo-sen': 'q-ufo-1', 'q-ufo-bud': 'q-ufo-sen', 'q-ufo-bud2': 'q-ufo-bud', 'q-ufo-home': 'q-ufo-bud2',
         'q-russo-2': 'q-russo-1', 'q-russo-3': 'q-russo-2', 'q-russo-4': 'q-russo-3',
         'q-ghost-2': 'q-ghost-1', 'q-ghost-3': 'q-ghost-2', **{f'q-portal-{i}': f'q-portal-{i-1}' for i in range(1, 15)}}
items = [[i, x, y, n, d, '', w, a] + ([AFTER[i]] if i in AFTER else []) for i, x, y, n, d, w, a in Q]
assert all(v in [i[0] for i in items] for v in AFTER.values())
ids = [i[0] for i in items]; assert len(ids) == len(set(ids))
json.dump({'source': 'Positions: Open GTA 6 Map (fbritoferreira), CC BY 4.0, https://github.com/fbritoferreira/gta6; Polish texts written for this map.',
           'items': items}, open(sys.argv[1] if len(sys.argv) > 1 else 'quests.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(items), 'quest points')
