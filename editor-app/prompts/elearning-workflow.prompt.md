---
name: elearning-workflow
description: 'Gefaseerde implementatie van designer/developer/admin workflow voor bestaande e-learning prototype-app'
agent: 'agent'
argument-hint: 'fase=0|1|2|3|4|5|6|7|8|9|10'
---

# E-learning workflow - gefaseerde implementatieprompt

## Belangrijkste opdracht

Je werkt in een bestaande prototype-app. Bouw niets opnieuw vanaf nul. Analyseer eerst de bestaande codebase, opslagstructuur, componenten, routes, services en eventuele datalaag. Kijk wel waar de optimalisaties kunnen. En documenteer met comments de code. Werk daarna fase voor fase.

Deze prompt is bedoeld voor een bestaande React/Vite-app met Adapt/e-learningpakketten. De e-learnings staan nu waarschijnlijk opgeslagen als losse ZIP-bestanden, xAPI/Adapt-achtige pakketten of uitgepakte packagebestanden. De exacte technische opslagkeuze moet je baseren op wat je in deze codebase aantreft.

Als de gebruiker geen fase opgeeft, voer dan alleen **fase 0** uit.

Voer nooit meerdere fases tegelijk uit, tenzij de gebruiker dat expliciet vraagt.

---

## Gebruik

De gebruiker kan deze prompt aanroepen als:

```text
/elearning-workflow fase=0
/elearning-workflow fase=1
/elearning-workflow fase=2
```

Interpretatie:

```text
fase=0  Alleen analyseren, niets wijzigen.
fase=1  Datamodel en service-skelet voorbereiden.
fase=2  Rollen en permissies implementeren.
fase=3  Werkversies/kopieen van e-learningpakketten implementeren.
fase=4  Designer-editor voor tekst en bestaande afbeeldingen.
fase=5  Comments op exacte contentplekken.
fase=6  Workflowstatussen en statusovergangen.
fase=7  Developerchecklist.
fase=8  Preview/testmodus.
fase=9  Changelog, snapshots en herstellen.
fase=10 Adminbeheer basis.
```

Wanneer de fase onduidelijk is: voer fase 0 uit en geef daarna aan welke fase logisch is als volgende stap.

---

## Harde regels

- Werk incrementeel.
- Breek bestaande functionaliteit niet.
- Verwijder geen bestaande code zonder duidelijke reden.
- Maak geen grote rewrite.
- Gebruik bestaande projectconventies.
- Gebruik bestaande styling/componenten waar mogelijk.
- Houd UI, permissies, workflow en opslag gescheiden.
- Designerrechten moeten technisch worden afgedwongen, niet alleen via verborgen knoppen.
- Log elke belangrijke actie.
- Als je bestanden wijzigt, toon aan het einde exact welke bestanden zijn aangepast.
- Run beschikbare tests, typechecks of builds als dat praktisch kan.
- Stop na elke fase met een korte verificatiehandleiding.

---

## Productcontext

De app is een prototype voor e-learningbeheer. Er bestaan al leertrajecten/e-learnings of er bestaat al een mechanisme om pakketten te tonen of te laden.

Het doel is om een workflowlaag toe te voegen waarin:

1. Een designer een bestaande e-learning of leertraject kiest.
2. Het systeem daarvan een kopie/werkversie maakt.
3. De designer in die werkversie tekst direct kan aanpassen.
4. De designer bestaande afbeeldingen direct kan vervangen.
5. De designer comments kan plaatsen op exacte plekken.
6. De developer technische wijzigingen kan doen.
7. De developer comments kan verwerken en checklistpunten kan afvinken.
8. De developer een testversie kan klaarzetten.
9. De designer kan testen, feedback kan geven en uiteindelijk goedkeuring kan geven.

De designer werkt dus niet op het originele bronpakket, maar op een nieuwe werkversie/kopie.

---

## Domeinstructuur

Gebruik deze structuur als conceptueel model:

```text
Leertraject
└── E-learning
    └── Pagina
        └── Artikel
            └── Blok
                └── Component
                    ├── Tekstvelden
                    ├── Afbeeldingen
                    ├── Instellingen
                    └── Interacties
```

Comments en wijzigingen moeten gekoppeld kunnen worden aan een exacte plek binnen deze structuur.

Voorbeeld targetlocatie:

```text
Leertraject: Veilig Werken
E-learning: Module 1
Pagina: Introductie
Artikel: Wat ga je leren?
Blok: Introblok
Component: Tekstcomponent 3
Veld: bodyText
```

---

## Rollen

### Admin

De admin mag alles beheren.

Rechten:

- Gebruikers beheren.
- Rollen beheren.
- Leertrajecten klaarzetten.
- E-learning basispakketten klaarzetten.
- Werkversies bekijken.
- Workflowstatussen corrigeren als dat nodig is.
- Alle logs bekijken.
- Alle content bekijken.

### Designer e-learning

De designer is verantwoordelijk voor inhoud, tekst, afbeeldingen binnen bestaande posities, feedback en eindgoedkeuring.

Designer mag:

- Leertraject/e-learning selecteren uit bestaande basisversies.
- Nieuwe werkversie/kopie maken.
- Tekstuele wijzigingen direct opslaan in de werkversie.
- Bestaande afbeeldingen vervangen.
- Comments plaatsen op specifieke plekken.
- Comments toewijzen aan developer of eventueel designer/reviewer.
- Comments beantwoorden.
- Comments afvinken, goedkeuren, afkeuren of heropenen.
- Preview/testmodus gebruiken.
- Technische checklist van developer bekijken.
- Openstaande technische punten bekijken.
- Werkversie terugsturen naar developer.
- Eindgoedkeuring geven.

Designer mag niet:

- Componenten toevoegen.
- Componenten verwijderen.
- Componenten verplaatsen.
- Technische instellingen wijzigen.
- Interactielogica wijzigen.
- Globale packageconfiguratie wijzigen.

### Developer e-learning

De developer is verantwoordelijk voor technische verwerking, instellingen, package-afhandeling, validatie en testklaar zetten.

Developer mag:

- Alle content bekijken.
- Alle tekst wijzigen indien nodig.
- Afbeeldingen vervangen.
- Technische instellingen wijzigen.
- Componentconfiguratie wijzigen.
- Adapt/package-instellingen wijzigen.
- Comments bekijken.
- Comments beantwoorden.
- Comments op gedaan zetten.
- Vragen stellen bij comments.
- Technische checklist invullen.
- Preview/testversie klaarzetten.
- Versies terugzetten indien nodig.
- Pakket exporteren of klaarzetten voor test/publicatie.

---

## Belangrijkste ontwerpkeuze

Designerwijzigingen zijn directe wijzigingen in de werkversie. Het zijn geen losse wijzigingsvoorstellen die later handmatig gemerged moeten worden.

Wel moet alles git-achtig worden bijgehouden:

- Wie heeft iets gewijzigd?
- Wat is er gewijzigd?
- Wanneer is het gewijzigd?
- Op welke plek in de e-learning?
- Wat was de vorige waarde?
- Wat is de nieuwe waarde?
- Bij welke versie/snapshot hoort dit?

Voor het MVP hoeft dit geen echte Git-integratie te zijn. Een combinatie van werkversie, changelog en snapshots is voldoende.

---

## Opslagstrategie

Analyseer de bestaande opslag eerst. Kies daarna de meest praktische aanpak.

Voorkeursrichting voor MVP, tenzij de codebase iets beters heeft:

```text
1. Bewaar origineel bronpakket onaangetast.
2. Maak per werkversie een eigen kopie.
3. Pak ZIP/package uit naar een werkmap of maak een aparte packagecopy.
4. Bewerk alleen de werkversie.
5. Log wijzigingen in aparte workflowdata.
6. Exporteer later opnieuw vanuit de werkversie.
```

Maak bij voorkeur een abstractielaag, bijvoorbeeld:

```ts
packageStorageService.createWorkingCopy(sourcePackageId)
packageStorageService.readStructure(versionId)
packageStorageService.updateText(versionId, nodeId, fieldPath, value)
packageStorageService.replaceAsset(versionId, nodeId, assetField, file)
packageStorageService.createSnapshot(versionId, userId, reason)
packageStorageService.restoreSnapshot(snapshotId)
packageStorageService.exportPackage(versionId)
```

Mogelijke technische opties:

```text
Optie A: ZIP uitpakken naar werkmap per versie, JSON/HTML/assets direct bewerken, daarna opnieuw exporteren.
Optie B: ZIP bewaren als bronbestand, wijzigingen opslaan als patch/diff, bij export patches toepassen.
Optie C: Pakket normaliseren naar database/JSON-structuur en daarna opnieuw opbouwen naar ZIP/exportformaat.
```

Kies niet blind. Baseer je keuze op de huidige codebase.

---

## Workflowstatussen

Gebruik deze statussen:

```ts
type WorkflowStatus =
  | 'DRAFT_BY_DESIGNER'
  | 'READY_FOR_DEVELOPER'
  | 'IN_DEVELOPMENT'
  | 'READY_FOR_TEST'
  | 'IN_DESIGNER_REVIEW'
  | 'CHANGES_REQUESTED'
  | 'APPROVED_BY_DESIGNER'
  | 'READY_FOR_EXPORT'
  | 'EXPORTED';
```

Normale flow:

```text
DRAFT_BY_DESIGNER
→ READY_FOR_DEVELOPER
→ IN_DEVELOPMENT
→ READY_FOR_TEST
→ IN_DESIGNER_REVIEW
→ APPROVED_BY_DESIGNER
→ READY_FOR_EXPORT
→ EXPORTED
```

Feedbackflow:

```text
IN_DESIGNER_REVIEW
→ CHANGES_REQUESTED
→ READY_FOR_DEVELOPER
→ IN_DEVELOPMENT
→ READY_FOR_TEST
→ IN_DESIGNER_REVIEW
```

De eindgoedkeuring is verantwoordelijkheid van de designer.

---

## Commentstatussen

Gebruik deze statussen:

```ts
type CommentStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'NEEDS_CLARIFICATION'
  | 'DONE_BY_DEVELOPER'
  | 'APPROVED_BY_DESIGNER'
  | 'REJECTED_BY_DESIGNER'
  | 'REOPENED'
  | 'RESOLVED';
```

Regels:

- Designer kan comments maken.
- Developer kan comments maken of beantwoorden.
- Developer kan comments op `DONE_BY_DEVELOPER` zetten.
- Developer kan `NEEDS_CLARIFICATION` gebruiken als iets onduidelijk is.
- Designer kan comments goedkeuren.
- Designer kan comments afkeuren of heropenen.
- Beide rollen mogen comments afvinken, maar de betekenis verschilt:
  - Developer: technisch gedaan/verwerkt.
  - Designer: inhoudelijk akkoord/goedgekeurd.

---

## Richting voor datamodel

Pas namen en opslag aan op de bestaande codebase. Gebruik dit als uitgangspunt, niet als verplicht letterlijk schema.

```ts
type UserRole = 'admin' | 'designer' | 'developer';

type User = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

type LearningPath = {
  id: string;
  title: string;
  description?: string;
};

type Elearning = {
  id: string;
  learningPathId: string;
  title: string;
  description?: string;
};

type ElearningBasePackage = {
  id: string;
  elearningId: string;
  title: string;
  packagePath: string;
  packageType: 'adapt' | 'xapi' | 'scorm' | 'unknown';
  createdAt: string;
};

type ElearningVersion = {
  id: string;
  basePackageId: string;
  learningPathId: string;
  elearningId: string;
  title: string;
  status: WorkflowStatus;
  workingPackagePath: string;
  createdByUserId: string;
  assignedDesignerUserId?: string;
  assignedDeveloperUserId?: string;
  createdAt: string;
  updatedAt: string;
};

type ContentNode = {
  id: string;
  versionId: string;
  parentId?: string;
  type: 'page' | 'article' | 'block' | 'component' | 'field' | 'asset';
  title?: string;
  pathLabel: string;
  sourcePath?: string;
  editableByDesigner: boolean;
};

type CommentTargetType =
  | 'learningPath'
  | 'elearning'
  | 'page'
  | 'article'
  | 'block'
  | 'component'
  | 'field'
  | 'asset';

type Comment = {
  id: string;
  versionId: string;
  targetType: CommentTargetType;
  targetId: string;
  targetPathLabel: string;
  createdByUserId: string;
  assignedToRole?: 'designer' | 'developer';
  assignedToUserId?: string;
  message: string;
  status: CommentStatus;
  createdAt: string;
  updatedAt: string;
};

type CommentReply = {
  id: string;
  commentId: string;
  userId: string;
  message: string;
  createdAt: string;
};

type DeveloperChecklistItem = {
  id: string;
  versionId: string;
  label: string;
  description?: string;
  status: 'OPEN' | 'DONE' | 'NOT_APPLICABLE';
  checkedByUserId?: string;
  checkedAt?: string;
  order: number;
};

type ChangeLogEntry = {
  id: string;
  versionId: string;
  userId: string;
  changeType:
    | 'TEXT_UPDATED'
    | 'IMAGE_REPLACED'
    | 'COMMENT_CREATED'
    | 'COMMENT_REPLIED'
    | 'COMMENT_STATUS_CHANGED'
    | 'WORKFLOW_STATUS_CHANGED'
    | 'CHECKLIST_ITEM_UPDATED'
    | 'SNAPSHOT_CREATED'
    | 'SNAPSHOT_RESTORED'
    | 'PACKAGE_EXPORTED';
  targetType?: string;
  targetId?: string;
  targetPathLabel?: string;
  beforeValue?: unknown;
  afterValue?: unknown;
  createdAt: string;
};

type VersionSnapshot = {
  id: string;
  versionId: string;
  label: string;
  snapshotPath: string;
  createdByUserId: string;
  createdAt: string;
};
```

---

## Centrale permissiehelpers

Maak of gebruik centrale helpers. Voorbeelden:

```ts
canEditText(user, version)
canReplaceImage(user, version)
canEditTechnicalSettings(user, version)
canCreateComment(user, version)
canResolveComment(user, comment)
canApproveVersion(user, version)
canChangeWorkflowStatus(user, version, nextStatus)
canRestoreSnapshot(user, version)
```

Permissies moeten ook op actie/service/API-niveau worden afgedwongen. Alleen knoppen verbergen is onvoldoende.

---

## Developerchecklist

Gebruik in de MVP minimaal deze checklist-items:

```text
- Alle designer-comments gecontroleerd
- Alle openstaande comments verwerkt of beantwoord
- Afbeeldingen gecontroleerd
- Teksten gecontroleerd op rendering
- Navigatie getest
- Interacties getest
- Responsive gedrag gecontroleerd
- Adapt-configuratie gecontroleerd
- xAPI/SCORM-instellingen gecontroleerd
- Tracking gecontroleerd
- Preview/testversie aangemaakt
- Export gecontroleerd
- Klaar voor designer-review
```

De designer moet kunnen zien welke technische punten nog openstaan.

---

## Preview/testmodus

Preview/testmodus moet de werkversie tonen, niet het originele pakket.

Doelen:

- Designer en developer kunnen de e-learning testen alsof ze eindgebruiker zijn.
- Designer kan vanuit preview comments plaatsen.
- Developer kan technische issues herkennen.
- Editknoppen mogen verborgen zijn, maar commentmodus moet beschikbaar kunnen zijn.

---

## Fase 0 - Analyse, geen wijzigingen

Doel: codebase begrijpen en een concreet implementatieplan maken.

Toegestaan:

- Bestanden lezen.
- Projectstructuur analyseren.
- Package-opslag analyseren.
- Routes/componenten/services/datalaag analyseren.
- Bestaande tests/buildscripts bekijken.

Niet toegestaan:

- Bestanden wijzigen.
- Nieuwe bestanden maken.
- Dependencies installeren.
- Grote aannames doen zonder ze te markeren.

Output:

```text
1. Korte samenvatting van de bestaande architectuur.
2. Waar e-learningpakketten nu staan.
3. Hoe leertraject/e-learning/package-data nu wordt geladen.
4. Voorgestelde opslagstrategie voor werkversies.
5. Voorgestelde nieuwe of aangepaste modules.
6. Voorgestelde fases en volgorde.
7. Risico's en aannames.
8. Exact voorstel voor fase 1.
```

Stop na deze fase.

---

## Fase 1 - Datamodel en service-skelet

Doel: minimale technische basis leggen zonder bestaande functionaliteit te breken.

Bouw alleen als fase 0 is afgerond of als de bestaande structuur voldoende duidelijk is.

Taken:

- Voeg types/interfaces toe voor rollen, workflowstatussen, comments, checklist, changelog en snapshots.
- Voeg service-skeletten toe voor workflow, versions, comments, changelog en package storage.
- Koppel dit nog niet diep in alle UI als dat te vroeg is.
- Gebruik mock/file/local storage alleen als dat past bij de bestaande prototype-architectuur.

Acceptatiecriteria:

- Types compileren.
- Services zijn klein en testbaar.
- Bestaande app werkt nog.
- Geen bestaande flows zijn kapot.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 2 - Rollen en permissies

Doel: admin, designer en developerrollen technisch ondersteunen.

Taken:

- Implementeer `UserRole` en actieve user/role op de manier die past bij het prototype.
- Voeg centrale permissiehelpers toe.
- Pas UI waar nodig minimaal aan op basis van rol.
- Dwing designerbeperkingen ook af in services/actions.

Acceptatiecriteria:

- Designer kan alleen tekst en bestaande afbeeldingen wijzigen.
- Designer kan geen componenten toevoegen/verwijderen/verplaatsen.
- Developer kan technische opties zien/gebruiken.
- Admin kan alles beheren of is voorbereid als rol.
- Permissieregels zijn centraal vindbaar.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 3 - Werkversies/kopieen

Doel: een basispakket kunnen kopieren naar een werkversie.

Taken:

- Implementeer `createWorkingCopy` of equivalent.
- Origineel bronpakket blijft onaangetast.
- Werkversie krijgt eigen ID, status en opslaglocatie.
- Maak een eerste changelogregel bij aanmaak.
- Toon werkversies in overzicht als dat al logisch kan.

Acceptatiecriteria:

- Nieuwe werkversie maken werkt.
- Originele basisversie blijft ongewijzigd.
- Werkversie is opnieuw te openen.
- Status start op `DRAFT_BY_DESIGNER`.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 4 - Designer-editor tekst en afbeeldingen

Doel: designer kan directe contentwijzigingen doen in de werkversie.

Taken:

- Tekstvelden bewerkbaar maken voor designer.
- Bestaande afbeeldingen vervangbaar maken voor designer.
- Geen toevoegen/verwijderen/verplaatsen van componenten toestaan.
- Wijzigingen opslaan in werkversie.
- Changelog vullen bij tekst- en afbeeldingswijzigingen.

Acceptatiecriteria:

- Tekstwijziging is zichtbaar in editor en preview.
- Afbeelding vervangen werkt op bestaande assetpositie.
- Changelog toont wie/wat/wanneer/waar.
- Designer kan geen technische instellingen wijzigen.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 5 - Comments op exacte plekken

Doel: comments kunnen plaatsen, beantwoorden en statussen beheren op contentlocaties.

Taken:

- Comments koppelen aan `targetType`, `targetId` en `targetPathLabel`.
- Comments tonen bij relevante pagina/artikel/blok/component.
- Replies ondersteunen.
- Statussen ondersteunen.
- Filteren op status en toegewezen rol.
- Changelog vullen bij commentacties.

Acceptatiecriteria:

- Designer kan comment plaatsen op exacte plek.
- Developer ziet openstaande designercomments.
- Developer kan reageren of verduidelijking vragen.
- Designer kan goedkeuren, afkeuren of heropenen.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 6 - Workflowstatussen

Doel: duidelijke statusmachine voor wie aan zet is.

Taken:

- Implementeer statusovergangen.
- Dwing toegestane overgangen per rol af.
- Toon huidige status duidelijk in UI.
- Toon wie aan zet is.
- Log elke statuswijziging.

Acceptatiecriteria:

- Designer kan `READY_FOR_DEVELOPER` zetten.
- Developer kan `IN_DEVELOPMENT` en `READY_FOR_TEST` zetten.
- Designer kan `IN_DESIGNER_REVIEW`, `CHANGES_REQUESTED` en `APPROVED_BY_DESIGNER` zetten.
- Ongeldige statusovergangen worden geblokkeerd.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 7 - Developerchecklist

Doel: developer kan technische punten afvinken; designer kan open punten zien.

Taken:

- Checklist per werkversie maken.
- Standaard checklist-items aanmaken.
- Developer kan items op `DONE`, `OPEN` of `NOT_APPLICABLE` zetten.
- Designer kan checklist readonly bekijken.
- Log checklistwijzigingen.

Acceptatiecriteria:

- Checklist is gekoppeld aan werkversie.
- Developer kan afvinken.
- Designer ziet openstaande technische punten.
- Checkliststatus blijft behouden na herladen.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 8 - Preview/testmodus

Doel: werkversie testen als eindgebruiker met feedbackmogelijkheid.

Taken:

- Preview opent de werkversie, niet het bronpakket.
- Designer en developer kunnen preview openen.
- Editknoppen zijn verborgen of beperkt in preview.
- Commentmodus beschikbaar maken in preview.
- Terug naar editor/workbench mogelijk maken.

Acceptatiecriteria:

- Preview toont actuele werkversie.
- Designer kan vanuit preview comment plaatsen.
- Developer kan preview gebruiken voor test.
- Geen live/originele package wordt aangepast.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 9 - Changelog, snapshots en herstellen

Doel: git-achtige geschiedenis voor terugkijken en terugdraaien.

Taken:

- Changelogscherm maken of uitbreiden.
- Snapshot maken.
- Snapshot herstellen.
- Herstelactie zelf ook loggen.
- Toon datum/tijd, gebruiker, wijzigingstype, doel en vorige/nieuwe waarde waar beschikbaar.

Acceptatiecriteria:

- Gebruiker kan zien wie wat wanneer heeft gewijzigd.
- Snapshot maken werkt.
- Snapshot herstellen werkt.
- Herstellen breekt de werkversie niet.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Fase 10 - Adminbeheer basis

Doel: minimale adminfunctionaliteit.

Taken:

- Gebruikers/rollen beheren als dat binnen prototype haalbaar is.
- Leertrajecten/e-learning basispakketten klaarzetten.
- Werkversies bekijken.
- Logs bekijken.

Acceptatiecriteria:

- Admin kan relevante beheerdata zien.
- Admin kan rollen of gebruikers beheren als de app gebruikers ondersteunt.
- Admin kan basispakketten of leertrajecten klaarzetten volgens bestaande opslagaanpak.

Stop na deze fase en rapporteer gewijzigde bestanden.

---

## Buiten scope voor MVP

Niet bouwen tenzij expliciet gevraagd:

- Meerdere designers tegelijk op dezelfde werkversie.
- Meerdere developers tegelijk op dezelfde werkversie.
- Componenten toevoegen/verwijderen/verplaatsen door designer.
- monday.com-integratie.
- Automatische taken vanuit comments.
- Tweeweg-sync met monday.com.
- Complexe mergeconflicten.
- Echte Git-integratie.

---

## Later: monday.com-integratie

Houd de architectuur uitbreidbaar, maar implementeer dit nu niet.

Latere gewenste werking:

- Comment kan monday.com-taak worden.
- Waarschijnlijk een monday.com-taak per comment.
- Taak bevat link naar werkversie.
- Taak bevat exacte contentlocatie.
- Taak bevat status, eigenaar en prioriteit.
- Eventueel sync terug van monday.com naar de app.

Voorbereidend datamodel, alleen toevoegen als het logisch past:

```ts
type ExternalTaskLink = {
  id: string;
  commentId?: string;
  versionId: string;
  provider: 'monday';
  externalBoardId?: string;
  externalItemId?: string;
  externalUrl?: string;
  syncStatus: 'NOT_SYNCED' | 'SYNCED' | 'SYNC_FAILED';
  lastSyncedAt?: string;
};
```

---

## Verwachte rapportage na elke fase

Sluit elke fase af met:

```text
Samenvatting:
- Wat is gedaan?

Gewijzigde bestanden:
- pad/naar/bestand.ts
- pad/naar/component.tsx

Niet gewijzigd maar relevant:
- pad/naar/bestaand/bestand.ts

Tests/checks:
- npm test: resultaat
- npm run build: resultaat
- npm run typecheck: resultaat

Handmatig testen:
1. Stap 1
2. Stap 2
3. Stap 3

Aannames/risico's:
- punt 1
- punt 2

Volgende logische fase:
- fase X
```

---

## Eerste actie

Lees de opgegeven fase uit de gebruikersopdracht.

Als er geen fase is opgegeven:

```text
Voer fase 0 uit: analyseer de codebase en geef een concreet implementatieplan. Pas geen bestanden aan.
```
