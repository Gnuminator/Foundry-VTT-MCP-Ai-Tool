---
source: gm/fight-card.md
sourceHash: b82a0be2ab9e
title: Under en kamp
description: Én side, du har åben under en kamp. Start den med de rigtige tokens, se hvis tur det er, fortryd et forkert klik, ready en action, og hvornår Guidance og Gnomish Cunning tæller.
---

# Under en kamp

Hav denne side åben, mens I kæmper. Ord med **fed** står på skærmen.

## Fight here

Den hurtigste vej ([GM-vinduerne](gm-windows.md) skal være slået til, som de er i en ny world).

1. Klik på et tomt sted på kortet, så intet er valgt.
2. Højreklik på et token, og klik på **Fight here**, knappen ved siden af de krydsede sværd. Den
   ligger også i **AI Tool**-gruppen til venstre.
3. Vinduet sætter flueben ved heltene og de væsner, de kan se inden for 60 ft (vægge og lukkede
   døre spærrer). Hidden, invisible og døde væsner er ikke med. Orange ringe viser de valgte tokens, kun
   på din skærm. Sæt og fjern flueben, som du vil, eller vælg to eller flere tokens først for at tage
   præcis dem.
4. Klik på **Set up the fight**. Monstrene slår initiative, og hver spiller klikker på d20 på sin
   egen række.
5. Klik på **Start Combat**.

Vil du prøve det først, så bed Claude om at sætte en **practice fight** op (knappen **AI Tool: Room
setup (writes)** skal være slået til). Den laver en scene med fire practice-helte, en dummy og en
lurker, der er hidden bag en lukket dør. Åbn den ved at gå til fanen **Scenes**, højreklikke på
**Practice fight** og vælge **View**. Øvelsen kommer ikke i play-loggen.

## Start kampen

1. Klik på et tomt sted på kortet, så intet er valgt.
2. Shift+klik kun på de tokens, der kæmper. Træk ikke en boks: den kan fange et væsen i rummet ved
   siden af.
3. Højreklik på et af dem, og klik på de krydsede sværd (**Enter Combat**).
4. Åbn fanen **Combat Encounters**. Læs navnene. Er et forkert? Højreklik på rækken, **Remove
   Combatant**.
5. Klik på **Roll NPCs** øverst i fanen (hold musen over et ikon for at se navnet). Hver spiller
   klikker på d20 på sin egen række.
6. Klik på **Start Combat**.

Kommer et væsen til senere: vælg kun det token, højreklik på det, krydsede sværd.

## Hvis tur er det

Den fremhævede række har turen, og en orange ring markerer tokenet. Væsner af samme slags deler en
række: klik på den for at se hver enkelt. Pilene nederst er **Next Turn** og **Previous Turn**. Er
kampen slut: **End Combat**, **Yes**.

## Kan en spiller se det?

Højreklik på væsnet: et ansigt for hver spiller under menuen viser, hvem der ser det lige nu. Se
[Hvem kan se væsnet?](who-sees-this.md).

## Fortryd et forkert klik

- **Turen gik for langt:** **Previous Turn**.
- **Du flyttede et token ved en fejl:** Ctrl+Z (dit eget sidste træk).
- **Forkerte hit points, condition eller effect:** klik på tryllestaven nederst i venstre
  værktøjslinje (**AI Tool**), så på urikonet (**Changes**). Find linjen, klik på **Undo**, se hvad
  der bliver sat tilbage, og klik på **Undo** igen. Et terningslag kan ikke fortrydes.

## Luk vinduer med X

Escape lukker alle åbne vinduer på én gang. Brug **X** øverst til højre i vinduet.

## Ready en action

Der er ingen knap. Spilleren siger højt på sin tur, hvad de venter på, og hvad de vil gøre ("kommer
den ind ad døren, angriber jeg"). Husk det. Når det sker, bruger de deres Reaction: de klikker på
attack eller spell, som de plejer. Den går tabt ved starten af deres næste tur.

En spell: slotten bruges, når den readies, men arket kender ikke til Ready. Når det sker, klikker
de på spell'en én gang. Sker det aldrig, markerer de en slot på det niveau som brugt på deres ark.
Mens de holder den, kræver den Concentration. Kun spells med en casting time på en action kan
readies.

## Bless og andre buffs

En spiller, der targeter venner og caster, giver dem effekten med det samme; du gør ingenting. Har
de ikke targetet nogen, viser deres kort gruppens ansigter, og du kan klikke på de samme ansigter.
Et guldansigt har buffen: klik på det for at tage den af. Når casterens Concentration slutter,
forsvinder den fra alle. I tryllestaven (Changes) er en cast med targets én ændring, og hvert
klikket ansigt er sin egen; spell slotten og Concentration er separate ændringer. Slå det fra i
modulets indstillinger: **Spell buffs: give them from the cast card**.

## Guidance og Gnomish Cunning

| Hvad            | Tæller på                                                | Ikke på                             |
| --------------- | -------------------------------------------------------- | ----------------------------------- |
| Guidance        | Ability checks med den ene skill, casteren valgte (+1d4) | Saving throws, attacks, initiative  |
| Gnomish Cunning | Saving throws på Intelligence, Wisdom og Charisma        | Ability checks, andre saving throws |

Gnomish Cunning giver Advantage, og characterarket lægger det selv til.
