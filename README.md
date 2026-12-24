# TOPOX · مسّاحي

One Platform. All Surveying Solutions.

Standalone Vite + React + TypeScript build of the TOPOX topographic
surveyor app: projects, clients, 33 survey calculators, Mini CAD,
DXF/DWG reader with measuring and layers, quantities, equipment,
benchmarks, site notes, sketches, library files and PDF/Excel reports.
Arabic (RTL) / French / English. Data is stored on-device
(localStorage + IndexedDB); no backend or env vars required.

**الدليل الكامل بالعربية (النشر على GitHub + Vercel خطوة بخطوة):
[README-AR.md](README-AR.md)**

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + production build into dist/
bun test         # 108 golden tests
```

Deploy: push to GitHub, import the repo in Vercel (framework: Vite,
build: `npm run build`, output: `dist`, no environment variables).

⚠️ Before selling: the DWG engine is LibreDWG (GPL) — see
[LICENSE-NOTES.md](LICENSE-NOTES.md).
