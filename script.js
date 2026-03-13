/* ═══════════════════════════════════════════════════════════════
   AETHER WEATHER  ·  script.js
   ─────────────────────────────────────────────────────────────
   Sections:
     1.  WMO Weather Code Map
     2.  API & Geocoding (no-failure fetch)
     3.  Utility Helpers
     4.  Scene / Animation Engine
     5.  UI Renderer
     6.  State / Loading / Error helpers
     7.  Event Handlers & Boot
═══════════════════════════════════════════════════════════════ */

'use strict';

/* ─────────────────────────────────────────────────────────────
   1.  WMO WEATHER CODE MAP  ← DO NOT MODIFY
   Maps every Open-Meteo WMO code to a label, emoji icon
   and the scene-engine mode string.
───────────────────────────────────────────────────────────── */
const WMO = {
  0:  { label: 'Clear Sky',              icon: '☀️',  mode: 'clear'  },
  1:  { label: 'Mainly Clear',           icon: '🌤️', mode: 'clear'  },
  2:  { label: 'Partly Cloudy',          icon: '⛅',  mode: 'cloudy' },
  3:  { label: 'Overcast',               icon: '☁️',  mode: 'cloudy' },
  45: { label: 'Fog',                    icon: '🌫️', mode: 'fog'    },
  48: { label: 'Depositing Rime Fog',    icon: '🌫️', mode: 'fog'    },
  51: { label: 'Light Drizzle',          icon: '🌦️', mode: 'rain'   },
  53: { label: 'Drizzle',                icon: '🌦️', mode: 'rain'   },
  55: { label: 'Dense Drizzle',          icon: '🌧️', mode: 'rain'   },
  61: { label: 'Slight Rain',            icon: '🌧️', mode: 'rain'   },
  63: { label: 'Rain',                   icon: '🌧️', mode: 'rain'   },
  65: { label: 'Heavy Rain',             icon: '🌧️', mode: 'rain'   },
  71: { label: 'Slight Snow',            icon: '🌨️', mode: 'snow'   },
  73: { label: 'Snow',                   icon: '❄️',  mode: 'snow'   },
  75: { label: 'Heavy Snow',             icon: '❄️',  mode: 'snow'   },
  77: { label: 'Snow Grains',            icon: '🌨️', mode: 'snow'   },
  80: { label: 'Slight Showers',         icon: '🌦️', mode: 'rain'   },
  81: { label: 'Showers',                icon: '🌧️', mode: 'rain'   },
  82: { label: 'Violent Showers',        icon: '⛈️',  mode: 'storm'  },
  85: { label: 'Slight Snow Showers',    icon: '🌨️', mode: 'snow'   },
  86: { label: 'Heavy Snow Showers',     icon: '❄️',  mode: 'snow'   },
  95: { label: 'Thunderstorm',           icon: '⛈️',  mode: 'storm'  },
  96: { label: 'Thunderstorm with Hail', icon: '⛈️',  mode: 'storm'  },
  99: { label: 'Heavy Thunderstorm',     icon: '🌩️', mode: 'storm'  },
};

/* ─────────────────────────────────────────────────────────────
   2.  API & GEOCODING  ← DO NOT MODIFY
   All URLs use HTTPS. City names are encodeURIComponent-encoded.
   Every fetch is wrapped in try/catch with descriptive errors.
   Geolocation falls back to London if permission is denied.
───────────────────────────────────────────────────────────── */

/** Fallback city used when geolocation is denied or unavailable */
const GEO_FALLBACK = { name: 'London', country: 'GB', lat: 51.5085, lon: -0.1257 };

/**
 * Geocode a city name → { latitude, longitude, name, country_code }
 * Uses the Open-Meteo geocoding API (HTTPS).
 * @param {string} city
 * @returns {Promise<object>}
 */
async function geocodeCity(city) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name',     encodeURIComponent(city));
  url.searchParams.set('count',    '1');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format',   'json');

  let response;
  try {
    response = await fetch(url.toString());
  } catch {
    throw new Error('Network error — check your internet connection.');
  }

  if (!response.ok) {
    throw new Error(`Geocoding service error (${response.status}).`);
  }

  const data = await response.json();

  if (!data.results || data.results.length === 0) {
    throw new Error(`"${city}" not found — try a different spelling or add the country.`);
  }

  return data.results[0]; // { latitude, longitude, name, country_code, … }
}

/**
 * Reverse-geocode coordinates → { city, countryCode }
 * Uses Nominatim (OpenStreetMap). Falls back gracefully.
 * @param {number} lat
 * @param {number} lon
 * @returns {Promise<{ city: string, countryCode: string }>}
 */
async function reverseGeocode(lat, lon) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`;
    const response = await fetch(url, {
      headers: { 'Accept-Language': 'en' }
    });
    if (!response.ok) throw new Error();
    const data  = await response.json();
    const addr  = data.address || {};
    const city  = addr.city || addr.town || addr.village || addr.county || 'My Location';
    const cc    = (addr.country_code || '').toUpperCase();
    return { city, countryCode: cc };
  } catch {
    // Reverse geocode failure is non-fatal — just show coords
    return { city: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, countryCode: '' };
  }
}

/**
 * Fetch full weather data from Open-Meteo (HTTPS).
 * Requests current + 7-day daily + 24 h hourly in one call.
 * @param {number} lat
 * @param {number} lon
 * @returns {Promise<object>}
 */
async function fetchWeather(lat, lon) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  const params = {
    latitude:         lat,
    longitude:        lon,
    current:          [
      'temperature_2m', 'relative_humidity_2m', 'apparent_temperature',
      'weather_code', 'wind_speed_10m', 'wind_direction_10m',
      'wind_gusts_10m', 'surface_pressure', 'visibility'
    ].join(','),
    hourly:           'temperature_2m,weather_code,precipitation_probability',
    daily:            [
      'weather_code', 'temperature_2m_max', 'temperature_2m_min',
      'sunrise', 'sunset', 'precipitation_probability_max', 'wind_speed_10m_max'
    ].join(','),
    wind_speed_unit:  'kmh',
    timezone:         'auto',
    forecast_days:    '7',
  };

  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  let response;
  try {
    response = await fetch(url.toString());
  } catch {
    throw new Error('Network error — could not reach weather service.');
  }

  if (!response.ok) {
    throw new Error(`Weather service error (${response.status}). Please try again.`);
  }

  const data = await response.json();

  // Sanity-check the shape we need
  if (!data.current || !data.hourly || !data.daily) {
    throw new Error('Unexpected response from weather service.');
  }

  return data;
}

/* ─────────────────────────────────────────────────────────────
   3.  UTILITY HELPERS
───────────────────────────────────────────────────────────── */

/** Random float in [min, max) */
const rand  = (min, max) => Math.random() * (max - min) + min;

/** Create a DOM element with inline styles and optional class list */
function mkEl(tag, styles = {}, classes = []) {
  const el = document.createElement(tag);
  Object.assign(el.style, styles);
  classes.forEach(c => el.classList.add(c));
  return el;
}

/** Compass direction from bearing degrees */
function windDir(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

/** True if local time at timezone is between 20:00 and 05:59 */
function isNight(tz) {
  try {
    const h = +new Intl.DateTimeFormat('en', {
      timeZone: tz, hour: 'numeric', hour12: false
    }).format(new Date());
    return h < 6 || h >= 20;
  } catch {
    return false;
  }
}

/** Format ISO datetime to "9 AM", "12 PM", etc. in a given timezone */
function fmtHour(isoStr, tz) {
  return new Date(isoStr)
    .toLocaleString('en-US', { timeZone: tz, hour: 'numeric', hour12: true })
    .replace(':00', '');
}

/** Format ISO date as "Today" / "Tomorrow" / weekday name */
function fmtDay(isoStr, tz, idx) {
  if (idx === 0) return 'Today';
  if (idx === 1) return 'Tomorrow';
  return new Date(isoStr).toLocaleDateString('en-US', {
    timeZone: tz, weekday: 'long'
  });
}

/** Format ISO datetime as "9:45 AM" */
function fmtTime(isoStr, tz) {
  return new Date(isoStr).toLocaleString('en-US', {
    timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true
  });
}

/* ─────────────────────────────────────────────────────────────
   4.  SCENE / ANIMATION ENGINE
   ─────────────────────────────────────────────────────────────
   DOM references (populated after DOMContentLoaded)
───────────────────────────────────────────────────────────── */
let stageEl    = null;  // #scene-stage
let appShell   = null;  // #app-shell
let _liTimer   = null;  // handle for lightning reschedule timeout

/* ─────────────────────────────────────────────────────────────
   LAST-RENDER STATE  — cached so save/unsave can re-render
   without a new network request.
───────────────────────────────────────────────────────────── */
let lastWxState = null; // { wx, name, country }

/* ─────────────────────────────────────────────────────────────
   SAVED CITIES  — persisted to localStorage as an array of
   { name, country } objects. No lat/lon stored; we re-geocode
   on load so coordinates stay fresh.
───────────────────────────────────────────────────────────── */
let savedCities = (() => {
  try {
    return JSON.parse(localStorage.getItem('aether_saved') || '[]');
  } catch {
    return [];
  }
})();

/** Persist the current savedCities array to localStorage */
function persistSaved() {
  try {
    localStorage.setItem('aether_saved', JSON.stringify(savedCities));
  } catch { /* storage full or blocked — silently ignore */ }
}

/** True if a city name is currently saved (case-insensitive) */
function isSaved(name) {
  return savedCities.some(c => c.name.toLowerCase() === name.toLowerCase());
}

/**
 * Add or remove a city from the saved list, then re-render the
 * sidebar and refresh the hero save-button state (no fetch needed).
 * @param {{ name: string, country: string }} cityObj
 */
function toggleSaveCity(cityObj) {
  const idx = savedCities.findIndex(
    c => c.name.toLowerCase() === cityObj.name.toLowerCase()
  );

  if (idx === -1) {
    savedCities.push({ name: cityObj.name, country: cityObj.country });
  } else {
    savedCities.splice(idx, 1);
  }

  persistSaved();
  renderSavedCities();

  // Refresh save button in hero without re-fetching weather
  if (lastWxState) {
    updateSaveButton(lastWxState.name);
  }
}

/**
 * Update only the save button text/state in the existing hero card.
 * Much cheaper than a full renderUI call.
 * @param {string} name
 */
function updateSaveButton(name) {
  const btn = document.getElementById('saveCityBtn');
  if (!btn) return;
  const saved = isSaved(name);
  btn.textContent = saved ? '★ Saved' : '☆ Save';
  btn.classList.toggle('saved', saved);
  btn.setAttribute('aria-label', saved ? `Unsave ${name}` : `Save ${name}`);
}

/**
 * Re-render the saved cities sidebar list using event delegation
 * (no inline onclick attributes = no XSS risk).
 */
function renderSavedCities() {
  const list     = document.getElementById('savedCitiesList');
  const empty    = document.getElementById('savedEmpty');
  const countEl  = document.getElementById('savedCount');
  if (!list) return;

  // Update count badge
  if (countEl) countEl.textContent = savedCities.length > 0 ? savedCities.length : '';

  if (savedCities.length === 0) {
    list.innerHTML = '';
    if (empty) {
      empty.style.display = '';
      list.appendChild(empty);
    }
    return;
  }

  if (empty) empty.style.display = 'none';

  list.innerHTML = savedCities.map((c, i) => `
    <div
      class="saved-item${lastWxState?.name?.toLowerCase() === c.name.toLowerCase() ? ' active' : ''}"
      data-city-index="${i}"
      role="button"
      tabindex="0"
      aria-label="Load weather for ${escHtml(c.name)}"
    >
      <div class="saved-item-info">
        <div class="saved-item-name">${escHtml(c.name)}</div>
        <div class="saved-item-country">${escHtml(c.country)}</div>
      </div>
      <button
        class="saved-del-btn"
        data-del-index="${i}"
        aria-label="Remove ${escHtml(c.name)} from saved cities"
        title="Remove"
      >✕</button>
    </div>
  `).join('');
}

/** Initialise sidebar on page load */
function initSavedCities() {
  renderSavedCities();

  // Single delegated listener on the list container
  const list = document.getElementById('savedCitiesList');
  if (!list) return;

  list.addEventListener('click', async (e) => {
    // ── Delete button ──
    const delBtn = e.target.closest('[data-del-index]');
    if (delBtn) {
      e.stopPropagation();
      const idx = parseInt(delBtn.dataset.delIndex, 10);
      if (!isNaN(idx) && savedCities[idx]) {
        const cityObj = savedCities[idx];
        savedCities.splice(idx, 1);
        persistSaved();
        renderSavedCities();
        if (lastWxState) updateSaveButton(lastWxState.name);
      }
      return;
    }

    // ── City row click → load weather ──
    const item = e.target.closest('[data-city-index]');
    if (item) {
      const idx = parseInt(item.dataset.cityIndex, 10);
      if (!isNaN(idx) && savedCities[idx]) {
        await loadSavedCity(savedCities[idx]);
      }
    }
  });

  // Keyboard accessibility for city rows
  list.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const item = e.target.closest('[data-city-index]');
    if (item) {
      e.preventDefault();
      const idx = parseInt(item.dataset.cityIndex, 10);
      if (!isNaN(idx) && savedCities[idx]) {
        await loadSavedCity(savedCities[idx]);
      }
    }
  });
}

/**
 * Load weather for a saved { name, country } city object.
 * Re-geocodes to get fresh coordinates.
 */
async function loadSavedCity(cityObj) {
  showLoading(`Loading <strong>${escHtml(cityObj.name)}</strong>…`);
  try {
    const loc = await geocodeCity(cityObj.name);
    const wx  = await fetchWeather(loc.latitude, loc.longitude);
    renderUI(wx, loc.name, (loc.country_code || cityObj.country || '').toUpperCase());
  } catch (err) {
    showError(err.message);
  }
}

/**
 * Remove all injected particle elements and clear pending timers.
 * Must be called before every new scene to prevent memory leaks
 * or overlapping animation layers.
 */
function clearScene() {
  if (!stageEl) return;
  while (stageEl.firstChild) stageEl.removeChild(stageEl.firstChild);
  if (appShell) appShell.style.animation = '';
  if (_liTimer) {
    clearTimeout(_liTimer);
    _liTimer = null;
  }
}

/**
 * Main dispatch — selects and renders the correct atmospheric scene.
 * @param {string}  mode   - 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog'
 * @param {boolean} night  - whether local time is night
 */
function renderWeatherAnimation(mode, night = false) {
  clearScene();

  switch (mode) {
    case 'clear':  night ? sceneNight() : sceneDay();   break;
    case 'cloudy': sceneCloudy(false);                  break;
    case 'rain':   sceneRain(false);                    break;
    case 'storm':  sceneStorm();                        break;
    case 'snow':   sceneSnow();                         break;
    case 'fog':    sceneFog();                          break;
    default:       sceneDay();
  }
}

/* ── SCENE: Clear Day ───────────────────────────────────────
   A large radial "sun" glow in the top-right that pulses softly.
   Background: vibrant sky-blue gradient.
──────────────────────────────────────────────────────────── */
function sceneDay() {
  appShell.style.background =
    'linear-gradient(145deg, #1565c0 0%, #1e88e5 38%, #64b5f6 78%, #a5d8f8 100%)';

  // Outer warm halo
  stageEl.appendChild(mkEl('div', {
    position:   'absolute',
    top:        '-130px',
    right:      '-130px',
    width:      '500px',
    height:     '500px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(255,235,100,.18) 0%, transparent 65%)',
    animation:  'sunPulse 5s ease-in-out infinite reverse',
    willChange: 'transform, opacity',
  }));

  // Sun core
  stageEl.appendChild(mkEl('div', {
    position:   'absolute',
    top:        '-70px',
    right:      '-70px',
    width:      '320px',
    height:     '320px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(255,225,60,.95) 0%, rgba(255,170,20,.7) 45%, transparent 72%)',
    filter:     'blur(1.5px)',
    animation:  'sunPulse 4s ease-in-out infinite',
    willChange: 'transform, opacity',
  }));

  // Bottom horizon shimmer
  stageEl.appendChild(mkEl('div', {
    position:   'absolute',
    bottom:     '0',
    left:       '0',
    right:      '0',
    height:     '30%',
    background: 'linear-gradient(to top, rgba(100,181,246,.15), transparent)',
  }));
}

/* ── SCENE: Clear Night ─────────────────────────────────────
   55 individually twinkling star particles + glowing moon.
   Background: deep midnight-blue gradient.
──────────────────────────────────────────────────────────── */
function sceneNight() {
  appShell.style.background =
    'linear-gradient(145deg, #020a14 0%, #061428 45%, #0a2040 100%)';

  // 55 stars — sizes and twinkle durations randomised
  for (let i = 0; i < 55; i++) {
    const sz = rand(1, 3.8);
    stageEl.appendChild(mkEl('div', {
      position:     'absolute',
      left:         rand(0, 100) + '%',
      top:          rand(0, 78)  + '%',
      width:        sz + 'px',
      height:       sz + 'px',
      borderRadius: '50%',
      background:   'white',
      // CSS custom props consumed by @keyframes twinkle
      '--tw-hi':    rand(.55, 1),
      '--tw-lo':    rand(.05, .25),
      animation:    `twinkle ${rand(2, 5.5).toFixed(2)}s ${rand(0, 4).toFixed(2)}s ease-in-out infinite`,
      willChange:   'opacity, transform',
    }));
  }

  // Moon outer halo
  stageEl.appendChild(mkEl('div', {
    position:     'absolute',
    top:          '30px',
    right:        '50px',
    width:        '180px',
    height:       '180px',
    borderRadius: '50%',
    background:   'radial-gradient(circle, rgba(180,210,255,.07) 0%, transparent 70%)',
    animation:    'moonGlow 5s ease-in-out infinite',
    willChange:   'box-shadow',
  }));

  // Moon body
  stageEl.appendChild(mkEl('div', {
    position:     'absolute',
    top:          '65px',
    right:        '90px',
    width:        '85px',
    height:       '85px',
    borderRadius: '50%',
    background:   'radial-gradient(circle at 38% 35%, #e8eeff, #b0c8f0)',
    animation:    'moonGlow 5s ease-in-out infinite',
    willChange:   'box-shadow',
  }));
}

/* ── SCENE: Cloudy (used standalone and as base for Rain/Storm) ──
   7 blurred cloud blobs at different depths/speeds — parallax.
   Foreground (small blur, fast) vs background (heavy blur, slow).
   @param {boolean} dark - use storm-dark cloud palette
──────────────────────────────────────────────────────────── */
function sceneCloudy(dark = false) {
  if (!dark) {
    appShell.style.background =
      'linear-gradient(145deg, #374858 0%, #4e6070 40%, #7a8e9a 100%)';
  }

  /*
    Columns: [top%, left%, width-vw, height-vh, opacity, blur-px, anim-dur-s, delay-s]
    Layers go from background (index 0, heavy blur, slow, low opacity)
    to foreground (index 6, sharp, fast, higher opacity) → parallax.
  */
  const layers = [
    [3,  -25, 80, 28, .28, 28, 62,   0],   // background, very slow
    [1,   75, 65, 24, .20, 24, 78, -22],   // background, offset start
    [11,  -8, 95, 34, .40, 18, 48, -12],   // mid-ground
    [9,   55, 78, 27, .28, 26, 55, -38],   // mid-ground, offset
    [20, -12, 58, 22, .50, 12, 38,  -6],   // foreground start
    [17,  62, 70, 26, .46, 14, 32, -18],   // foreground
    [26,  22, 85, 32, .60,  8, 28,  -9],   // foreground, fastest
  ];

  layers.forEach(([t, l, w, h, op, bl, dur, del], i) => {
    // Pick one of the 5 cDrift keyframes for the parallax spread
    const driftAnim = `cDrift${Math.min((i % 5) + 1, 5)}`;
    const bg = dark
      ? `rgba(20, 35, 52, ${(op + .2).toFixed(2)})`
      : `rgba(255, 255, 255, ${(op + .15).toFixed(2)})`;

    stageEl.appendChild(mkEl('div', {
      position:     'absolute',
      top:          t + '%',
      left:         l + '%',
      width:        w + 'vw',
      height:       h + 'vh',
      borderRadius: '50%',
      background:   bg,
      filter:       `blur(${bl}px)`,
      opacity:      op,
      zIndex:       i + 1,
      animation:    `${driftAnim} ${dur}s ${del}s linear infinite`,
      willChange:   'transform',
    }));
  });
}

/* ── SCENE: Rain ────────────────────────────────────────────
   Dark cloud base + 120 thin, tilted rain-streak divs.
   Each streak has randomised length, width, speed, and
   horizontal wind-drift (CSS custom prop --rd).
   @param {boolean} stormBase - if true, skip setting bg (storm sets it)
──────────────────────────────────────────────────────────── */
function sceneRain(stormBase = false) {
  if (!stormBase) {
    appShell.style.background =
      'linear-gradient(145deg, #141e2c 0%, #243040 50%, #34485a 100%)';
  }

  // Render dark cloud layer behind the rain
  sceneCloudy(true);

  // 120 rain streaks — all GPU-composited (transform + opacity only)
  for (let i = 0; i < 120; i++) {
    const len   = rand(14, 30);      // streak length px
    const w     = rand(1, 2.2);      // streak width px
    const dur   = rand(.5, 1.05);    // fall duration s
    const drift = rand(-55, -12);    // horizontal wind drift px (always left = negative)

    stageEl.appendChild(mkEl('div', {
      position:     'absolute',
      left:         rand(-5, 106) + '%',
      top:          rand(-20, 5)  + '%',
      width:        w   + 'px',
      height:       len + 'px',
      '--rd':       drift + 'px',
      borderRadius: '2px',
      background:   `linear-gradient(to bottom, transparent, rgba(180,215,255,${rand(.38,.72).toFixed(2)}))`,
      // 10-degree tilt simulates wind angle
      transform:    `rotate(${rand(-12, -5).toFixed(1)}deg)`,
      animation:    `rainFall ${dur.toFixed(2)}s ${rand(-dur, 0).toFixed(2)}s linear infinite`,
      willChange:   'transform, opacity',
    }));
  }
}

/* ── SCENE: Thunderstorm ────────────────────────────────────
   Builds on the rain scene, adds a `.lightning-overlay` element
   whose CSS animation duration is randomised by JS for organic
   irregularity. A recurring setTimeout reschedules the interval
   so no two flashes look the same.
──────────────────────────────────────────────────────────── */
function sceneStorm() {
  appShell.style.background =
    'linear-gradient(145deg, #0a1018 0%, #141e2c 50%, #1c2a3a 100%)';

  // Rain particles (stormBase=true skips bg overwrite)
  sceneRain(true);

  // Lightning flash overlay — duration set via CSS custom property
  const overlay = mkEl('div', {
    '--li': rand(4, 10).toFixed(1) + 's'
  }, ['lightning-overlay']);
  stageEl.appendChild(overlay);

  // Periodically randomise the flash interval for organic feel
  function reschedule() {
    overlay.style.setProperty('--li', rand(3.5, 11).toFixed(1) + 's');
    _liTimer = setTimeout(reschedule, rand(5000, 14000));
  }
  _liTimer = setTimeout(reschedule, rand(5000, 14000));
}

/* ── SCENE: Snow ────────────────────────────────────────────
   Light, frosty background + 65 circular white particles.
   Each flake has a randomised horizontal sway (--sw, ±)
   to simulate the sine-wave float of real snowfall.
──────────────────────────────────────────────────────────── */
function sceneSnow() {
  appShell.style.background =
    'linear-gradient(145deg, #c4d4e2 0%, #d8e8f0 50%, #ecf4f8 100%)';

  for (let i = 0; i < 65; i++) {
    const sz   = rand(3, 10);
    const dur  = rand(5, 13);
    // Alternate sway direction; magnitude 18–62 px
    const sw   = (Math.random() > .5 ? 1 : -1) * rand(18, 62);

    stageEl.appendChild(mkEl('div', {
      position:     'absolute',
      left:         rand(0, 100) + '%',
      top:          rand(-12, 2) + '%',
      width:        sz + 'px',
      height:       sz + 'px',
      '--sw':       sw + 'px',
      borderRadius: '50%',
      background:   `rgba(255,255,255,${rand(.6, .92).toFixed(2)})`,
      filter:       `blur(${rand(.3, 1.4).toFixed(2)}px)`,
      animation:    `snowFall ${dur.toFixed(1)}s ${rand(-dur, 0).toFixed(2)}s ease-in-out infinite`,
      willChange:   'transform, opacity',
    }));
  }
}

/* ── SCENE: Fog / Mist ──────────────────────────────────────
   6 large, heavily blurred elliptical fog banks that drift
   very slowly in alternating directions at very low opacity.
──────────────────────────────────────────────────────────── */
function sceneFog() {
  appShell.style.background =
    'linear-gradient(145deg, #7a8a96 0%, #9aaab6 50%, #b8c8d4 100%)';

  /*
    Columns: [top%, left%, width-vw, height-vh, opacity, blur-px, dur-s, animName]
    fogL = drifts left→right; fogR = drifts right→left
  */
  const banks = [
    [ 8, -35, 160, 38, .15, 75, 24, 'fogL'],
    [22, -25, 148, 35, .11, 65, 30, 'fogR'],
    [36, -40, 170, 42, .17, 85, 20, 'fogL'],
    [50, -30, 140, 36, .09, 60, 34, 'fogR'],
    [63, -35, 165, 44, .13, 78, 22, 'fogL'],
    [76, -25, 155, 40, .08, 70, 38, 'fogR'],
  ];

  banks.forEach(([t, l, w, h, op, bl, dur, anim]) => {
    stageEl.appendChild(mkEl('div', {
      position:     'absolute',
      top:          t  + '%',
      left:         l  + '%',
      width:        w  + 'vw',
      height:       h  + 'vh',
      '--fo':       op,
      borderRadius: '50%',
      background:   'rgba(200, 215, 225, 1)',
      filter:       `blur(${bl}px)`,
      opacity:      op,
      animation:    `${anim} ${dur}s ease-in-out infinite`,
      willChange:   'transform, opacity',
    }));
  });
}

/* ─────────────────────────────────────────────────────────────
   5.  UI RENDERER  — builds the full DOM for a weather response
───────────────────────────────────────────────────────────── */

/** Renders all weather UI sections into #content */
function renderUI(wx, locName, locCountry) {
  // ── Cache for save-toggle re-renders ──
  lastWxState = { wx, name: locName, country: locCountry };

  const c   = wx.current;
  const tz  = wx.timezone;
  const wmo = WMO[c.weather_code] || { label: 'Unknown', icon: '🌡️', mode: 'clear' };

  // ── Theme: snow flips to dark-text light mode ──
  const isSnow = wmo.mode === 'snow';
  appShell.classList.toggle('snow-mode', isSnow);

  // ── Trigger background scene ──
  renderWeatherAnimation(wmo.mode, isNight(tz));

  // ── Current time string ──
  const nowStr = new Date().toLocaleString('en-US', {
    timeZone: tz,
    weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true
  });

  // ── Build hourly data: next 24 h from current index ──
  const nowIdx = (() => {
    const prefix = new Date().toISOString().slice(0, 13); // "YYYY-MM-DDTHH"
    return wx.hourly.time.findIndex(t => t.startsWith(prefix));
  })();
  const hStart = Math.max(0, nowIdx < 0 ? 0 : nowIdx);

  const hourly = Array.from({ length: 24 }, (_, i) => hStart + i)
    .filter(i => i < wx.hourly.time.length)
    .map((i, slotIdx) => ({
      time: fmtHour(wx.hourly.time[i], tz),
      icon: (WMO[wx.hourly.weather_code[i]] || { icon: '🌡️' }).icon,
      temp: Math.round(wx.hourly.temperature_2m[i]),
      rain: wx.hourly.precipitation_probability[i],
      now:  slotIdx === 0,
    }));

  // ── Build daily data: normalise temps for bar rendering ──
  const allTemps  = [...wx.daily.temperature_2m_max, ...wx.daily.temperature_2m_min];
  const globalMin = Math.min(...allTemps);
  const globalMax = Math.max(...allTemps);
  const tempRange = globalMax - globalMin || 1;

  const daily = wx.daily.time.map((t, i) => ({
    day:  fmtDay(t, tz, i),
    icon: (WMO[wx.daily.weather_code[i]] || { icon: '🌡️' }).icon,
    desc: (WMO[wx.daily.weather_code[i]] || { label: '—' }).label,
    hi:   Math.round(wx.daily.temperature_2m_max[i]),
    lo:   Math.round(wx.daily.temperature_2m_min[i]),
    rain: wx.daily.precipitation_probability_max[i],
    barL: ((wx.daily.temperature_2m_min[i] - globalMin) / tempRange * 100).toFixed(1),
    barW: ((wx.daily.temperature_2m_max[i] - wx.daily.temperature_2m_min[i]) / tempRange * 100).toFixed(1),
  }));

  const sunrise = fmtTime(wx.daily.sunrise[0], tz);
  const sunset  = fmtTime(wx.daily.sunset[0],  tz);

  // ── Refresh sidebar active highlight ──
  renderSavedCities();

  // ── Inject HTML ──
  const alreadySaved = isSaved(locName);
  document.getElementById('content').innerHTML = `

    <!-- ── CURRENT WEATHER HERO ──────────────────── -->
    <div class="glass hero-card">
      <div class="hero-upper">
        <div>
          <div class="loc-name-row">
            <span class="loc-name">${escHtml(locName)}</span>
            <button
              class="save-city-btn${alreadySaved ? ' saved' : ''}"
              id="saveCityBtn"
              aria-label="${alreadySaved ? 'Unsave' : 'Save'} ${escHtml(locName)}"
            >${alreadySaved ? '★ Saved' : '☆ Save'}</button>
          </div>
          <div class="loc-meta">${escHtml(locCountry)}&nbsp;&nbsp;·&nbsp;&nbsp;${nowStr}</div>
        </div>
        <div class="wx-icon" aria-label="${escHtml(wmo.label)}">${wmo.icon}</div>
      </div>

      <div class="temp-row">
        <div class="temp-big">${Math.round(c.temperature_2m)}</div>
        <div class="temp-unit">°C</div>
      </div>
      <div class="condition-txt">${escHtml(wmo.label)}</div>

      <div class="pill-row">
        <div class="pill">🌡 Feels like&nbsp;<span>${Math.round(c.apparent_temperature)}°</span></div>
        <div class="pill">💧 Humidity&nbsp;<span>${c.relative_humidity_2m}%</span></div>
        <div class="pill">🌬 Wind&nbsp;<span>${Math.round(c.wind_speed_10m)} km/h ${windDir(c.wind_direction_10m)}</span></div>
        ${c.wind_gusts_10m  ? `<div class="pill">💨 Gusts&nbsp;<span>${Math.round(c.wind_gusts_10m)} km/h</span></div>` : ''}
        ${c.visibility      ? `<div class="pill">👁 Visibility&nbsp;<span>${(c.visibility / 1000).toFixed(1)} km</span></div>` : ''}
      </div>
    </div>


    <!-- ── HOURLY FORECAST ────────────────────────── -->
    <div class="section-label">Hourly Forecast</div>
    <div class="glass-heavy hourly-card">
      <div class="hourly-scroll">
        ${hourly.map(h => `
          <div class="hour-item${h.now ? ' now' : ''}">
            <div class="hour-time">${h.now ? 'Now' : h.time}</div>
            <div class="hour-icon">${h.icon}</div>
            <div class="hour-temp">${h.temp}°</div>
            ${h.rain != null ? `<div class="hour-rain">💧${h.rain}%</div>` : ''}
          </div>
        `).join('')}
      </div>
    </div>

    <!-- ── 7-DAY FORECAST ────────────────────────── -->
    <div class="section-label">7-Day Forecast</div>
    <div class="glass-heavy week-card">
      <div class="day-list">
        ${daily.map((d, i) => `
          <div class="day-row">
            <div class="day-name${i === 0 ? ' today' : ''}">${d.day}</div>
            <div class="day-icon">${d.icon}</div>
            <div class="day-desc">${escHtml(d.desc)}</div>
            <div class="temp-bar-wrap">
              <div class="day-lo">${d.lo}°</div>
              <div class="temp-bar-track">
                <div class="temp-bar-fill" style="left:${d.barL}%;width:${d.barW}%"></div>
              </div>
              <div class="day-hi">${d.hi}°</div>
            </div>
            <div class="day-temps">
              <span class="day-hi">${d.hi}°</span>
              <span class="day-lo">${d.lo}°</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- ── SUN & DETAIL CARDS ────────────────────── -->
    <div class="section-label">Sun &amp; Visibility</div>
    <div class="two-col">
      <div class="glass mini-card">
        <div class="mini-lbl">🌅 Sunrise</div>
        <div class="mini-val">${sunrise}</div>
        <div class="mini-sub">Local time today</div>
      </div>
      <div class="glass mini-card">
        <div class="mini-lbl">🌇 Sunset</div>
        <div class="mini-val">${sunset}</div>
        <div class="mini-sub">Local time today</div>
      </div>
      <div class="glass mini-card">
        <div class="mini-lbl">👁 Visibility</div>
        <div class="mini-val">
          ${c.visibility ? (c.visibility / 1000).toFixed(1) : '–'}
          <span class="mini-unit">&nbsp;km</span>
        </div>
        <div class="mini-sub">Current visibility</div>
      </div>
      <div class="glass mini-card">
        <div class="mini-lbl">🌧 Rain Chance</div>
        <div class="mini-val">
          ${daily[0]?.rain ?? '–'}
          <span class="mini-unit">%</span>
        </div>
        <div class="mini-sub">Today's maximum</div>
      </div>
    </div>
  `;

  // ── Bind save button (created fresh each render) ──
  const saveBtn = document.getElementById('saveCityBtn');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      toggleSaveCity({ name: locName, country: locCountry });
    });
  }
}

/** Minimal HTML escape to prevent XSS in injected strings */
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ─────────────────────────────────────────────────────────────
   6.  STATE / LOADING / ERROR HELPERS
───────────────────────────────────────────────────────────── */

function showLoading(msg = 'Fetching weather data…') {
  document.getElementById('content').innerHTML = `
    <div class="glass status-card">
      <div class="loader" role="status" aria-label="Loading"></div>
      <p>${msg}</p>
    </div>`;
}

function showError(msg) {
  document.getElementById('content').innerHTML = `
    <div class="glass status-card">
      <div class="status-ico">⚠️</div>
      <p><strong>Couldn't load weather.</strong><br>${escHtml(msg)}</p>
    </div>`;
}

/* ─────────────────────────────────────────────────────────────
   7.  EVENT HANDLERS & BOOT
───────────────────────────────────────────────────────────── */

/** Search by city name typed in the input */
async function handleSearch() {
  const input = document.getElementById('cityInput');
  const city  = input.value.trim();
  if (!city) {
    input.focus();
    return;
  }

  showLoading(`Looking up <strong>${escHtml(city)}</strong>…`);

  try {
    const loc = await geocodeCity(city);
    const wx  = await fetchWeather(loc.latitude, loc.longitude);
    renderUI(wx, loc.name, (loc.country_code || '').toUpperCase());
  } catch (err) {
    showError(err.message);
  }
}

/** Use browser geolocation; falls back to London if denied / unavailable */
async function handleGeolocate() {
  if (!navigator.geolocation) {
    // Browser doesn't support geolocation — fall back immediately
    await loadFallback('Geolocation is not supported by this browser.');
    return;
  }

  showLoading('Detecting your location…');

  navigator.geolocation.getCurrentPosition(
    // ── Success ──
    async ({ coords: { latitude: lat, longitude: lon } }) => {
      try {
        const { city, countryCode } = await reverseGeocode(lat, lon);
        const wx = await fetchWeather(lat, lon);
        renderUI(wx, city, countryCode);
      } catch (err) {
        showError(err.message);
      }
    },
    // ── Denied / Error — fall back to London ──
    async (positionError) => {
      const reason = positionError.code === 1
        ? 'Location access denied'
        : 'Location unavailable';
      await loadFallback(`${reason} — loading ${GEO_FALLBACK.name} instead.`);
    },
    // Options: 10 s timeout, no need for high accuracy
    { timeout: 10_000, maximumAge: 60_000, enableHighAccuracy: false }
  );
}

/**
 * Load the fallback city (London) and optionally show a banner message.
 * @param {string} [notice] - displayed in the loading message
 */
async function loadFallback(notice = '') {
  if (notice) showLoading(notice);
  try {
    const wx = await fetchWeather(GEO_FALLBACK.lat, GEO_FALLBACK.lon);
    renderUI(wx, GEO_FALLBACK.name, GEO_FALLBACK.country);
  } catch (err) {
    showError(err.message);
  }
}

/* ── DOM Ready ─────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {

  // Cache DOM refs used by the scene engine
  stageEl  = document.getElementById('scene-stage');
  appShell = document.getElementById('app-shell');

  // Bind search controls
  document.getElementById('searchBtn').addEventListener('click', handleSearch);
  document.getElementById('cityInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') handleSearch();
  });

  // Bind locate button
  document.getElementById('geoBtn').addEventListener('click', handleGeolocate);

  // Initialise saved cities sidebar (loads from localStorage + binds events)
  initSavedCities();

  // Boot: show the day scene immediately while user decides what to do
  renderWeatherAnimation('clear', false);
});
