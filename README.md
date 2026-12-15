# HelioTeren 3D

Interactive 3D solar terrain map with GPU-computed mountain shadows, annual
irradiance profiles and photovoltaic array yield simulation.

Stack: **React 19, Vite, TypeScript, Tailwind CSS 4, three.js**.

The app is fully static. Elevation data (AWS Terrarium), basemap tiles
(OSM / OpenTopoMap / ESRI) and geocoding (Nominatim) are fetched directly from
the browser, with no backend of its own.

## Features worth knowing

- **Calculation area:** draw a rectangle on the map ("Select area on map") to choose exactly
  what is computed, instead of relying on the visible map. The rectangle is axis-aligned
  (north-up), because the elevation grid is.
- **Panel models:** panel types are data (`helioteren.panel/2` JSON): parameters, formulas for
  incidence-angle response, cell temperature, low-light efficiency and losses. Load your own from a
  file, inspect curves and tweak parameters / ambient temperature with sliders. See
  [docs/PANELS.md](docs/PANELS.md) and `examples/panel-example.json`.
- **Local cache (IndexedDB):** elevation tiles, basemap tiles and the annual shadow map are
  stored in the browser, so re-downloading an area, panning back, or reloading the page does
  not hit the network or recompute the 12-pass GPU bake. Usage is shown in the terrain
  section and can be cleared there. Daily maps are cached in memory only (a single cheap pass).
- **Progress:** downloading, terrain building and the annual GPU bake show progress bars.
- **Mobile:** below 1024 px the panels become bottom sheets and the map stays visible.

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

- **Real-year weather mode**: hourly Open-Meteo data cached per 11 km cell in the browser, cloud/temperature charts, configurable module heating for canopy vs roof mounting (see `docs/PANELS.md`).
