# License notes — read before selling TOPOX

TOPOX's own code in this repository is yours. The third-party pieces it
uses carry their own licenses:

## ⚠️ LibreDWG (DWG → DXF conversion) — GPL

DWG files are converted in the browser by
[`@mlightcad/libredwg-web`](https://www.npmjs.com/package/@mlightcad/libredwg-web),
a WebAssembly build of **GNU LibreDWG**, loaded at runtime from CDN
(jsDelivr/unpkg, pinned `@0.10.0` in `src/dwg.ts`).

LibreDWG is licensed under the **GNU General Public License (GPLv3)**.
That has real consequences for a paid, closed-source product:

- Distributing a product that incorporates GPL code generally requires
  offering the corresponding source code of the combined work under GPL.
- Loading it from a CDN at runtime does **not** automatically remove
  that obligation — this is a legal question, not a technical trick.

Before charging money, pick one:

1. **Open-source TOPOX under GPL** (then LibreDWG is fine as-is), or
2. **Replace the DWG engine** with a commercially licensed one
   (e.g. ODA Drawings SDK, Autodesk Platform Services), or
3. **Move DWG conversion to a separate server-side service** and get
   legal advice on the boundary, or
4. Drop DWG import and keep DXF only (the DXF parser in `src/dxf.ts`
   is original TOPOX code with no GPL dependency).

This note is a warning, not legal advice.

## Permissive components (keep attribution)

| Component | Use | License |
|---|---|---|
| React / React DOM | UI | MIT |
| Lucide (`lucide-react`) | icons | ISC |
| TanStack Query | data fetching state | MIT |
| Tailwind CSS | styling | MIT |
| Vite | build tool | MIT |
| PDF.js (`pdfjs-dist`, CDN) | PDF viewing | Apache-2.0 |
| Tesseract.js (CDN) | OCR of point tables | Apache-2.0 |
| IBM Plex Sans Arabic (bundled fonts) | typeface | SIL OFL 1.1 |

Keep this file (or an equivalent credits screen) in the product.
