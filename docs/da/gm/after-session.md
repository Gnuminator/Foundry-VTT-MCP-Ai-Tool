---
source: gm/after-session.md
sourceHash: c48b5b6e7e1f
title: Efter hver session
description: En kort tjekliste til GM'en, når en spilsession er slut.
---

# Efter hver session

Gør det lige efter, at spillerne er gået, mens Foundry og dashboardet stadig er åbne. Hvert punkt
er én handling.

## Luk sessionen

- [ ] Gennemgå **Recent Changes** i dashboardet. Hvis en ændring ikke skal blive, så klik på dens
      **Undo** (GM Actions skal være slået til for det, så gør det før næste punkt).
- [ ] Klik på **End session** i dashboardets header. Der skulle nu stå "No session". Det slår også
      det fra, som **Turn on for tonight** slog til, og **GM Actions**. Hvis administratoren har sat
      Discord-opslaget op, lægger botten linket til spillersiden i sin kanal inden for et par minutter.
- [ ] Hvis dashboardets header stadig siger **GM Actions on**, så klik på **End session** (det slår GM Actions fra).
- [ ] I Tarokka-skuffen (🃏 **Tarokka**, under **Advanced ▾**): fjern fluebenet ved **Show cards**, hvis det er sat.
- [ ] Hvis du optog aftenen, så skriv `/record stop` i Discords tekstkanal. Skriv `/record status`
      for at se, at den er stoppet. (`/record` kræver rollen **Manage Server** i Discord; siger
      Discord, at du ikke må bruge den, så spørg den, der kører værktøjet.)

> **Usikker? Spørg Claude.** Spørg GM coach: "Hvad gør End session, og hvordan fortryder jeg en ændring fra i aften, som jeg ikke vil beholde?" ([sådan tilføjer du GM coach](gm-coach.md))

## Slå funktioner fra

- [ ] I Foundry: fanen Settings (tandhjulet), **Game Settings**, kategorien **Foundry AI Tool**. Slå
      de "AI Tool: … (writes)"-funktioner fra, du ikke har brug for før næste gang. Klik på **Save
      Changes**. Undo virker stadig, selv om en funktion er slået fra.

## Recap og noter

- [ ] I Claude Desktop: kør prompten `session-recap` (`audience` gm) for din egen opsummering.
- [ ] Hvis du deler en recap med spillerne, så kør `session-recap` med `audience` players, og læs
      den igennem, før du sender den videre.
- [ ] Hvis aftenen blev optaget på Discord, kommer noterne og et udkast til spillernes recap fra
      optagelsen, ikke fra prompten `session-recap`. Læs dem under **Session notes** i After-visningen
      ([Session notes (After)](dashboard-panels.md#session-notes-after)), før du godkender dem. Hele vejen, også hvordan recap'en når
      frem til spillerne, står i [Efter en session: noterne](after-session-notes.md).
- [ ] Åbn denne sessions note i Obsidian (`Campaigns/<world id>/AI Tool/Sessions/`), og tjek, at den
      har aftenens begivenheder og statistik.
- [ ] Skriv dine egne noter i dine egne filer (for eksempel i `Campaigns/<world id>/Prep/`), ikke i
      de noter, værktøjet har lavet. En genereret note, du redigerer, holder op med at opdatere sig.

> **Usikker? Spørg Claude.** Spørg GM coach: "Hvordan får jeg en recap af aftenens session til mig selv og en, jeg kan dele med spillerne?"

## Spillernes egne vaults (valgfrit)

Hver spiller kan have sin egen Obsidian-vault, som kun rummer det, vedkommende må se: de handouts, du
har vist dem, deres egen karakter og den offentlige play log. Dashboardet holder én mappe pr. spiller
opdateret (cirka hvert minut) og omskriver kun en mappe, når der er ændret noget i den. Ændringer,
der laves inde i en spillers mappe, går tabt ved næste opdatering.

- Sæt `FOUNDRY_AI_PLAYER_VAULTS_DIR` til en mappe, før du starter dashboardet, for at slå det til.
  Hver spiller får `<folder>/<player name>/`. Uden den bliver der ikke skrevet noget.
- Hvis du vil give spillerne en recap, så vis den som et handout med "Recap" i titlen. Den havner i
  vaultens mappe `Recaps/`, og spillersiden viser den som "Last recap". Selve journalen med
  session notes kommer aldrig ind i en spillers vault.
- At dele mapperne med spillerne følger med opsætningen på Orange Pi (en delt mappe, der kun kan
  sende, til hver spiller). Indtil da bliver mapperne på den computer, der kører dashboardet.

> **Usikker? Spørg Claude.** Spørg GM coach: "Hvad er en spillervault, og hvad kan mine spillere se i den?"

## Før du lukker ned

- [ ] Forlad Foundry (fanen Settings, **Log Out**), eller luk Foundry-fanen.
- [ ] Luk dashboardfanen. Dashboardet og bridgen kører videre på Pi'en; der er intet at stoppe.
- [ ] Afslut Claude Desktop, hvis du er færdig.

(På bygge-personens egen PC kører dashboardet i et terminalvindue: tryk Ctrl+C dér.)

## Tag backup efter sessionen

Pi'en kopierer selv det hele om natten, så indtil da ligger aftenens spil kun på én disk. Det her
tager nogle minutter og kræver et login på Pi'en (SSH), så GM'en gør det ikke: giv besked til den,
der kører værktøjet, når sessionen er slut. Vedkommende gør det fra den PC, der har backupperne.

**Gik noget i stykker under spillet** (en world, der ikke vil åbne, ting, der er væk)? Sig det til
den, der kører værktøjet, og spring dette trin over: der gendannes først. En backup nu ville gemme
den ødelagte world som den nyeste kopi.

- [ ] Tjek, at alle har forladt Foundry, også du. Backuppen venter, så længe nogen er online.
- [ ] Start Pi'ens backup. Foundry stopper i et minut eller to og starter igen, og kommandoen slutter,
      når backuppen er færdig:

      ssh foundry-pi systemctl start foundry-backup.service

      Er den ikke færdig efter nogle minutter, er nogen måske stadig online. Så venter kommandoen i op
      til 3 timer uden at skrive noget, og Ctrl+C på din PC afbryder ikke backuppen. Sådan afbryder du
      den:

      ssh foundry-pi systemctl stop foundry-backup.service

- [ ] Kopiér den til PC'en (PowerShell):

      Start-ScheduledTask -TaskName 'Foundry Pi restic copy'

- [ ] Tjek efter nogle minutter, at kopien er kommet. Linjen skal ende med `newest snapshot` og et
      tidspunkt fra i aften:

      Get-Content E:\PiBackup\restic-last-success.txt

## Hvis en spiller beder om at få sine data fjernet

Én kommando fjerner en spillers data fra bridge-vaulten: hvert terningslag, hver ændring og hver
chatbesked under vedkommendes Foundry-brugernavn samt dashboardets brugsdata. Det er med
vilje ikke et AI-værktøj: Claude kan ikke slette nogens data.

Du kører den ikke selv: giv anmodningen videre til den, der satte værktøjet op. Der skal bruges en
terminal på den maskine, der kører bridgen (Orange Pi, når spillet er hostet dér). Til dem:

1. Stop bridgen (bridgen skriver de her logs, så længe den kører). På en PC: afslut Claude Desktop;
   kommandoen afviser, indtil bridgen er stoppet. På Pi'en er bridgen en container: stop den med
   `docker stop foundry-ai-tool-pi-bridge-1` og start den igen efter trin 4 med
   `docker start foundry-ai-tool-pi-bridge-1`. Kommandoen kan ikke se en container og afviser derfor
   ikke selv der: stop bridgen først.
2. Åbn en terminal i værktøjets mappe. Find world id med `npm run vault -- worlds`.
3. Se, hvad der ville blive fjernet, uden at ændre noget:
   `npm run vault -- forget-user <world id> <user name> --dry-run`
4. Fjern det: samme kommando uden `--dry-run`. Hvis du kun vil fjerne den chat, vedkommende skrev,
   og beholde terningslagene i statistikken, så tilføj `--chat-only`.
5. Obsidian-noterne indhenter det selv: når bridgen skriver GM-vaulten (altid på Pi'en), renderer
   den dem igen næste gang der sker noget i worlden. Kør `npm run obsidian -- export` for at
   genopbygge dem med det samme, eller hvis bridgen ikke skriver en vault. Noter, der ikke længere
   bliver lavet, flyttes til Obsidians mappe `.trash`; tøm den. En note, du har redigeret i hånden,
   bliver som den er: tjek den.

Brugernavnet er Foundry-brugernavnet, ikke karakterens navn (`Player`, ikke `Test Hero`); Foundry
user id virker også. Det, Claude allerede har læst, da du spurgte den om noget, er sendt til
Anthropic og kan ikke trækkes tilbage.

Næste gang: [før hver session](before-session.md).
