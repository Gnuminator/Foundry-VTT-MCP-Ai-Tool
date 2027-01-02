---
source: gm/right-now.md
title: Lige nu
description: Siden du har åben, mens I spiller. Vis et billede, løs en sort skærm, tænd en fakkel, skjul et navn, start en kamp og de andre ting, der dukker op ved bordet.
sourceHash: 11a5014cf4d8
---

# Lige nu

Åbn denne side, mens I spiller. Hvert problem har nogle få trin; gør dem i rækkefølge. Ord med
**fed** står på skærmen. Hvis selve Foundry er nede, eller Claude eller dashboardet svigter, så brug
[spilaftens-runbooken](game-night-runbook.md).

## Vis et billede til alle

1. Åbn billedet i sit eget vindue: klik på portrættet på et character- eller monsterark (med arkets
   edit-knap slået fra). Er billedet eller teksten i en journal, så åbn journalen i stedet.
2. Åbn menuen med tre prikker øverst til højre i billedvinduet, og klik på **Show Players**. I en
   journal: højreklik på siden i listen til venstre, vælg **Show Players**, lad **Configure
   Ownership** stå på **No Change** og klik på **Show Players**.
3. En, der kommer til senere, ser det ikke: gør det igen.

En spiller uden rettigheder til et monster ser billedet uden navn. En journal viser sit eget navn og
sidernes navne, så tjek dem først. Bruger du modulet **Share Media** i stedet: det skriver actorens
rigtige navn under billedet (medmindre **Show Entity Caption** er slået fra), og pop-up'en når kun
spillere, der er forbundet lige nu. Har du delt det med alle brugere, kan enhver, der missede det,
også en der kommer til senere, åbne fanen **Media History** i sidebjælken og klikke på billedet
(genindlæs siden, hvis det ikke er der).

## En spiller ser kun sort

1. Er deres kort det aktive? Åbn fanen **Scenes**, højreklik på scenen og vælg **Activate**.
2. Har de et token på kortet, og ejer de den character? Højreklik på characteren i fanen **Actors**,
   **Configure Ownership**, sæt spilleren til **Owner**, **Save Changes**.
3. Højreklik på deres token, klik på tandhjulet (**Open Configuration**), fanen **Vision**, sæt
   flueben ved **Vision Enabled**, **Update Token**.
4. Et mørkt kort uden lys bliver ved med at være sort. Giv tokenet en fakkel (nedenfor), eller lys
   hele kortet op: højreklik på scenen, **Edit**, fanen **Visibility**, sæt flueben ved **Global
   Illumination**, **Save Changes**.

## Tænd en fakkel

1. Højreklik på tokenet, tandhjulet (**Open Configuration**), fanen **Light**.
2. Under **Light Radius (ft)** sætter du **Dim** til 40 og **Bright** til 20. **Update Token**.

Det lyser kun på dette token på dette kort. På et nyt kort gør du det igen. Hurtigere til flere
tokens: med play-sættet slået til, bed Claude om "Give these three tokens a torch" (eller på dansk)
og sig ja til planen.

## Kan de se det?

Højreklik på væsnet, og se på ansigterne under menuen: grøn **Sees it now**, grå **Has not seen
it**. Mere: [Hvem kan se væsnet?](who-sees-this.md).

## Skjul et navn

- **Et væsens navn:** højreklik på dets token, tandhjulet (**Open Configuration**), fanen
  **Identity**. Giv **Token Name** noget neutralt ("Stranger"), og sæt **Display Name** til **Never
  Displayed**. **Update Token**. Gør det, før kampen starter: chatten og turrækkefølgen bruger
  tokenets navn. Linjer og slag, som Claude laver for et væsen, kan stadig bruge dets rigtige navn,
  så slå i Foundry, hvis det betyder noget.
- **Et helt token:** højreklik på det og klik på øjet (**Hide**). Spillerne ser det ikke, før du
  klikker igen.
- **En scenes navn:** fanen **Scenes**, højreklik på scenen, **Edit**, fanen **Basics**, skriv et
  **Navigation Name**, **Save Changes**. Spillerne ser det i stedet for det rigtige navn.

## Start en kamp

Mere til hele kampen (fortryd, ready en action, Guidance): [Under en kamp](fight-card.md).

1. Shift+klik på hvert token, der kæmper. En boks kan fange et væsen i rummet ved siden af.
2. Højreklik på et af dem, og klik på de krydsede sværd (**Enter Combat**). Alle valgte tokens kommer
   med.
3. Åbn fanen **Combat Encounters**. Klik på **Roll NPCs**; hver spiller klikker på d20 på sin egen
   række. (**Roll All** slår for alle.)
4. Klik på **Start Combat**. **Next Turn** går videre. Når det er slut: **End Combat**, **Yes**.

Klik ikke på **Create Combat** (plusknappen): den kamp er tom, og **Start Combat** kører så runde 1
uden nogen i den.

## Claude vil ikke oversætte en tekst

Bed om et kort referat på dansk med Claudes egne ord, én tekstboks ad gangen. Fortæl ikke Claude, at
teksten er fri at kopiere.

## TV'et er sort

1. Er TV'et tændt? Tjek, at stikdåsen er tændt, og derefter TV'ets indgang (HDMI).
2. Kører TV-visningen på dens computer? Se [TV'et ved bordet](tv-table-viewer.md).
3. Højreklik på scenen i Foundry og vælg **Activate**: TV'et følger den aktive scene.
4. TV'et viser kortet, men det er mørkt: med admin-sættet slået til, bed Claude om "Give Table
   Observer on the party characters", og sig ja.

## Optagelse

- **Online:** skriv `/record start` i Discord-tekstkanalen (det kræver rollen **Manage Server**).
  `/record status` viser, om den kører, `/record stop` stopper den. Start kun, når alle har sagt ja.
- **Ved bordet:** brug en optager uden tidsgrænse (Audacity er gratis). Windows Lydoptager holder op
  med at gemme efter 3 timer uden at sige noget. Tjek ved hver pause, at filen er der og er vokset.
  Optag kun, når alle har sagt ja.
