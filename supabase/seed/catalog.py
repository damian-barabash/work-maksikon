#!/usr/bin/env python3
"""Generates seed SQL for categories, services (owner's price list v2, 2026-12-07) and geography.
Price rule: 'Cena Maksikon' if present, otherwise 'Rekomendacja' (confirmed=false).
Run:  python3 catalog.py > ../migrations/20261207120100_seed.sql
"""
import json

CATS = [
 # slug, trade, icon, pl, en, ru, is_test
 ("awarie-elektryczne", "elektryk", "zap", "Awarie i diagnostyka elektryczna", "Electrical faults & diagnostics", "Аварии и диагностика электрики", False),
 ("rozdzielnice", "elektryk", "shield", "Rozdzielnice i zabezpieczenia", "Fuse boxes & protection", "Щитки и автоматы", False),
 ("gniazdka-wlaczniki", "elektryk", "plug", "Gniazdka i włączniki", "Sockets & switches", "Розетки и выключатели", False),
 ("punkty-elektryczne", "elektryk", "cable", "Nowe punkty elektryczne", "New electrical points", "Новые электроточки", False),
 ("oswietlenie", "elektryk", "lamp", "Oświetlenie", "Lighting", "Освещение", False),
 ("podlaczenia-agd", "elektryk", "oven", "Podłączenia AGD i urządzeń", "Appliance connections", "Подключение техники", False),
 ("przewody-bruzdowanie", "elektryk", "ruler", "Przewody i bruzdowanie", "Wiring & wall chasing", "Проводка и штробление", False),
 ("ladowarki-ev", "elektryk", "car", "Ładowarki EV", "EV chargers", "Зарядки для электромобилей", False),
 ("hydraulik", "hydraulik", "droplet", "Hydraulika", "Plumbing", "Сантехника", False),
 ("zlota-raczka", "zlota-raczka", "wrench", "Złota rączka", "Handyman", "Мастер на час", False),
 ("malowanie", "remont", "paint", "Malowanie i gładzie", "Painting & plastering", "Покраска и шпаклёвка", True),
 ("plytki-panele", "remont", "grid", "Płytki i panele", "Tiles & flooring", "Плитка и ламинат", True),
 ("naprawa-agd", "zlota-raczka", "washer", "Naprawa AGD", "Appliance repair", "Ремонт бытовой техники", True),
]

# code, cat, unit, price, from?, extra(pl) , pl, en, ru, market, source, rec, owner, keywords
S = [
 (1,"awarie-elektryczne","usluga",180,True,None,"Diagnostyka awarii / lokalizacja usterki","Fault diagnosis / locating the problem","Диагностика неисправности / поиск поломки","150–350 zł","EI, ER, E24","od 220 zł","od 180 zł","nie działa prąd, iskrzy, wywala korki, coś nie działa"),
 (2,"awarie-elektryczne","usluga",250,True,None,"Brak prądu w mieszkaniu (diagnostyka)","No power in the flat (diagnosis)","Нет света в квартире (диагностика)","200–450 zł","ER","od 250 zł",None,"nie ma prądu, zgasło światło w całym mieszkaniu"),
 (3,"awarie-elektryczne","usluga",250,True,None,"Usunięcie awarii (robocizna)","Fault repair (labour)","Устранение аварии (работа)","od 250 zł","EI","od 250 zł",None,""),
 (4,"awarie-elektryczne","usluga",250,True,None,"Pogotowie elektryczne / szybka pomoc (dzień)","Emergency electrician (daytime)","Срочный электрик (днём)","200–400 zł","ER","od 250 zł",None,"pilne, szybko, dziś"),
 (5,"awarie-elektryczne","usluga",350,True,None,"Awaria pilna: noc / weekend / poza godzinami","Urgent fault: night / weekend / after hours","Срочная авария: ночь / выходные","300–500 zł","EI, ER","od 350 zł",None,"w nocy, w weekend, niedziela"),
 (6,"awarie-elektryczne","usluga",250,True,None,"Usuwanie / naprawa zwarcia instalacji","Short-circuit repair","Устранение короткого замыкания","200–500 zł","ER","od 250 zł",None,"zwarcie, iskrzy, czuć spaleniznę"),
 (7,"awarie-elektryczne","usluga",300,True,None,"Naprawa instalacji elektrycznej w mieszkaniu","Electrical installation repair in a flat","Ремонт электропроводки в квартире","200–600 zł","ER","od 300 zł",None,""),
 (8,"awarie-elektryczne","usluga",350,True,None,"Naprawa instalacji elektrycznej w domu","Electrical installation repair in a house","Ремонт электропроводки в доме","250–500 zł","ER","od 350 zł",None,""),
 (9,"awarie-elektryczne","usluga",50,True,None,"Dojazd elektryka (Warszawa)","Electrician call-out (Warsaw)","Выезд электрика (Варшава)","—","Propozycja","od 50 zł",None,""),
 (10,"awarie-elektryczne","godz",130,False,None,"Stawka godzinowa elektryka","Electrician hourly rate","Почасовая ставка электрика","—","Propozycja","130 zł/h",None,""),
 (11,"awarie-elektryczne","usluga",100,True,None,"Wizja lokalna + wycena","Site visit + quote","Выезд на осмотр + смета","—","Propozycja","od 100 zł",None,"wycena, oględziny"),
 (12,"rozdzielnice","szt",130,True,None,"Wymiana bezpiecznika / zabezpieczenia w rozdzielnicy","Fuse / breaker replacement","Замена автомата в щитке","50–150 zł","ER, E24","od 130 zł","od 130 zł","bezpiecznik, korki, wywala"),
 (13,"rozdzielnice","szt",130,True,None,"Montaż zabezpieczenia (RCD/RCBO/SPD) – 1 szt.","Installing a protective device (RCD/RCBO/SPD) – 1 pc","Установка защиты (УЗО/дифавтомат/УЗИП) – 1 шт.","80–150 zł","ER, EI","od 130 zł",None,""),
 (14,"rozdzielnice","usluga",130,True,None,"Wymiana bezpieczników topikowych","Replacing cartridge fuses","Замена плавких предохранителей","100–250 zł","ER","od 130 zł",None,"stare korki, topiki"),
 (15,"rozdzielnice","szt",180,True,None,"Montaż / wymiana wyłącznika różnicowoprądowego RCD","RCD installation / replacement","Установка / замена УЗО","120–250 zł","ER, E24","od 180 zł",None,"różnicówka"),
 (16,"rozdzielnice","szt",280,True,None,"Montaż ogranicznika przepięć SPD","Surge protector (SPD) installation","Установка УЗИП","150–350 zł","ER, E24","od 280 zł",None,""),
 (17,"rozdzielnice","usluga",250,True,None,"Zabezpieczenia przedlicznikowe (montaż)","Pre-meter protection installation","Установка защиты перед счётчиком","200–500 zł","ER","od 250 zł",None,""),
 (18,"rozdzielnice","usluga",450,True,None,"Rozbudowa / porządkowanie rozdzielnicy (robocizna)","Fuse box extension / tidying (labour)","Расширение / наведение порядка в щитке","od 450 zł","EI","od 450 zł",None,""),
 (19,"rozdzielnice","usluga",700,True,None,"Modernizacja rozdzielnicy","Fuse box upgrade","Модернизация щитка","300–1 500+ zł","ER, E24","od 700 zł",None,""),
 (20,"rozdzielnice","usluga",900,True,None,"Montaż rozdzielnicy (robocizna)","Fuse box installation (labour)","Монтаж щитка (работа)","500–1 500+ zł","EI, ER, E24","od 900 zł",None,""),
 (21,"rozdzielnice","usluga",1200,True,None,"Wymiana starej tablicy bezpiecznikowej / rozdzielnicy w mieszkaniu","Replacing an old fuse board in a flat","Замена старого щитка в квартире","500–2 500 zł","ER, E24","od 1 200 zł",None,""),
 (22,"rozdzielnice","usluga",450,True,None,"Podłączenie rozdzielnicy","Fuse box connection","Подключение щитка","300–800 zł","ER","od 450 zł",None,""),
 (23,"rozdzielnice","wycena",None,True,None,"Duża rozdzielnica","Large switchboard","Большой распределительный щит","wycena indywidualna","E24","wycena indywidualna",None,""),
 (24,"rozdzielnice","usluga",180,True,None,"Oznakowanie i opis obwodów w rozdzielnicy","Labelling circuits in the fuse box","Маркировка и подпись цепей в щитке","—","Propozycja","od 180 zł",None,""),
 (25,"gniazdka-wlaczniki","szt",80,False,None,"Montaż / wymiana gniazdka (1 szt.)","Socket installation / replacement (1 pc)","Установка / замена розетки (1 шт.)","25–100 zł; śr. WWA 72 zł","EI, ER, E24, muratordom","80 zł","80 zł","gniazdko, kontakt, rozetka"),
 (26,"gniazdka-wlaczniki","szt",60,True,None,"Montaż kilku gniazdek lub włączników (za szt.)","Several sockets or switches (per pc)","Несколько розеток или выключателей (за шт.)","25–100 zł/szt.","ER","od 60 zł/szt.","od 60 zł/szt.",""),
 (27,"gniazdka-wlaczniki","szt",90,True,None,"Montaż gniazdka podwójnego","Double socket installation","Установка двойной розетки","25–100 zł","ER","od 90 zł",None,""),
 (28,"gniazdka-wlaczniki","szt",65,False,None,"Montaż / wymiana włącznika światła","Light switch installation / replacement","Установка / замена выключателя","25–100 zł; śr. WWA 70 zł","EI, ER, muratordom","65 zł","65 zł","włącznik, pstryczek"),
 (29,"gniazdka-wlaczniki","szt",220,True,None,"Przeniesienie gniazdka","Moving a socket","Перенос розетки","150–400 zł","ER","od 220 zł",None,""),
 (30,"gniazdka-wlaczniki","szt",180,True,None,"Montaż gniazda siłowego 400V","400V power socket installation","Установка силовой розетки 400В","120–250 zł","ER","od 180 zł",None,"siła, trójfaza"),
 (31,"gniazdka-wlaczniki","szt",100,True,None,"Montaż gniazda internetowego RJ45","RJ45 network socket installation","Установка интернет-розетки RJ45","70–150 zł","ER","od 100 zł",None,""),
 (32,"gniazdka-wlaczniki","szt",100,True,None,"Montaż gniazda RTV / SAT","TV / SAT socket installation","Установка ТВ / SAT розетки","70–150 zł","ER","od 100 zł",None,""),
 (33,"gniazdka-wlaczniki","szt",100,True,None,"Montaż ściemniacza / włącznika schodowego lub krzyżowego","Dimmer / two-way / intermediate switch","Диммер / проходной или перекрёстный выключатель","—","Propozycja","od 100 zł",None,""),
 (34,"gniazdka-wlaczniki","szt",100,True,None,"Montaż gniazda z USB","USB socket installation","Установка розетки с USB","—","Propozycja","od 100 zł",None,""),
 (35,"gniazdka-wlaczniki","szt",140,True,None,"Montaż gniazda zewnętrznego IP44","Outdoor IP44 socket installation","Установка уличной розетки IP44","—","Propozycja","od 140 zł",None,""),
 (36,"punkty-elektryczne","punkt",200,True,None,"Nowy punkt elektryczny (gniazdo / włącznik / oświetlenie)","New electrical point (socket / switch / light)","Новая электроточка (розетка / выключатель / свет)","od 180 zł netto; śr. WWA 229 zł","EI, E24, kb.pl, muratordom","od 200 zł",None,"nowe gniazdko tam gdzie nie było"),
 (37,"punkty-elektryczne","punkt",250,True,None,"Punkt dedykowany pod urządzenie","Dedicated point for an appliance","Выделенная точка под прибор","od 180–250 zł netto","E24","od 250 zł",None,""),
 (38,"punkty-elektryczne","punkt",300,True,None,"Punkt trójfazowy","Three-phase point","Трёхфазная точка","od 250 zł netto","E24","od 300 zł",None,""),
 (39,"oswietlenie","szt",120,False,None,"Montaż lampy sufitowej / plafonu (w tym LED)","Ceiling lamp installation (incl. LED)","Монтаж потолочного светильника (вкл. LED)","80–200 zł","EI, ER","120 zł","120 zł","lampa, powiesić lampę"),
 (40,"oswietlenie","szt",150,True,None,"Montaż żyrandola","Chandelier installation","Монтаж люстры","90–250 zł","ER","od 150 zł","od 150 zł","żyrandol, люстра"),
 (41,"oswietlenie","szt",120,False,None,"Montaż kinkietu","Wall light installation","Монтаж бра","70–160 zł","ER","120 zł","120 zł",""),
 (42,"oswietlenie","usluga",160,True,None,"Montaż oświetlenia LED","LED lighting installation","Монтаж LED-освещения","120–300 zł","ER","od 160 zł",None,""),
 (43,"oswietlenie","usluga",180,True,None,"Instalacja taśmy LED","LED strip installation","Установка LED-ленты","120–300 zł","ER","od 180 zł",None,""),
 (44,"oswietlenie","mb",45,True,None,"Montaż taśmy LED (za mb)","LED strip mounting (per metre)","Монтаж LED-ленты (за метр)","—","—","od 45 zł/mb","od 45 zł/mb",""),
 (45,"oswietlenie","usluga",220,True,None,"Montaż oświetlenia ogrodowego","Garden lighting installation","Монтаж садового освещения","150–400 zł","ER","od 220 zł",None,""),
 (46,"oswietlenie","szt",150,True,None,"Montaż czujnika ruchu do światła","Motion sensor installation","Установка датчика движения","120–250 zł","ER","od 150 zł","od 150 zł",""),
 (47,"oswietlenie","usluga",180,True,None,"Naprawa oświetlenia LED (w tym migające)","LED lighting repair (incl. flickering)","Ремонт LED-освещения (в т.ч. мигает)","150–300 zł","ER","od 180 zł",None,"miga światło"),
 (48,"oswietlenie","szt",350,True,None,"Montaż wentylatora sufitowego z oświetleniem","Ceiling fan with light installation","Монтаж потолочного вентилятора со светом","śr. 326 zł","cenauslug.pl","od 350 zł",None,""),
 (49,"oswietlenie","szt",180,True,None,"Montaż wentylatora łazienkowego","Bathroom fan installation","Монтаж вентилятора в ванной","—","Propozycja","od 180 zł","od 180 zł",""),
 (50,"oswietlenie","usluga",200,True,None,"Montaż przekaźnika zmierzchowego / zegara sterującego","Dusk relay / timer installation","Установка сумеречного реле / таймера","—","Propozycja","od 200 zł",None,""),
 (51,"oswietlenie","szt",40,True,None,"Wymiana żarówki","Light bulb replacement","Замена лампочки","—","—","od 40 zł","od 40 zł",""),
 (52,"oswietlenie","szt",180,True,None,"Wymiana transformatora / zasilacza","Transformer / power supply replacement","Замена трансформатора / блока питания","—","—","od 180 zł","od 180 zł",""),
 (53,"podlaczenia-agd","szt",250,True,None,"Podłączenie płyty indukcyjnej","Induction hob connection","Подключение индукционной плиты","180–300 zł","EI, ER, E24","od 250 zł","od 250 zł","indukcja"),
 (54,"podlaczenia-agd","szt",180,True,None,"Podłączenie piekarnika","Oven connection","Подключение духовки","120–250 zł","EI, ER, E24","od 180 zł","od 180 zł",""),
 (55,"podlaczenia-agd","szt",220,True,None,"Podłączenie kuchni elektrycznej","Electric cooker connection","Подключение электроплиты","150–300 zł","ER","od 220 zł",None,""),
 (56,"podlaczenia-agd","szt",200,True,None,"Podłączenie podgrzewacza wody / bojlera","Water heater / boiler connection","Подключение бойлера","150–300 zł","ER","od 200 zł",None,"bojler"),
 (57,"podlaczenia-agd","szt",150,True,None,"Podłączenie okapu kuchennego","Cooker hood connection","Подключение вытяжки","—","ER","od 150 zł",None,""),
 (58,"podlaczenia-agd","szt",320,True,None,"Podłączenie urządzenia 3-fazowego","Three-phase appliance connection","Подключение трёхфазного прибора","od 300 zł","E24","od 320 zł",None,""),
 (59,"podlaczenia-agd","usluga",500,True,None,"Dedykowany obwód","Dedicated circuit","Отдельная линия","od 500 zł","E24","od 500 zł",None,""),
 (60,"podlaczenia-agd","szt",150,True,None,"Podłączenie zmywarki / pralki / lodówki (elektryka)","Dishwasher / washer / fridge connection (electrical)","Подключение посудомойки / стиралки / холодильника (электрика)","—","Propozycja","od 150 zł",None,""),
 (61,"podlaczenia-agd","szt",280,True,None,"Podłączenie klimatyzatora (część elektryczna)","Air conditioner connection (electrical part)","Подключение кондиционера (электрика)","—","Propozycja","od 280 zł",None,""),
 (62,"podlaczenia-agd","szt",220,True,None,"Montaż termostatu / sterownika ogrzewania podłogowego","Underfloor heating thermostat installation","Установка терморегулятора тёплого пола","—","Propozycja","od 220 zł",None,""),
 (63,"podlaczenia-agd","szt",200,True,None,"Podłączenie rolet / napędu bramy","Blinds / gate motor connection","Подключение рольставней / привода ворот","—","Propozycja","od 200 zł",None,""),
 (64,"przewody-bruzdowanie","mb",25,True,None,"Układanie przewodu","Cable laying","Прокладка кабеля","od 20 zł/mb","E24","od 25 zł/mb",None,""),
 (65,"przewody-bruzdowanie","mb",30,True,None,"Przewód w peszlu","Cable in conduit","Кабель в гофре","od 25 zł/mb","E24","od 30 zł/mb",None,""),
 (66,"przewody-bruzdowanie","mb",40,True,None,"Bruzda w cegle / pustaku / gazobetonie","Wall chase in brick / block / aerated concrete","Штроба в кирпиче / блоке / газобетоне","30–40 zł/mb","E24, R24","od 40 zł/mb",None,""),
 (67,"przewody-bruzdowanie","mb",55,True,None,"Bruzda w betonie","Wall chase in concrete","Штроба в бетоне","50 zł/mb","E24, R24","od 55 zł/mb",None,""),
 (68,"przewody-bruzdowanie","mb",65,True,None,"Bruzda w monolicie","Wall chase in monolithic concrete","Штроба в монолите","60 zł/mb","R24","od 65 zł/mb",None,""),
 (69,"przewody-bruzdowanie","mb",35,True,None,"Montaż listwy kablowej","Cable trunking installation","Монтаж кабель-канала","od 30 zł/mb","E24","od 35 zł/mb",None,""),
 (70,"przewody-bruzdowanie","usluga",180,True,None,"Wiercenie puszek (gazobeton 180 · cegła 200 · beton 250)","Drilling socket boxes (aerated 180 · brick 200 · concrete 250)","Сверление подрозетников (газобетон 180 · кирпич 200 · бетон 250)","180–250 zł","R24","od 180 zł",None,""),
 (71,"przewody-bruzdowanie","m2",160,True,None,"Wymiana instalacji elektrycznej w mieszkaniu (robocizna, kompleksowo)","Full rewiring of a flat (labour)","Полная замена проводки в квартире (работа)","—","Propozycja","od 160 zł/m²",None,"nowa instalacja, cała elektryka"),
 (72,"przewody-bruzdowanie","wycena",None,True,None,"Instalacja odgromowa","Lightning protection system","Молниезащита","do 7 500 zł (muratordom)","Propozycja","wycena indywidualna",None,""),
 (73,"ladowarki-ev","usluga",400,False,None,"Audyt instalacji pod wallbox","Installation audit for a wallbox","Аудит проводки под wallbox","śr. 373 zł; WWA do 480 zł","cenauslug.pl","400 zł",None,""),
 (74,"ladowarki-ev","szt",650,True,None,"Montaż i podłączenie wallboxa (urządzenie klienta)","Wallbox mounting & connection (customer's device)","Монтаж и подключение wallbox (устройство клиента)","—","Propozycja","od 650 zł",None,"ładowarka do auta"),
 (75,"ladowarki-ev","usluga",2300,True,None,"Instalacja obwodu zasilania pod wallbox (z materiałem)","Power circuit for a wallbox (with materials)","Линия питания под wallbox (с материалом)","śr. 2 573 zł","cenauslug.pl","od 2 300 zł",None,""),
 (76,"hydraulik","szt",250,True,None,"Wymiana baterii kuchennej / umywalkowej","Kitchen / basin tap replacement","Замена смесителя на кухне / в раковине","150–250 zł netto; WWA 220–250 zł","cenauslug.pl","od 250 zł","od 250 zł","kran, bateria, cieknie kran, смеситель"),
 (77,"hydraulik","szt",280,True,None,"Wymiana baterii wannowej / prysznicowej","Bath / shower mixer replacement","Замена смесителя для ванны / душа","180–300 zł netto","cenauslug.pl","od 280 zł","od 280 zł",""),
 (78,"hydraulik","szt",200,True,None,"Wymiana syfonu umywalkowego","Basin trap replacement","Замена сифона раковины","100–180 zł","oferteo.pl","od 160 zł","od 200 zł",""),
 (79,"hydraulik","szt",220,True,None,"Wymiana syfonu kuchennego","Kitchen sink trap replacement","Замена кухонного сифона","120–220 zł","oferteo.pl","od 200 zł","od 220 zł",""),
 (80,"hydraulik","szt",180,True,None,"Podłączenie pralki / zmywarki (woda)","Washing machine / dishwasher plumbing","Подключение стиралки / посудомойки (вода)","70–150 zł","kb.pl","od 150 zł","od 180 zł",""),
 (81,"hydraulik","szt",150,True,None,"Wymiana zaworu kątowego","Angle valve replacement","Замена углового крана","—","—","od 150 zł","od 150 zł",""),
 (82,"hydraulik","usluga",200,True,None,"Naprawa spłuczki WC","Toilet cistern repair","Ремонт бачка унитаза","—","—","od 200 zł","od 200 zł","cieknie w toalecie, leci woda w kiblu"),
 (83,"hydraulik","szt",220,True,None,"Wymiana mechanizmu spłuczki (zawór napełniający / spustowy)","Cistern mechanism replacement (fill / flush valve)","Замена механизма бачка","250–400 zł","dziennik.pl","od 250 zł","od 220 zł",""),
 (84,"hydraulik","usluga",200,True,None,"Usunięcie drobnego przecieku","Fixing a small leak","Устранение небольшой протечки","150–250 zł (dojazd + diagnoza)","dziennik.pl","od 200 zł","od 200 zł","przeciek, kapie, cieknie, течёт"),
 (85,"hydraulik","usluga",250,True,None,"Udrażnianie odpływu","Drain unblocking","Прочистка слива","150–250 zł (ręczne); 250–500 zł (spirala)","oferteo.pl","od 250 zł","od 250 zł","zatkany zlew, nie spływa, засор"),
 (86,"hydraulik","szt",700,True,None,"Montaż wanny (standardowy zakres)","Bathtub installation (standard)","Установка ванны (стандарт)","—","—","od 800 zł","od 700 zł",""),
 (87,"hydraulik","usluga",250,True,None,"Wymiana silikonu z usunięciem starego (wanna / umywalka)","Re-sealing silicone (bath / basin)","Замена силикона (ванна / раковина)","—","—","od 220 zł","od 250 zł",""),
 (88,"hydraulik","szt",100,True,None,"Wymiana siedziska WC","Toilet seat replacement","Замена сиденья унитаза","—","—","od 100 zł","od 100 zł",""),
 (89,"hydraulik","usluga",180,True,None,"Wymiana rolek kabiny prysznicowej","Shower cabin roller replacement","Замена роликов душевой кабины","—","—","od 180 zł","od 180 zł",""),
 (90,"hydraulik","usluga",200,True,None,"Diagnoza usterki hydraulicznej","Plumbing fault diagnosis","Диагностика сантехнической неисправности","150–250 zł","dziennik.pl","od 200 zł",None,""),
 (91,"hydraulik","szt",280,True,None,"Montaż umywalki","Washbasin installation","Установка раковины","150–300 zł","muratordom","od 280 zł",None,""),
 (92,"hydraulik","szt",350,True,None,"Montaż grzejnika","Radiator installation","Установка радиатора","200–400 zł","muratordom","od 350 zł",None,"kaloryfer"),
 (93,"hydraulik","punkt",230,True,None,"Instalacja punktu wod-kan","Water / drain point installation","Установка точки водоснабжения / канализации","WWA 200–250 zł","muratordom","od 230 zł",None,""),
 (94,"zlota-raczka","godz",120,False,None,"Drobne naprawy domowe – rozliczenie godzinowe","Small home repairs – hourly","Мелкий ремонт по дому – почасово","—","—","120 zł/godz.","120 zł / godz.","różne drobne rzeczy, mąż na godzinę"),
 (95,"zlota-raczka","usluga",120,True,None,"Demontaż i montaż wyposażenia","Removing & installing fittings","Демонтаж и монтаж оборудования","—","—","od 120 zł","od 120 zł",""),
 (96,"zlota-raczka","usluga",60,True,{"pl":"+ koszt części","en":"+ cost of parts","ru":"+ стоимость деталей"},"Zakup części z dojazdem do sklepu","Buying parts incl. trip to the shop","Покупка деталей с поездкой в магазин","—","—","od 60 zł + koszt części","od 60 zł + koszt części",""),
 (97,"zlota-raczka","szt",120,True,None,"Montaż półki","Shelf mounting","Монтаж полки","50–120 zł","cenauslug.pl, kb.pl","od 120 zł","od 120 zł","powiesić półkę"),
 (98,"zlota-raczka","szt",150,True,None,"Montaż karnisza","Curtain rail mounting","Монтаж карниза","80–150 zł; WWA do 165 zł","cenauslug.pl","od 150 zł","od 150 zł",""),
 (99,"zlota-raczka","szt",100,True,None,"Wieszanie obrazów i luster","Hanging pictures & mirrors","Вешаем картины и зеркала","50–120 zł; WWA do 160 zł","cenauslug.pl","od 100 zł","od 100 zł","lustro, obraz"),
 (100,"zlota-raczka","szt",180,True,None,"Montaż uchwytu TV","TV bracket mounting","Монтаж кронштейна для ТВ","100–250 zł","cenauslug.pl","od 180 zł","od 180 zł",""),
 (101,"zlota-raczka","szt",200,True,None,"Montaż telewizora na ścianie","Wall-mounting a TV","Повесить телевизор на стену","100–250 zł","cenauslug.pl","od 200 zł","od 200 zł","powiesić telewizor"),
 (102,"zlota-raczka","usluga",250,True,None,"Ukrycie przewodów TV w ścianie","Hiding TV cables in the wall","Спрятать провода ТВ в стену","—","Propozycja","od 250 zł",None,""),
 (103,"zlota-raczka","szt",150,True,None,"Montaż szafki ściennej","Wall cabinet mounting","Монтаж навесного шкафчика","80–150 zł","cenauslug.pl","od 150 zł","od 150 zł",""),
 (104,"zlota-raczka","usluga",100,True,None,"Montaż uchwytów i wieszaków","Mounting holders & hooks","Монтаж держателей и крючков","—","—","od 100 zł","od 100 zł",""),
 (105,"zlota-raczka","szt",130,False,None,"Wymiana klamki drzwiowej","Door handle replacement","Замена дверной ручки","—","—","130 zł","130 zł",""),
 (106,"zlota-raczka","szt",140,True,None,"Regulacja drzwi wewnętrznych","Interior door adjustment","Регулировка межкомнатной двери","—","—","od 140 zł","od 140 zł","drzwi się nie domykają, ociera"),
 (107,"zlota-raczka","szt",180,True,None,"Wymiana zamka lub wkładki","Lock / cylinder replacement","Замена замка или личинки","—","—","od 180 zł","od 180 zł","zamek, wkładka"),
 (108,"zlota-raczka","szt",180,True,None,"Składanie małych mebli","Assembling small furniture","Сборка небольшой мебели","20–40% wartości mebla lub stawka godzinowa","cenauslug.pl","od 180 zł","od 180 zł","ikea, skręcanie mebli"),
 (109,"zlota-raczka","punkt",90,True,None,"Czyszczenie filtrów wentylacji / klimatyzacji","Cleaning ventilation / AC filters","Чистка фильтров вентиляции / кондиционера","—","—","od 90 zł/punkt","od 90 zł/punkt",""),
 # test (not in owner's list) — volume units to test the logic
 (901,"malowanie","m2",18,True,None,"Malowanie ścian i sufitów (2 warstwy)","Painting walls & ceilings (2 coats)","Покраска стен и потолков (2 слоя)","—","TEST","—",None,"pomalować pokój, malowanie mieszkania, покрасить стены"),
 (902,"malowanie","m2",6,True,None,"Gruntowanie ścian","Priming walls","Грунтовка стен","—","TEST","—",None,""),
 (903,"malowanie","m2",30,True,None,"Szpachlowanie / gładź","Skim coating / plastering","Шпаклёвка / финишная шпаклёвка","—","TEST","—",None,""),
 (904,"malowanie","szt",150,True,None,"Malowanie drzwi (1 skrzydło)","Painting a door (1 leaf)","Покраска двери (1 полотно)","—","TEST","—",None,""),
 (905,"plytki-panele","m2",110,True,None,"Układanie płytek ściennych / podłogowych","Laying wall / floor tiles","Укладка плитки на стену / пол","—","TEST","—",None,"glazura, kafelki, плитка"),
 (906,"plytki-panele","m2",25,True,None,"Fugowanie płytek","Tile grouting","Затирка швов","—","TEST","—",None,""),
 (907,"plytki-panele","m2",35,True,None,"Układanie paneli podłogowych","Laying laminate flooring","Укладка ламината","—","TEST","—",None,"panele, ламинат"),
 (908,"plytki-panele","mb",20,True,None,"Montaż listew przypodłogowych","Skirting board installation","Монтаж плинтусов","—","TEST","—",None,""),
 (909,"naprawa-agd","usluga",150,True,None,"Diagnoza pralki / zmywarki","Washing machine / dishwasher diagnosis","Диагностика стиральной / посудомоечной машины","—","TEST","—",None,"pralka nie wiruje, nie odpompowuje"),
 (910,"naprawa-agd","szt",250,True,{"pl":"+ koszt części","en":"+ cost of parts","ru":"+ стоимость деталей"},"Wymiana pompy w pralce","Washing machine pump replacement","Замена насоса стиральной машины","—","TEST","—",None,""),
]

WARSAW = ["Bemowo","Białołęka","Bielany","Mokotów","Ochota","Praga-Południe","Praga-Północ","Rembertów","Śródmieście","Targówek","Ursus","Ursynów","Wawer","Wesoła","Wilanów","Włochy","Wola","Żoliborz"]
SUBURBS = ["Piaseczno","Pruszków","Marki","Ząbki","Łomianki","Józefów","Konstancin-Jeziorna","Legionowo","Otwock","Kobyłka","Raszyn","Michałowice","Ożarów Mazowiecki","Sulejówek","Piastów","Lesznowola","Jabłonna","Wołomin"]

def slug(s):
    tr = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")
    return "-".join(s.translate(tr).lower().replace("-", " ").split())

def q(v):
    if v is None: return "null"
    if isinstance(v, bool): return "true" if v else "false"
    if isinstance(v, (int, float)): return str(v)
    if isinstance(v, (dict, list)): return "'" + json.dumps(v, ensure_ascii=False).replace("'", "''") + "'::jsonb"
    return "'" + str(v).replace("'", "''") + "'"

out = ["-- generated by supabase/seed/catalog.py — owner's price list (draft v2, 2026-12-07)", "begin;"]
for i, (sl, trade, icon, pl, en, ru, test) in enumerate(CATS):
    out.append(f"insert into public.service_categories (slug, trade, icon, name, sort, is_test) values ({q(sl)}, {q(trade)}, {q(icon)}, {q({'pl':pl,'en':en,'ru':ru})}, {i*10}, {q(test)}) "
               f"on conflict (slug) do update set trade=excluded.trade, icon=excluded.icon, name=excluded.name, sort=excluded.sort, is_test=excluded.is_test;")
for (code, cat, unit, price, frm, extra, pl, en, ru, market, src, rec, owner, kw) in S:
    test = code >= 900
    out.append(
      "insert into public.services (code, category_id, unit, price_min, price_from, extra_note, name, market_price, source, recommendation, owner_price, confirmed, keywords, sort, is_test) "
      f"values ({code}, (select id from public.service_categories where slug={q(cat)}), {q(unit)}, {q(price)}, {q(frm)}, {q(extra or {})}, {q({'pl':pl,'en':en,'ru':ru})}, "
      f"{q(market)}, {q(src)}, {q(rec)}, {q(owner)}, {q(owner is not None)}, {q(kw)}, {code}, {q(test)}) "
      "on conflict (code) do update set category_id=excluded.category_id, unit=excluded.unit, price_min=excluded.price_min, price_from=excluded.price_from, extra_note=excluded.extra_note, name=excluded.name, "
      "market_price=excluded.market_price, source=excluded.source, recommendation=excluded.recommendation, owner_price=excluded.owner_price, confirmed=excluded.confirmed, keywords=excluded.keywords, is_test=excluded.is_test;")
out.append("insert into public.cities (slug, name, kind, sort) values ('warszawa','Warszawa','city',0) on conflict (slug) do nothing;")
for i, d in enumerate(WARSAW):
    out.append(f"insert into public.districts (city_id, slug, name, sort) values ((select id from public.cities where slug='warszawa'), {q(slug(d))}, {q(d)}, {i}) on conflict do nothing;")
for i, c in enumerate(SUBURBS):
    out.append(f"insert into public.cities (slug, name, kind, sort) values ({q(slug(c))}, {q(c)}, 'suburb', {i+1}) on conflict (slug) do nothing;")
out.append("commit;")
print("\n".join(out))
