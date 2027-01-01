---
source: gm/notice.md
sourceHash: 2a6cf7b021d5
title: Notice
description: Markér et sted på kortet, så får den første karakter, der er skarp nok, én privat linje, når den går derind.
---

# Notice

Brug det til det, en skarp karakter skal fange uden at spørge: et gulv, der lyder hult, et træk bag
en bogreol, en frisk ridse på en lås. Du markerer stedet på forhånd. Når en spiller selv går sin
karakter derind, og karakterens passive Perception eller Investigation er høj nok, får netop den
spiller én kort linje. Ingen andre ser den.

## Det skal du bruge

- AI Tool-serveren skal køre. Linjen og sværhedsgraden ligger dér, ikke i Foundry-worlden, så en
  spiller ikke kan finde dem i sin browser.
- Indstillingen til [GM-vinduerne](gm-windows.md) skal være slået til (det er den i en ny world).

## Markér et sted

1. Åbn scenen. Klik på **AI Tool** (tryllestaven) i scene controls, derefter **Notice** (øjet).
2. Træk en boks på kortet, hvor karaktererne kommer til at stå. Højreklik eller Escape fortryder.
3. Udfyld vinduet:
   - Vælg **Perception** eller **Investigation** og et tal. Linjen nedenunder viser hver karakter ved
     sin passive score, og dem, der ville bemærke det, lyser. Træk i skyderen eller skriv tallet.
   - Eller sæt flueben ved **Only one named character**, hvis det er tiltænkt én af dem, uanset score.
   - Skriv, hvad de bemærker. Hold det til en sætning eller to.
4. Tryk på **Save spot**. **Show it to me as a test** viser kortet på din egen skærm først.

Boksen bliver på dit kort som en gul stiplet ramme med en **Notice**-fane. Spillerne ser ingen af delene.

## Under spillet

Den første karakter, der går ind i boksen og opfylder kravet, får linjen: et lille kort på den
spillers skærm og en whisper i chatten, som du også kan læse. Stedet er derefter **used** og siger
ikke noget igen. Gemmer du det igen, er det klar på ny.

Kun en spillers eget træk tæller. Et token, du selv flytter, udløser ingenting.

## Ret eller fjern et sted

- Klik på **Notice**-fanen for at åbne vinduet og rette det.
- Træk i fanen for at flytte boksen.
- **Remove spot** sletter boksen. Undo i Changes-vinduet bringer boksen og sætningen tilbage.

## Hvor kortet vises

**Game Settings**, kategorien **Foundry AI Tool**, **AI Tool: Notice card position**: midt på
skærmen eller lavt nær tokenet.

## Hvis der ikke sker noget

Tjek, at serveren kører, at stedet ikke er **used**, at spilleren selv flyttede sin karakter (du
trak den ikke), og at karakterens passive score når tallet. Vinduet viser, hvem der ville bemærke
det i dag.
