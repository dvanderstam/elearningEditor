# Adapt E-learning Viewer + Editor (Lokaal)

React + TypeScript app met twee modi:

- Viewer: echte Adapt e-learning afspelen
- Editor: clone maken en inhoud aanpassen

## Wat werkt nu

- Toggle tussen Viewer en Editor in dezelfde app.
- Pakketten uit `../examples voor analyse` worden uitgepakt naar `public/packages`.
- Keuzelijst met alle voorbeeldpakketten.
- Echte Adapt player (`index.html`) wordt geladen in een iframe.
- Optie om de gekozen e-learning in een nieuw tabblad te openen.
- Start bewerken alleen vanuit Viewer (keuze wordt in Viewer gemaakt).
- Editor start automatisch een tijdelijke clone-sessie in geheugen.
- Editor mode met TinyMCE voor rich-text bewerking.
- Editor mode met live iframe preview van de echte e-learning tijdens bewerken.
- Editor mode met officiële export pas na "Klaar met bewerken".

## Voorbereiden van voorbeeldpakketten

Voer dit uit voordat je de app start:

```bash
npm run extract:examples
```

Dit pakt alle zip-bestanden uit de map `../examples voor analyse` uit naar `public/packages` en maakt `public/packages/manifest.json`.

## Starten

```bash
npm install
npm run dev
```

Open daarna de URL die Vite toont (meestal `http://localhost:5173`).

## Gebruik Viewer

1. Kies links een pakket.
2. Klik op "Open e-learning".
3. Bekijk de echte e-learning rechts in de player.
4. Eventueel: klik op "Open in nieuw tabblad".

## Gebruik Editor

1. Kies in Viewer de e-learning en klik op "Ga bewerken (tijdelijke clone)".
2. In Editor wordt automatisch een tijdelijke clone-sessie gestart.
3. Pas velden aan met TinyMCE (live preview blijft zichtbaar).
4. Klik op "Klaar met bewerken".
5. Klik daarna op "Maak officieel exportbestand".

### Live bewerken met TinyMCE

- Selecteer een node en kies het tekstveld.
- Bewerk de inhoud in TinyMCE.
- De wijziging wordt direct op het JSON-veld toegepast en geprobeerd live te projecteren in de preview.
- Klik in de preview op een element om direct het gekoppelde page/article/block/component te selecteren.
- Dubbelklik op tekst in de preview om inline te bewerken (Esc annuleert, Ctrl+Enter bevestigt).

Let op: TinyMCE-script wordt geladen vanaf Tiny Cloud CDN met een API-key, dus internettoegang is nodig voor de editor-toolbar.

## Build

```bash
npm run build
```

Productie output komt in `dist/`.

## Validatie op echte voorbeeldpakketten

Controleer alle zips in de map `../examples voor analyse`:

```bash
npm run verify:samples
```

Dit valideert:

- verplichte Adapt-bestanden per taalmap
- parsebare JSON van kernbestanden

## Projectstructuur

- `src/App.tsx`: modus-schakelaar (Viewer/Editor).
- `src/ViewerMode.tsx`: viewer UI met echte Adapt player iframe.
- `src/EditorMode.tsx`: editor UI met tijdelijke clone-sessie en officiële exportflow.
- `scripts/extract-examples.mjs`: unzipt voorbeelden naar statische package-mappen.
- `scripts/verify-samples.mjs`: controleert zip-structuur en JSON-validiteit.
- `src/App.css` en `src/index.css`: layout en styling.

## Bekende aandachtspunten

- Bij wijzigingen in de bron-zipbestanden moet je `npm run extract:examples` opnieuw draaien.
- Sommige browserbeveiligingen kunnen externe links/popups vanuit de player blokkeren.
