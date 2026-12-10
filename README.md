# HelioTeren 3D

Interactive 3D solar terrain map with GPU-computed mountain shadows, annual
irradiance profiles and photovoltaic array yield simulation.

Stack: **React 19, Vite, TypeScript, Tailwind CSS 4, three.js**.

The app is fully static. Elevation data (AWS Terrarium), basemap tiles
(OSM / OpenTopoMap / ESRI) and geocoding (Nominatim) are fetched directly from
the browser, with no backend of its own.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into ./dist
npm run preview    # serve the production build locally
```

Requires Node.js >= 20.19 (22 recommended).

## Deployment

`.github/workflows/deploy.yml` builds the project and publishes `dist/` to
GitHub Pages. The Vite `base` is `./`, so the build works from any sub-path.

## External services

OSM tiles and Nominatim have usage policies intended for light, interactive
traffic. For heavier use, switch to a dedicated tile provider by editing the
URLs in `src/utils/remoteTiles.ts`.
