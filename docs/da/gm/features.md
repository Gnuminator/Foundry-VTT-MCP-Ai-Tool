---
source: gm/features.md
sourceHash: ae4a7dc58fdb
title: Funktioner og hvornår du slår dem til
description: De funktionsknapper i Foundry AI Tool, du bruger ved bordet, hvad hver af dem gør, og hvornår du skal slå dem til.
---

# Funktioner og hvornår du slår dem til

Værktøjet starter småt. Nogle få funktioner er slået til fra start, resten er slået fra, til du får
brug for dem. Så gør en ny world aldrig mere, end du forventer. Siden her gennemgår dem én for én:
hvad de gør, om de starter slået til, og **hvornår du skal slå dem til**.

De fleste knapper er Foundry-indstillinger: fanen **Settings** (tandhjulet i sidebaren), **Game
Settings**, kategorien **Foundry AI Tool**. Sæt eller fjern flueben, og tryk **Save Changes**. De
stopper dashboardets ændringer lige så vel som Claudes.

"AI Tool" kan betyde tre ting, så her er forskellen. **Modulet** er tilføjelsen inde i Foundry
(Module Management viser det som **Foundry AI Tool**). Alle knapperne på siden her er indstillinger
i det, og næsten alle hedder "AI Tool: ...". **Dashboardet**
er websiden ved siden af Foundry, som du åbner i en anden fane. **GM-vinduerne** er små vinduer inde
i Foundry. De har deres egen knap, "AI Tool: GM windows", som er slået til som standard (se
[GM-vinduerne](gm-windows.md)). Modulets knapper ligger alle samme sted: scroll til overskriften
**Foundry AI Tool** i Game Settings.

**Turn on for tonight** (Pre-flight-panelet i dashboardets Before-visning) slår med ét klik til,
hvad en aften ved bordet kræver: AI Tool: Allow Write Operations, Handouts, Live play, Party, Tarokka og
GM Actions. **End session** slår det fra igen, som den slog til. Se
[Turn on for tonight](dashboard.md#turn-on-for-tonight).

## AI Tool: Allow Write Operations

- **Hvad den gør:** værktøjets hovedkontakt. Er den slået fra, kan værktøjet kun læse: intet ændrer
  sig i Foundry, hverken fra Claude eller fra dashboardet, og der er ingen Undo.
- **Starter:** slået til.
- **Slå den fra, når:** værktøjet kun skal kigge med, for eksempel mens du viser en ny spiller
  rundt. Turn on for tonight slår den til igen.

## Live play

- **Hvad den gør:** damage, healing, temporary hit points, conditions og resources (spell slots,
  klasseressourcer, brug af items) på en eller flere skabninger, regnet ud af dnd5e med resistances.
  Dertil at flytte, ændre eller slette tokens og at klæde en scene på (area templates, mørke og lys,
  map notes, loot til en karakter). Fra dashboardets Combat order strip eller ved at bede Claude.
  Hver ændring kan fortrydes i Recent Changes.
- **Starter:** slået til. Indstillingen "AI Tool: Live play (writes)".
- **Slå den til, når:** den er det allerede. Lad den stå.
- **Mere:** [Combat Tracker](dashboard.md#combat-tracker).

## Live play without confirming

- **Hvad den gør:** damage, healing, conditions og resources, som **Claude** laver en plan for,
  bliver udført med det samme, uden confirm-vinduet. Hver af dem viser stadig en Undo og står i
  Recent Changes. Dashboardets egne knapper ændrer den ikke: Condition viser altid confirm-vinduet,
  og Damage / Heal udfører med det samme fra sin lille formular, med Undo.
- **Starter:** slået fra. Indstillingen "AI Tool: Live play, apply without confirming".
- **Slå den til, når:** du lader Claude klare damage i lange combats, og det bliver trættende at
  bekræfte hvert roll. Lad den stå fra, mens du stadig lærer, hvad Claude gør.
- **Mere:** [Asking Claude](asking-claude.md#funktionskontakter).

> **Usikker? Spørg Claude.** Spørg GM coach: "Skal jeg lade Claude give damage uden at spørge mig først?" ([sådan tilføjer du GM coach](gm-coach.md))

## Handouts

- **Hvad den gør:** viser eller skjuler journal-sider for spillerne, sætter sider i kø, så de kan
  vises én efter én, og viser, hvem der har set hver af dem.
- **Starter:** slået fra. Indstillingen "AI Tool: Handouts (writes)". Turn on for tonight slår den
  til.
- **Slå den til, når:** før den første session med et handout (et brev, et kort, et billede).
- **Mere:** [The handout drawer](dashboard.md#handout-skuffen--handouts).

## Party

- **Hvad den gør:** party-panelet: partiets rejsetempo, at placere partiets tokens på den scene, du
  kigger på, at tilføje partiet til combat og en rest-forespørgsel, som hver spiller kan svare på
  fra sin egen karakter.
- **Starter:** slået fra. Indstillingen "AI Tool: Party (writes)". Turn on for tonight slår den til.
- **Slå den til, når:** partiet rejser eller hviler for første gang. Det primære party (en
  Group-actor) bliver lavet og fyldt med spillerkaraktererne af sig selv.
- **Mere:** [The party drawer](dashboard.md#party-skuffen--party).

## Who would notice

- **Hvad den gør:** tilføjer en række til party-skuffen. Skriv en DC, og hver karakter får en chip
  for passive Perception, Investigation og Insight, med et flueben eller et kryds. Den læser kun:
  intet bliver rullet, og spillerne ser det aldrig.
- **Starter:** slået fra. Indstillingen "AI Tool: Who would notice". Den er ikke med i Turn on for
  tonight.
- **Slå den til, når:** du vil vide, hvem der opdager noget skjult, uden at bede om roll.
- **Mere:** [The party drawer](dashboard.md#party-skuffen--party).

## Tarokka

- **Hvad den gør:** gemmer en kortlægning, kobler kort til journals og udgiver afsløringssider til
  spillerne.
- **Starter:** slået fra. Indstillingen "AI Tool: Tarokka (writes)". Turn on for tonight slår den
  til.
- **Slå den til, når:** før den første kortlægning.
- **Ved bordet:** i Foundry har **AI Tool** i værktøjslinjen til venstre en knap, **Tarokka table**
  (kun GM). **Place** lægger det næste kort med bagsiden opad, **Flip** vender et kort, **Show to
  players** åbner bordet på alle spilleres skærm, **Stop showing** lukker det. Spillerne ser
  bagsiden af de kort, du har lagt, og forsiden af dem, du har vendt. Intet andet (ingen positionsnavne,
  ingen noter). **Picture** giver et kort et billede fra worldens filer. At vende et kort er en
  afsløring: det kræver, at denne knap er slået til, og det markerer også kortet som afsløret i
  skuffen og lægger en side til spillerne i afsløringsjournalen. Bordet kræver, at kortlægningen
  findes først (lagt eller valgt i skuffen, eller af Claude), og at bridgen er forbundet.
- **At vende kortet som en ceremoni:** skriv din egen linje til kortet i Flip-boksen. Når du trykker
  **Flip**, mens bordet vises for spillerne (**Show to players** er slået til), bliver alle skærme
  mørke, kortet vender langsomt med en blød klokketone, og din linje toner frem under det. Det
  varer cirka 11 sekunder og toner så ud igen (et klik eller Escape lukker det før).
  Kortlægningen bliver stående på spillernes bord og på spillersiden med din linje under kortet;
  dit eget bordvindue viser kortene, men ikke linjen. Vises bordet ikke, er flip kun en afsløring
  uden ceremoni. Et kort, der afsløres fra skuffen eller af Claude, mens bordet vises, spiller også
  ceremonien, men uden linje. Du kan vælge din egen lydfil i modulets indstillinger (Tarokka card
  flip sound). En browser er stille, til siden har fået et klik eller et tastetryk, så klik et
  vilkårligt sted i Foundry, når du er kommet ind.
- **Papir som reserve:** hvis skærmene ikke bliver mørke, eller kortet ikke vender (langsom
  forbindelse, en spiller der kom for sent), er intet tabt. Kortet er stadig vendt og står på
  spillersiden. Læs bare din linje højt og sig "vend kortet", som med et rigtigt sæt kort.
- **Mere:** [The Tarokka drawer](dashboard.md#tarokka-skuffen--tarokka).

> **Usikker? Spørg Claude.** Spørg GM coach: "Hvordan kører jeg Tarokka-læsningen, så spillerne ser hvert kort, når jeg vil?"

## Ownership

- **Hvad den gør:** ændrer, hvilke spillere der ejer en actor eller kan se den.
- **Starter:** slået til. Indstillingen "AI Tool: Ownership (writes)".
- **Slå den til, når:** den er det allerede. Du bruger den, når en spiller får en ny karakter, en
  familiar eller en hireling.
- **Mere:** [When a character dies](death-and-new-characters.md).

## Obsidian mirror

- **Hvad den gør:** lader værktøjet ændre, hvilke Foundry-dokumenter det spejler ind i din
  Obsidian-vault (spejlindstillingerne). Session notes og statistik bliver skrevet uanset.
- **Starter:** slået fra. Indstillingen "AI Tool: Obsidian mirror (writes)".
- **Slå den til, når:** du vil have actors, scenes eller journals fra Foundry som noter i Obsidian,
  og beder Claude sætte det op.
- **Mere:** [Open in Obsidian](dashboard.md#open-in-obsidian-).

## Obsidian import

- **Hvad den gør:** laver en quest-note fra din `Prep`-mappe i Obsidian om til en quest-journal kun
  for GM i Foundry, når du har bekræftet planen. Noten skal have `type: quest-prep` og et tomt
  `fvtt_uuid`. Dens stakes og tekst bliver kopieret. Egenskaberne `secret` og `ai_context` bliver
  aldrig kopieret, og en note med `ai_context: false` bliver afvist (en journal i Foundry holdes
  ikke væk fra Claude). Journalen er kun for GM, til du afslører den, og **Undo** i Recent Changes
  fjerner den. Den samme note kan ikke importeres igen, før du har fortrudt den første import eller
  slettet journalen.
- **Starter:** slået fra. Indstillingen "AI Tool: Obsidian import (writes)".
- **Slå den til, når:** du har skrevet en quest i Obsidian og vil have den over i Foundry. Kør
  "Import this quest prep note into Foundry" i Obsidian, og bekræft planen i dashboardet.
- **Mere:** [Open in Obsidian](dashboard.md#open-in-obsidian-).

## Session notes

- **Hvad den gør:** efter en optaget session skriver værktøjet noterne (en Recap til spillerne, et
  GM-resumé og scenerne) og **lægger dem ind i Foundry af sig selv, uden at spørge**: en journal
  kun for GM i mappen "Session notes", med ét indlæg pr. session (navngivet med dato og titel). Ændringen står i Recent Changes med
  **Undo**. Recappen havner også i Handouts-køen, så spillerne først ser den, når du afslører den.
  Dashboardets **After**-visning viser, hvor noterne er, med **Read**, **Approve without
  revealing** og **Undo**.
- **Starter:** slået fra. Indstillingen "AI Tool: Session notes (writes)". Turn on for tonight slår
  den ikke til, fordi noterne kommer efter sessionen.
- **Slå den til, når:** du optager dine sessioner og vil have noterne i Foundry uden at gøre
  noget. Mens den er slået fra, venter noterne og kommer ind af sig selv, når du slår den til.
- **Mere:** [Session notes (After)](dashboard.md#session-notes-after).

> **Usikker? Spørg Claude.** Spørg GM coach: "Skal jeg slå automatiske session notes til, og hvordan fortryder jeg dem?"

## Boss prompts

- **Hvad den gør:** i Combat order-stripen vises pips for legendary actions og resistance, en
  påmindelse om lair actions og reaktionsmærker for skabningerne i combaten. Intet ændrer sig i
  Foundry.
- **Starter:** slået fra. En knap i dashboardets Combat Tracker, som huskes i denne browser.
- **Slå den til, når:** før den første bosskamp.
- **Mere:** [Combat Tracker](dashboard.md#combat-tracker).

## Themed dice

- **Hvad den gør:** når modulet **Dice So Nice** er installeret og slået til, passer to terningesæt
  til dashboardets temaer: **AI Tool: The Veil (campaign look)** (røgfarvet gråt-grønt glas med drivende tåge,
  tallene i lampeguld) og **AI Tool: Neutral** (dyb marineblå med blå-hvide tal). Kun de 3D-terningers
  udseende ændrer sig. Roll og play log forbliver de samme.
- **Starter:** sættene findes, så snart Dice So Nice gør, men ingen bruger dem, før de vælger dem.
- **Slå den til, når:** før session 1. Åbn **Game Settings**, kategorien **Dice So Nice!**, klik på
  **3D Dice Settings**, bliv på fanen **Appearance**, vælg **AI Tool: The Veil (campaign look)** (eller **AI Tool:
  Neutral**) i listen **Theme** og klik på **Save**. Dice So Nice har ingen standard for hele
  bordet (vinduet **Configure Dice Roles** sætter kun udseendet for skadestyper som Fire), så hver
  spiller vælger sine egne terninger på samme måde.
- **Mere:** [tjeklisten før sessionen](before-session.md#slå-til-hvad-aftenen-kræver).

## GM windows

- **Hvad den gør:** tilføjer knapperne Combat, Fight here, Party, Session, Scene og Loot til AI
  Tool-gruppen i scene controls (kun GM) og en Fight here-knap på hvert token. Hver åbner et lille vindue ved siden af kortet, så du kan køre en scene
  fra én skærm uden dashboard-fanen. Combat-knapperne til turn og Session-knapperne start og slut
  ændrer spillet, og Party-vinduet har roll-knapper, der beder dine spillere om et roll. Intet her
  spørger Claude.
- **Starter:** slået til (en world, hvor indstillingerne er gemt tidligere, kan have den slået
  fra). Indstillingen "AI Tool: GM windows".
- **Slå den fra, når:** du ikke vil have de ekstra knapper i scene controls.
- **Mere:** [GM-vinduerne](gm-windows.md).

## GM Actions

- **Hvad den gør:** dashboardets egen knap til at ændre spillet fra dashboardet. Den stopper ikke
  Claude.
- **Starter:** slået fra hver gang dashboardet starter. Turn on for tonight slår den til, End
  session slår den fra.
- **Slå den til, når:** du handler fra dashboardet. Turn on for tonight gør det for dig.
- **Mere:** [GM Actions](dashboard.md#gm-actions-on).

## De andre knapper

De ligger i samme kategori i Game Settings. En ændring, de tillader, bliver først udført, når du har
bekræftet en plan, og den står i Recent Changes med Undo. Fire skiller sig ud: Campaign pages-knappen,
der udfører tilføjelser af sig selv, springer bekræftelsen over, Combat mood skifter scenen af sig
selv uden at spørge, en spiller skifter sit eget portræt uden din bekræftelse, og Rules check ændrer
intet.
[Asking Claude](asking-claude.md#funktionskontakter) gennemgår dem sammen med de andre.

- **Table viewer** ("AI Tool: Table viewer (writes)"): lader Claude oprette den **Table**-spiller,
  som tv'et ved bordet logger ind som. Starter slået til. Du bruger den én gang, se
  [TV'et ved bordet](tv-table-viewer.md).
- **Player portraits** ("AI Tool: Player portraits (writes)"): lader en spiller skifte billedet på
  sin egen karakter fra spillersiden (**Upload my portrait**). Filen lægges i spillerens egen mappe
  under `assets/players`, og en ekstra ændring opdaterer de tokens, der allerede står på scener,
  når spilleren valgte "Portrait and token". Begge vises i Recent Changes med Undo. Starter slået
  til. Slår du den fra, forsvinder knappen fra spillersiden.
- **Campaign pages** ("AI Tool: Campaign pages (writes)"): lader Claude tilføje til kampagnens
  journals, som kun GM kan se (NPCs, Creatures, Locations, Lore, Threads, Sessions, Table med flere),
  hver ændring med en Undo. Starter slået til. Slå den fra, hvis Claude skal lade de journals være.
- **Campaign pages uden bekræftelse** ("AI Tool: Campaign pages, apply additions without
  confirming"): nye sider og nye tidslinjer, relationer og links, som Claude laver en plan for,
  bliver udført med det samme, markeret som nye, hver med en Undo. Ændringer i eksisterende tekst
  spørger stadig. Starter slået fra. Den gør intet, mens Campaign pages er slået fra. Slå den til,
  når det bliver trættende at bekræfte hver ny linje.
- **Actor images** ("AI Tool: Actor images (writes)"): lader Claude sætte en actors portræt og
  token-billede fra en billedfil i en tilladt mappe på den computer, der kører AI Tool (filen
  kopieres til `assets/ai-art`). Tokens, der allerede står på scener, beholder deres billede.
  Starter slået til. Slå den fra, hvis Claude skal lade billeder være.
- **Token rings** ("AI Tool: Token rings (writes)"): slår den runde dynamic token ring til eller fra,
  på actors' standard-tokens eller på tokens, der allerede står på scener, i portioner. Starter slået
  fra. Slå den til, når du vil have Claude til at sætte dem.
- **Foundry setup** ("AI Tool: Foundry setup (writes)"): lader Claude ændre Foundry-indstillinger,
  slå moduler til eller fra, ændre brugerroller og hvem der må åbne en compendium pack, journal eller
  scene. Den ændrer aldrig passwords, en Gamemaster eller disse knapper. Starter slået fra. Slå den
  til til den ændring, du vil have, og slå den fra igen.
- **Macro forge** ("AI Tool: Macro forge (writes)"): lader Claude skrive en script-macro, som kun du
  kan se og køre. Planen viser hele scriptet, og det må ikke bruge netværket, browserens lager eller
  dynamisk kode. Starter slået fra. Slå den til, når du beder Claude om en macro.
- **Undo for everything** ("AI Tool: Undo for everything"): lader værktøjet fortryde og gentage
  alles ændringer (spillernes, dine og Claudes) fra Changes-listen, én ændring ad gangen eller alt
  siden på det samme. Starter slået til.
- **Scene mood and music** ("AI Tool: Scene mood and music (writes)"): en scenes mørke, lys og
  vejr, gemte mood presets og at starte, stoppe eller skifte playlists. Starter slået fra. Slå den
  til, når du vil have Claude til at sætte stemningen i en scene.
- **Combat mood** ("AI Tool: Combat mood (writes)"): når en kamp starter i den scene, du kigger på,
  skifter scenen af sig selv til sit gemte mood preset med navnet "Combat", og når kampen er slut,
  kommer det tidligere lys og den tidligere musik tilbage. Starter slået fra. Gem presetet først
  (bed Claude gemme det nuværende udseende som "Combat"); en scene uden et sådant preset bliver
  ikke rørt. Hvert skift står i Changes med en Undo. Hvis AI Tool genstartes midt i en kamp, sætter
  kampens afslutning ikke udseendet tilbage: fortryd ændringen "Combat started" i Changes.
- **NPC turn assistant** ("AI Tool: NPC turn assistant (writes)"): flytter et monster på dets turn
  og trækker hit points fra de skabninger, det rammer. Attacks og saves bliver rullet først, hver
  for sig. Starter slået fra. Slå den til, når du vil have Claude til at hjælpe med et monsters turn.
- **Room setup** ("AI Tool: Room setup (writes)"): tilføjer teleport regions og fylder et rum med
  tokens. Starter slået fra. Slå den til, mens du forbereder et kort.
- **Scene restore** ("AI Tool: Scene restore (writes)"): sætter en scenes vægge, lys, tiles og
  tokens tilbage fra en backupkopi af worlden. Starter slået fra. Slå den til, når et kort er
  blevet ødelagt i hånden.
- **Paper sync** ("AI Tool: Paper sync (writes)"): skriver tallene fra et papirark tilbage på en
  karakter efter en aften spillet på papir. XP, level og klasse bliver aldrig ændret. Starter
  slået fra. Slå den til efter en papiraften.
- **Character diaries** ("AI Tool: Character diaries (writes)"): lader Claude lægge en privat
  dagbogsjournal til hver spillers karakter efter en session, kun synlig for den spiller og dig.
  Ét fortryd fjerner alle dagbøger i den plan. Starter slået fra. Slå den til, når du vil have dagbogsudkast efter en
  session.
- **Character creation** ("AI Tool: Character creation (writes)"): lader Claude lave en ny
  spillerkarakter og kopiere items fra packs over på den. Class features lægges på i hånden, fordi
  level-up advancement ikke kører. Starter slået fra. Slå den til, når du bygger karakterer med Claude.
- **Rules check** ("AI Tool: Rules check"): lader Claude sige, om en attack, en spell eller et item
  ser lovligt ud lige nu, og hvorfor. Den læser kun og ændrer intet. Starter slået til. Slå
  den fra, hvis du hellere vil have, at Claude ikke giver sit råd til attacks, spells og token-flytninger.
