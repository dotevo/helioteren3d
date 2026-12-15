# Panel model files (`helioteren.panel/2`)

A panel type is a small JSON file. Load it from the PV builder: **Panel type → Load JSON**.
Every built-in preset (Monofacial, Bifacial TOPCon, Bifacial HJT) is defined the same way
(`src/utils/panelModel.ts`), so a file can do anything a preset can. Loaded models are kept in the
browser (localStorage) and can be exported again with **Save JSON** in the model window.

The model window ("Charts & parameters") plots the incidence-angle curve, power vs ambient
temperature and low-light efficiency, exposes every `param` as a slider, and (for a placed array)
shows monthly yield and annual yield vs temperature shift. Dashed curves are the file's defaults.

## Structure

| field | required | notes |
|---|---|---|
| `schema` | yes | must be `"helioteren.panel/2"` |
| `id` | yes | `a-z 0-9 . _ -`, up to 48 chars; must not equal a built-in id |
| `name` | yes | up to 80 chars |
| `author`, `description` | no | `description` may be a string or `{ "pl": "...", "en": "..." }` |
| `module` | no | `{ wp, widthM, heightM }` (informational) |
| `params` | no | name → `{ value, min, max, step?, unit?, label? }`; each becomes a slider |
| `formulas` | no | any of `iam`, `cellTemp`, `tempFactor`, `lowLight`, `losses` |
| `visual.color` | no | `#rrggbb`, used for the 3D frame and the list dot |

The parameter named **`bifaciality`** (0..1) is special: the application uses it for rear-side
gain from ground-reflected and rear-incident light. Missing or 0 = single-sided panel.

## Pipeline

Geometry, sun position, terrain shading and ground albedo stay in the application. For every time step:

1. `iam` – multiplier for direct light on the front face (default `1`)
2. `cellTemp` – cell temperature in °C (default `tAmb + 25 * poa / 800`)
3. `tempFactor` – multiplier from `tCell` (default `1`)
4. `lowLight` – multiplier from `poa` (default `1`)
5. `losses` – constant multiplier (default `1`)

`power = kWp × poa/1000 × tempFactor × lowLight × losses`

Results must stay inside: `iam` 0..1.2, `tempFactor` and `lowLight` 0..1.5, `losses` 0..1,
`cellTemp` -100..200. A file is checked on load across a grid of inputs and at each parameter's
min/max; if any result is out of range or not finite it is rejected with a message.

## Variables

| name | stages | meaning |
|---|---|---|
| `aoi` | all | angle of incidence on the front face, deg |
| `tilt`, `azimuth` | all | panel tilt / azimuth, deg |
| `sunAlt`, `sunAz` | all | sun altitude / azimuth, deg |
| `month`, `elevation`, `albedo`, `dni` | all | month 0..11, ground elevation m, albedo 0..1, direct normal irradiance W/m² |
| `poa`, `tAmb` | cellTemp, tempFactor, lowLight | plane-of-array irradiance (incl. rear gain), ambient temperature °C |
| `tCell` | tempFactor, lowLight | cell temperature from `cellTemp` |
| your `params` | all | names from `params` |

## Expression language

Numbers, variables, `+ - * / ^`, comparisons, `&& || !`, parentheses and these functions:
`sin cos tan asin acos atan atan2 abs sqrt exp log pow min max clamp if(c,a,b)` and
`interp(x, [xs...], [ys...])` (linear, clamped; tables are number literals, xs increasing).
Trigonometric functions use **degrees**. Both branches of `if` are always evaluated.

Formulas are compiled by a small whitelist parser (`src/utils/panelExpr.ts`) - never `eval`.
No property access, strings, loops or globals; length (600 chars), nesting and size are capped.

## Temperature in the ideal-sky mode

Without measured weather the ambient temperature is a simple climatology from latitude and
elevation (`ambientTempClimatologyC` in `solarMath.ts`: annual mean, seasonal swing, daily cycle at
15:00, -6.5 K/km). The slider "Ambient temperature shift" (stored per array as `tempOffsetC`)
moves it up or down so you can see how a panel's temperature coefficient affects yield.

See `examples/panel-example.json`.

## Real-year weather, mounting and module heating

New formula variables (stage `cellTemp`): `wind` (m/s at the module), `u0`, `u1` (heat-loss
coefficients of the mounting). The built-in models use the Faiman model:

    cellTemp = tAmb + poa / (u0 + u1 * wind)

so the same panel file behaves differently on a canopy and on a roof. Older files that use their own
formula (for example NOCT based) keep working - they simply ignore the new variables.

Mounting presets (engineering estimates, Faiman u0 / u1): open canopy 25 / 6.84, flat roof racking 23 / 6,
pitched roof above tiles 22 / 5, roof close to surface 18 / 3, roof-integrated 14 / 1.5. In the panel
"Mounting & module heating" the heating at 1000 W/m2 and 1 m/s and the wind cooling can be set with sliders.

In **Real year** mode the simulation uses hourly Open-Meteo archive data (irradiance, cloud cover,
temperature, wind): Hay-Davies transposition, terrain horizon applied to beam and sky-diffuse light.
Data are cached in the browser (IndexedDB) per about 11 x 11 km (0.1 deg) cell and year, so points within one cell, or
a reload, cause no new request. The source grid is coarser (ERA5 about 25 km, IFS about 9 km), so the
11 km cell only limits the number of requests - it does not add resolution.
Weather can be exported / imported as `helioteren.weather/1` JSON (raw Open-Meteo archive JSON is accepted too).

The "Irradiance data" section of the first panel (independent of PV arrays) switches between ideal sky and a real
year. The weather location is the selected point, otherwise the terrain centre, otherwise the view centre. Nothing is
downloaded automatically: when a 11 km cell has no cached data a notice with a download button is shown and the ideal
sky is used meanwhile. All cells present in the browser cache are outlined lightly on the map.

Several years of the same cell can be downloaded at once; the chart window then compares them (annual and monthly
irradiation, cloud, temperature, array yield). The **typical year** option builds a year from real months: for every
calendar month the real month whose GHI is closest to the multi-year median is used, so days keep their true hourly shape.

**Weather map overlay** (GPU layers -> "Weather"): annual irradiation on the horizontal plane from the selected real
year (or the typical year) for the whole terrain. Per month and clock hour the shading of every pixel is multiplied by the
direct light that really arrived at that clock hour, so the time-of-day pattern of the weather is preserved; the diffuse
part is added as annual diffuse x sky view factor of the pixel. The data come from the cell at the terrain centre.
