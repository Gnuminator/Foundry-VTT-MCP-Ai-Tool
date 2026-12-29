---
source: player/make-a-character.md
sourceHash: 451a29b72d5f
title: Lav din karakter
description: "Trin for trin: lav en level-3 karakter i Foundry med Actor Studio fra 2024 Player's Handbook (byg på level 1, level up to gange), tjek den og gør den til din egen."
---

# Lav din karakter

Her gennemgår du, hvordan du laver en **level-3 karakter** i Foundry, sådan som vi gør det til
session 0: vores kampagne starter på level 3. Builderen laver altid en level-1 karakter, så du
bygger den først (trin 1 til 9) og levler den derefter op to gange til level 3. Det er også her, du
vælger din subclass (trin 10). Første gang tager det cirka en time. Du skal være logget ind først:
se [Kom med i spillet](join.md).

Vi bruger **Actor Studio**, en character builder inde i Foundry. Den stiller de samme spørgsmål som
2024 Player's Handbook, i samme rækkefølge, og udfylder dit character sheet for dig. Du kan ikke
ødelægge noget: går det galt, sletter GM'en karakteren, og du starter forfra.

Tjekket på Foundry 14.370, D&D 5e system 6.1.1, Actor Studio 2.10.5 (vores build, 2.10.5-aitool.13) og 2024 Player's Handbook-modulet
3.0.0 (21. november 2026). Skærmbillederne er fra ældre builds og kan afvige lidt.

## Før du starter

Spørg din GM, eller læs beskeden om session 0, om:

- **Hvordan du får dine ability scores.** Vores bord bruger to metoder: standard array (15, 14,
  13, 12, 10, 8) og point buy. Terningkast og at skrive sine egne tal er slået fra, så builderen tilbyder
  kun de to. Vælg den, du vil; standard array er den hurtigste.
- **Hvilke muligheder der er tilladt.** Som regel alt i 2024 Player's Handbook, og det holder vores
  bord sig til. Nogle borde tilføjer eller fjerner species, backgrounds eller classes.
- **Om der er noget særligt ved kampagnen.** Nogle kampagner foreslår backgrounds eller ideer til
  karakterer.
- **At level up er slået til for dig.** Det gør GM'en (se trin 10). Kan du ikke finde knappen
  **Level Up**, når du når dertil, så spørg GM'en.

Hav en grov idé om din class, species og background. Du behøver ikke kunne reglerne udenad: hvert valg
i builderen viser sin beskrivelse.

To små ting, der sparer dig besvær:

- **Genindlæs siden (F5), hvis GM'en har ændret builderens indstillinger, mens du havde den åben.**
  Builderen læser dem kun, når siden indlæses.
- **Et trin kan vise et tomt panel i omkring 5 sekunder**, efter du har klikket **Complete**. Der er
  ikke noget galt. Vent på, at næste trin dukker op, og klik ikke igen.

> **Usikker? Spørg Claude.** Spørg D&D-hjælperen: "Jeg er ny i D&D. Hvilken slags karakter passer til den måde, jeg gerne vil spille på?"

## 1. Åbn Actor Studio

1. I sidebaren til højre klikker du på fanen **Actors** (ikonet med personen).
2. Øverst i den fane klikker du på knappen **Actor Studio** (dens logo, under **Create Actor**).

![Actor Studio logo-knappen under Create Actor](../../images/guides/studio-button.png)

Første gang du logger ind, åbner Foundrys **User Configuration** måske af sig selv. Luk den: Actor
Studio gør din nye karakter til din, når du klikker Create Character (se
[trin 11](#11-gør-den-til-din-karakter)). Der er intet velkomstvindue fra Actor Studio at tage dig
af.

Builder-vinduet har fanerne **Abilities**, **Species**, **Background** og **Class**, en boks
**Character Name** nederst og en bar, der viser, hvor langt du er.

> Får du beskeden "User requires the 'Create New Actors' permission", så sig det til GM'en.
> Spillere kan ikke lave karakterer, før GM'en sætter flueben ved **Create Actors** for rollen Player
> (GM'ens side "Prepare session 0" dækker det).

## 2. Abilities

1. Ser du en liste **Ability Generation Method**, så åbn den og vælg den metode, din GM har valgt.
   Har GM'en kun slået én metode til, er der ingen liste: fanen viser bare den metode.
2. Læg dine bedste scores der, hvor din class har brug for dem. Med standard array bruger du de små
   pile ved hver score til at bytte den med naboen. En wizard vil for eksempel have den højeste score
   i Intelligence, en fighter i Strength eller Dexterity.

Læg ikke noget til for din background endnu: det spørger builderen om senere.

![Fanen Abilities med standard array, Intelligence højest for en wizard](../../images/guides/studio-abilities.png)

## 3. Species

Åbn listen **Species** og vælg en. Beskrivelsen og dens traits vises nedenunder.

![Fanen Species med "Elf, High" valgt; beskrivelsen vises under listen](../../images/guides/studio-species.png)

Nogle species står der flere gange, én post per lineage: Elf (Drow, High, Wood), Gnome (Forest,
Rock) og Tiefling (Abyssal, Chthonic, Infernal). Listen viser lineage efter navnet, for eksempel
"Elf, High". Vælg den, du vil have.

## 4. Background

Åbn listen **Background** og vælg en. Boksen viser, hvad den giver dig: hvilke ability scores den kan
hæve, en feat, to skills, et tool og startudstyr.

**Notér de to skills, din background giver.** Din species lader dig måske vælge en skill senere (en
elf gør), og vælger du en, du allerede har, mister du en proficiency, se
[trin 7](#7-advancements-svar-på-hvert-trin).

## 5. Class

Åbn listen **Class** og vælg en. Siden viser classens main ability, hit points, saving throws, de
skills du kan vælge imellem og startudstyret. I 2024-reglerne vælger du subclass på level 3, altså
ikke nu: du vælger den, når du levler op i
[trin 10](#10-level-up-til-level-3-og-tjek-så-dit-sheet).

## 6. Navn og opret

1. **Erstat navnet i Character Name** nederst. Det starter med dit eget spillernavn, og baren
   tjekker ikke navnet: den når 100 %, når du har valgt en class, så det er let at klikke lige igennem.
   Glemmer du det, ender din karakter med at hedde det samme som dig.
2. Klik **Create Character**.

![Bunden af builderen: Character Name viser stadig spillernavnet (skærmbillede fra en ældre build)](../../images/guides/studio-name.png)

Din karakter findes nu (du kan se den i fanen Actors), og builderen går videre til fanen
**Advancements**. Indtil her kunne du ændre alt frit. Herfra gælder det: har du valgt forkert,
så gør dig færdig alligevel og sig det til GM'en.

## 7. Advancements: svar på hvert trin

Builderen gennemgår, hvad din species, background og class giver dig, ét trin ad gangen
("Step 2 of 3"; antallet af trin afhænger af dine valg). Nogle trin fortæller dig bare, hvad du
får: klik **Next**. Andre beder dig vælge. Efter **Complete** kan et trin vise et tomt panel i
omkring 5 sekunder: vent på det næste.

**Vælg alt, hvad et trin beder om, før du klikker Next.** Knappen Next virker, selv når du ikke har valgt
noget, og så mangler din karakter bare det valg. Kig efter tekst som "Select 1 more Skill
Proficiency": den skal være væk, før du klikker Next. **Previous** går et trin tilbage.

![Et Advancements-trin, der stadig siger Select 1 more Skill Proficiency](../../images/guides/studio-advancement.png)

De trin, du kommer til at se, nogenlunde i denne rækkefølge:

- **Species traits:** for eksempel en skill at vælge (en elf vælger Insight, Perception eller
  Survival) og en spellcasting ability til species-magi. **Vælg en skill, som din background ikke
  allerede giver dig.** Species-trinnene kommer først, og backgroundens faste skills tilbydes ikke
  igen bagefter, så en skill, du vælger to gange, går stille tabt, og du ender med én skill for lidt.
- **Size:** trinnet kan stå på **Small**, selv for en species, der er Medium (en human, for
  eksempel). Åbn listen og vælg **Medium**, medmindre din species virkelig er small.
- **Valg med en tæller**, som Divine Order for en cleric: trinnet viser **Chosen 0 of 1**.
  Vent, til der står **Chosen 1 of 1** (eller hvad det andet tal nu er). Klikker du Next eller
  Complete for tidligt, siger en boks **Choices still open**: klik **Go back** og vælg. **Continue
  anyway** er kun til et trin, hvor der ikke er mere at vælge.
- **Background ability scores:** hæv de tre scores, der er nævnt: én med 2 og en anden med 1, eller
  alle tre med 1. Klik på **+** ved scorerne, til der står **0 Points Remaining**.

  ![Trinnet med background ability scores ved 0 Points Remaining](../../images/guides/studio-background-scores.png)

- **Languages, skills og tools** fra din background. Backgroundens trin **Choose Languages**
  giver dig Common og beder dig vælge to mere: teksten siger "Select 2 more Languages". Klik på de sprog, du vil have, i
  listen (spørg din GM eller din D&D-hjælper, hvilke der passer til kampagnen), til teksten er
  væk, og klik så **Next**.
- **Backgroundens feat.** Nogle feats beder om flere valg. Magic Initiate beder for eksempel om
  to cantrips og en level-1 spell: vælg dem alle med **Select Spell** for hver. Et **Select
  Spells**-vindue åbner med spells fra Player's Handbook, hver kun én gang. **Vinduet viser spells
  fra alle classes, ikke kun fra den class, featen hører til, så det stopper dig ikke, hvis du
  vælger en forkert.** Featens navn fortæller, hvilken class-liste du skal bruge: en Sages feat
  hedder Magic Initiate (Wizard), så tag wizard-spells. Er du i tvivl om, hvilke spells der står på
  den class' liste, så slå spellen op på class-siden i Player's Handbook eller spørg din GM eller
  din D&D-hjælper. Skriv i **Search spells...** for at finde en, klik på de spells, du vil have
  (vinduet stopper dig, når du har nok), og klik **Add Selected**. En spell, du allerede har
  valgt, tilbydes ikke igen. Én ting at vide:
  - **En feat, der beder om en spellcasting ability og så spørger igen** (et andet Magic Initiate
    trin): det andet trin sætter ability tilbage til **Intelligence**, selvom den burde passe til den
    første. Sæt den igen til samme ability som dine cantrips, for eksempel Wisdom til en clerics
    liste.

- **Class:** hit points, saving throws, **skills du kan vælge** (de fleste classes vælger to), træning i
  våben og rustning og dine level-1 class features. **Weapon Mastery:** barbarian, fighter,
  paladin, ranger og rogue får et trin med overskriften **Weapon Mastery**, hvor du vælger de
  våben, du kender mastery for (3 for en fighter, 2 for de andre). Tælleren over listen kan sige
  noget i retning af "Select 3 more Weapon Proficiencies" (en forvirrende tekst, men den tæller dine
  våbenvalg). Vælg de våben,
  du vil kæmpe med, og vent, til tælleren er væk, før du klikker Next. Du kan så bruge et valgt
  våbens mastery-egenskab (Topple, Sap, Vex og så videre), når du angriber med det. Trinnene har overskriften "Level 1 -> 2", selvom
  du bygger en level-1 karakter først. Det er bare en mærkelig overskrift. Tag trinnene, som de
  kommer.

> **Usikker? Spørg Claude.** Spørg D&D-hjælperen: "Hvad ændrer hvert af de her valg for min karakter, og hvilket ville du vælge til en nybegynder?"

## 8. Equipment

Så kommer fanen **Equipment**.

1. Under **Starting Gold** vælger du én mulighed for din background og én for din class: udstyret
   plus lidt guld, eller kun guld.
2. **Planned Inventory** til højre viser, hvad du får.
3. Scroll ned i venstre kolonne. Items bliver grønne af sig selv, men **guldbeløbene
   (for eksempel 5 GP og 8 GP) forbliver sorte, til du klikker på dem**, og det er én af tingene, der
   holder baren på 75 %. Klik på hvert guldbeløb, til det er grønt, og baren nederst når
   **100% Complete**.
4. **Hvis en række tilbyder "any holy focus"** (en clerics class-række og backgroundet Acolyte gør),
   åbner den en liste **Select focus** til højre, og baren bliver på 75 %, til du har valgt i
   hver sådan række. Listen har ikke et almindeligt "Holy Symbol": vælg **Amulet**, **Emblem** eller
   **Reliquary**, alt efter hvad der passer til din karakter.
5. Klik **Confirm**.

![Fanen Equipment: Starting Gold-valgene til venstre, Planned Inventory til højre, 100% Complete](../../images/guides/studio-equipment.png)

## 9. Spells (kun spellcasters)

Caster din class spells på level 1, åbner fanen **Spells**. Øverst står der, hvor mange du må
vælge, for eksempel "Cantrips: 0/3, Spells: 0/6".

1. Klik **[+] Cantrips** for at åbne listen, og så på **+** til højre for hver cantrip, du vil have.
   **Spring cantrips over, du allerede har fået fra en feat** som Magic Initiate: listen tilbyder
   dem stadig, og en dublet spilder et valg.
2. Gør det samme under **[+] Level 1**.
3. Når begge tællere er fyldt, klik **Finalize Spells**.

![Fanen Spells med tællerne Cantrips 0/3 og Spells 0/6 og listen med cantrips](../../images/guides/studio-spells.png)

Dit character sheet åbner.

## 10. Level up til level 3, og tjek så dit sheet

Dit sheet er åbent og viser level 1. Vores kampagne starter på level 3, så du levler op to gange,
ét level ad gangen, med den samme builder.

### Level up til level 3

1. En lille knap med Actor Studios blå logo dukker op øverst på dit sheet, ved siden af
   level-badget. Den har ingen tekst, kun logoet i en tynd gylden ramme; hold musen over den, så står der "Level
   Up". **Den vises kun, når GM'en har slået Milestone Levelling til, eller har givet dig nok experience
   points (XP).** Er der ingen knap, så spørg GM'en.
2. Klik på den. Vinduet **Level Up Existing Class** åbner. Klik på **+** yderst til højre i rækken
   for din class (selve rækken gør ingenting).
3. **Når du går fra level 2 til 3, vælger du også din subclass.** En liste **Choose Subclass**
   dukker op under class-rækken. Klik på den (åbner den ikke, så klik igen), vælg en og læs dens
   beskrivelse. Baren nederst når 100 %, når du har valgt.
4. Klik **Add Character Level**. Trinnene kører som i [trin 7](#7-advancements-svar-på-hvert-trin):
   - **Hit Points:** **Take Average** er allerede slået til, så FINAL er gennemsnittet; klik bare
     Next (eller rul i stedet, hvis du hellere vil).
   - **Valg med en tæller** (for eksempel en wizards level-2 skill **Scholar** til Expertise, eller
     en elfs spellcasting ability på level 3): vælg, før du klikker Next.
   - **Informationstrin** (nye class features, **Max Prepared Spells**, trinnet **Subclass**):
     klik **Next**.
5. Klik **Complete** på det sidste trin. **På level 3 går vinduet så videre med din subclass:
   først dens features (for eksempel "Life Domain • Level 2 -> 3, Step 1 of 1"), ofte derefter et
   trin med subclassens spells, og til sidst en Spells-skærm, der siger, at der ikke er spell-ændringer
   at lave, med en knap **Finalize Spells**. Klik Complete i hvert af dem, og Finalize Spells til sidst.** En
   rød besked "lacks permission to update Actor" kan blinke til sidst; sheetet er fint. Lukker du Studio før det, viser dit sheet en bjælke **The level-up is not finished:
   (subclass) was not added** med en knap **Add the subclass**. Klik på den og klik Complete i det
   vindue, der åbner.
6. Gør det to gange: først level 1 til 2 (ingen subclass da, så gå direkte til **Add Character
   Level**), derefter level 2 til 3.

Et level-up for en caster hæver, hvor mange spells du må **prepare**, men det spørger **ikke** om, hvilke
nye spells du lærer (en wizards to nye spellbook-spells, for eksempel). Åbn fanen **Spells**
bagefter og spørg GM'en eller din D&D-hjælper, hvilke du skal tilføje.

### Tjek dit sheet

Gå dit sheet igennem, før du kalder det færdigt. Spørg GM'en, hvis noget ser forkert ud.

- [ ] Levelet er 3, og class, subclass, species og background er rigtige.
- [ ] Hit points: den højeste værdi på din classens hit die på level 1, plus gennemsnittet (eller dit roll)
      for level 2 og 3, plus din Constitution modifier for hvert af de tre levels (en fighter
      med Constitution 14, der tog gennemsnittet, har 12 + 8 + 8 = 28).
- [ ] Proficiency bonus er +2 (den bliver ved med at være +2 til level 5).
- [ ] Skills: dem fra din background (to), din class (som regel to) og din species, hvis den giver
      en (og en wizards Scholar skill). Tæl dem: én for lidt betyder, at et trin blev sprunget over,
      eller at du valgte en skill, du allerede havde.
- [ ] Spells: hver cantrip og spell, du valgte, også dem fra en feat som Magic
      Initiate.
- [ ] Armor class (AC). **Actor Studio equipper din rustning og dit skjold, når du trykker
      Confirm på udstyret, men ikke dine våben.** Viser AC stadig, som om du ikke havde noget på (en
      cleric med chain shirt og skjold skal vise 16, ikke 11), så åbn fanen **Inventory** og klik på det lille ikon yderst
      til højre i rækken for hvert stykke rustning, dit skjold og dine våben (hold musen over det:
      der står "Not Equipped", og "Equipped" efter du har klikket). AC opdaterer med det samme.
- [ ] Udstyr og guld ligger i fanen **Inventory**. **Wizards:** startsættet har ingen
      spellbook. Bed GM'en om at tilføje en.

**Forbered dine spells.** Classes, der forbereder spells (for eksempel wizard, cleric, druid), starter
uden nogen forberedte. Under fanen **Spells** står der på kortet øverst, hvor mange du må forberede. Klik
på den lille knap yderst til højre i rækken for en spell for at forberede den; hold musen over den for
at se, om en spell er forberedt ("Prepared" eller "Not Prepared").

![Fanen Spells på character sheetet, musen på en spells prepare-knap, der viser Prepared](../../images/guides/sheet-prepare-spell.png)

Nogle få kosmetiske finurligheder er normale. Fanen Spells kan for eksempel vise en rå label som
`GAS.Spells.Cantrip` under dine valgte cantrips. Den ændrer ingenting.

**Kend din karakter.** Før den første session skal du læse dine features og spells igennem én gang.
Det er dit job at vide, hvad din karakter kan, så spillet ikke går i stå, mens I slår op.

> **Usikker? Spørg Claude.** Spørg D&D-hjælperen: "Tjek mit sheet: mangler der noget, eller er noget sat forkert op til min class og mit level?"

## 11. Gør den til din karakter

Foundry skal vide, hvilken karakter der er din, så den bruger den til dine rolls og tokens. Actor
Studio gør det for dig, når du klikker **Create Character**, og listen Players viser så dit navn
med karakterens navn i parentes. Kun hvis det ikke skete (for eksempel hvis du allerede havde en
karakter valgt), gør du det selv:

1. I listen **Players** nederst til venstre højreklikker du på dit eget navn og vælger **User
   Configuration**.
2. Under **Player Character** vælger du din nye karakter.
3. Klik **Save Player Configuration**.

![User Configuration med den nye karakter valgt under Player Character](../../images/guides/user-config.png)

Players-listen viser nu dit navn med karakterens navn i parentes.

## 12. Dit billede (valgfrit)

Du kan sætte din egen tegning på din karakter fra spillersiden. Foundrys egen filbrowser er lukket
for spillere, så det er måden at gøre det selv på. Vil du hellere lade være, så send billedet til
GM'en på Discord.

1. Åbn spillersiden på den enhed, hvor du åbnede dit private link (det der er pinnet på Discord).
   Tryk på **Upload my portrait** i kortet **You**.
2. Vælg én PNG-, JPG- eller WebP-fil på højst 5 MB.
3. Listen ved siden af knappen står på **Portrait and token**, så det samme billede også bliver dit
   token på kortet, og de tokens af din karakter, der allerede står på en scene, får det også. Vælg
   **Portrait only** for kun at ændre portrættet. Mangler knappen **Upload my portrait**, har GM'en
   slået den fra.
4. Vent på "Done". Din karakter har nu det nye billede i Foundry. Har du mere end én karakter,
   vælger du først hvilken.

Billedet gemmes i din egen mappe, så ingen andres filer bliver rørt. GM'en kan se ændringen under
Changes og fortryde den, hvis noget gik galt. En fil, der ikke er en rigtig PNG, JPG eller WebP,
eller som er for stor, bliver afvist med en kort besked; send den til GM'en på Discord i stedet.

## Hvis noget går galt

| Hvad der skete                                             | Hvad du skal gøre                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "User requires the 'Create New Actors' permission"         | GM'en skal tillade, at spillere laver karakterer. Sig det til dem.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| En liste er tom eller viser kun få valg                    | Builderen er ikke sat til de rigtige bøger. Sig det til GM'en.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Du lukkede builderen halvvejs, eller siden blev genindlæst | Åbn din halvfærdige karakter i fanen Actors. En boks med titlen **Unfinished Character** kommer frem: klik **Continue in Actor Studio** og svar på det, der mangler. Har du lukket boksen, gør Actor Studio-ikonet øverst på arket det samme. Vises ingen af delene, så bed GM'en slette karakteren, og start forfra. I en ældre version af Actor Studio får du i stedet en boks, når siden genindlæses (F5): klik **Resume**, eller **Resume in Actor Studio** i den orange bjælke på arket. |
| Actor Studio siger, at den er "already open and busy"      | Den halvfærdige karakter blokerer. Genindlæs siden (F5). Spillere kan ikke slette karakterer, så bed GM'en slette den halvfærdige.                                                                                                                                                                                                                                                                                                                                                            |
| AC er lavere, end den burde være                           | Equip din rustning og dit skjold i fanen **Inventory** på dit sheet.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| En boks siger "Choices still open"                         | Du klikkede Next eller Complete med en tæller **Chosen x of y**, der ikke er fuld. Klik **Go back** og vælg. **Continue anyway** kun når der ikke er mere at vælge.                                                                                                                                                                                                                                                                                                                           |
| Der er ingen knap **Level Up** på dit sheet                | GM'en skal slå Milestone Levelling til eller give dig XP. Sig det til dem.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Level 3 vises, men ingen subclass på sheetet               | Du lukkede Studio, før subclass-vinduet var færdigt. Åbn dit sheet og klik **Add the subclass** i bjælken øverst, derefter Complete.                                                                                                                                                                                                                                                                                                                                                          |
| Du sprang et valg over med Continue anyway                 | Gør dig færdig og fortæl så GM'en, hvad der mangler. GM'en kan tilføje det eller slette karakteren, så du kan lave den om.                                                                                                                                                                                                                                                                                                                                                                    |
| Equipment bliver under 100 %                               | Klik på guldbeløbene og vælg i hver **Select focus** liste, til alt er grønt.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Panelet er tomt, efter du har klikket Complete             | Vent cirka 5 sekunder. Det næste trin dukker op af sig selv.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| En liste er ikke, som GM'en beskrev                        | GM'en har måske ændret indstillingerne, efter du åbnede siden. Genindlæs siden (F5).                                                                                                                                                                                                                                                                                                                                                                                                          |
| Din karakter hedder det samme som dig                      | Studio spørger, før den laver karakteren: klik **Go back** og skriv navnet. Slap den igennem, så sig det til GM'en, som kan omdøbe den.                                                                                                                                                                                                                                                                                                                                                       |
| Du valgte en forkert spell eller den samme spell to gange  | Sig det til GM'en. GM'en kan bytte den på dit sheet.                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Hvad du kan spørge din GM om

- Hvilken ability score-metode, og hvilke bøger og muligheder der er tilladt.
- Hvordan din karakter kender de andre, eller hvorfor de rejser sammen.
- Alt om verdenen, som din karakter ville vide.

Hvad værktøjet optager, mens du spiller, og hvordan du får det fjernet: [spillerguide](README.md).
