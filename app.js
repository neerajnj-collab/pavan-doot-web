// ===== App State =====
let simMode = false;
let simState = {
  day_type: "Weekday",
  event_type: "Regular",
  hour_of_day: 18.5,
  rainfall_mm: 12,
  metro_train_sync: true,
};
let liveWeather = { outdoor_temp: 29.5, humidity_pct: 78, rainfall_mm: 0, source: "fallback" };
let fleetData = [];
let activeMapFilter = "ALL";
let mapMode = "street";
let leafletMap = null;
let leafletLayer = null;
let logTab = "dispatches";
let busAnimTick = 0;

const HIST_KEY = "pavan_doot_hist_v1";
const DISP_KEY = "pavan_doot_disp_v1";

// ===== Storage Helpers =====
function readList(key) {
  try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; }
}
function writeList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch {}
}

// ===== Formatting Helpers =====
function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2600);
}

function nowStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fmtHour(h) {
  const total = Math.round(h * 60);
  const hr = Math.floor(total / 60);
  const mn = total % 60;
  const ap = hr >= 12 ? "PM" : "AM";
  return `${hr % 12 === 0 ? 12 : hr % 12}:${String(mn).padStart(2, "0")} ${ap}`;
}

function fmtShortHr(hr) {
  if (hr === 12) return "12p";
  return hr > 12 ? `${hr - 12}p` : `${hr}a`;
}

// ===== Auto Kochi Context (Clock + Kerala Calendar + Metro Headway) =====
function getAutoContext() {
  const now = new Date();
  const decHour = Math.max(6, Math.min(22.5, now.getHours() + now.getMinutes() / 60));
  const isWeekend = now.getDay() === 0 || now.getDay() === 6;
  const holidayName = KERALA_HOLIDAYS[`${now.getMonth() + 1}-${now.getDate()}`] || null;
  const isPeak = (decHour >= 8 && decHour <= 10) || (decHour >= 17 && decHour <= 20);
  const headway = isPeak ? 7 : 10;
  const minsIntoCycle = now.getMinutes() % headway;

  let eventType = "Regular";
  if (holidayName && holidayName.includes("Onam")) eventType = "Onam_Festival";
  else if (!isWeekend && ((decHour >= 8 && decHour <= 10) || (decHour >= 17.5 && decHour <= 19.5))) {
    eventType = "Infopark_Shift";
  }

  return {
    now,
    day_type: isWeekend ? "Weekend" : "Weekday",
    holidayName,
    event_type: eventType,
    hour_of_day: decHour,
    headway,
    nextTrainIn: headway - minsIntoCycle,
    metro_train_sync: minsIntoCycle <= 1,
  };
}

function activeConditions() {
  if (simMode) {
    return { ...simState, outdoor_temp: liveWeather.outdoor_temp, humidity_pct: liveWeather.humidity_pct };
  }
  const ctx = getAutoContext();
  return {
    day_type: ctx.day_type,
    event_type: ctx.event_type,
    hour_of_day: ctx.hour_of_day,
    rainfall_mm: liveWeather.rainfall_mm,
    outdoor_temp: liveWeather.outdoor_temp,
    humidity_pct: liveWeather.humidity_pct,
    metro_train_sync: ctx.metro_train_sync,
  };
}

// ===== Surge & Load Formula (from README.md & generate_dataset.py) =====
function computeRoute(route, cond) {
  const h = Number(cond.hour_of_day);
  const rain = Number(cond.rainfall_mm);
  const evt = cond.event_type;
  const metroSync = Boolean(cond.metro_train_sync);
  const metroBonus = metroSync ? 14.0 : 0.0;

  let rush = 0;
  if (h >= 8 && h <= 10) rush = 14 * Math.exp(-Math.pow(h - 9, 2) / 0.8);
  else if (h >= 17 && h <= 20) rush = 16 * Math.exp(-Math.pow(h - 18.5, 2) / 1.2);
  if (cond.day_type === "Weekend") rush *= 0.65;

  const weatherBonus = rain > 5 ? 6 : rain > 0.5 ? 2 : 0;
  let mult = 1.0;
  if (evt === "ISL_Match" && route.route_id === "KMRL-F02") mult = 1.55;
  else if (evt === "Lulu_Sale" && route.route_id === "KMRL-F03") mult = 1.65;
  else if (evt === "Infopark_Shift" && (route.route_id === "KMRL-F02" || route.route_id === "KMRL-F05")) mult = 1.45;
  else if (evt === "Onam_Festival") mult = 1.5;

  const total = Math.max(2, Math.min(50, Math.round((route.nominal + rush + weatherBonus + metroBonus) * mult)));
  const seated = Math.min(total, 32);
  const standing = total - seated;
  const seatsLeft = 32 - seated;

  const rawScore = ((total / 24) - 0.7) * 75 + (seatsLeft === 0 ? 18 : 0) + (rain > 2 ? 12 : 0) + (metroSync ? 15 : 0);
  const score = Number(Math.max(0, Math.min(100, rawScore)).toFixed(1));
  const prediction = score >= 70 ? 1 : 0;

  const factors = [];
  if (h >= 8 && h <= 10) factors.push("Morning peak (8–10 AM)");
  else if (h >= 17 && h <= 20) factors.push("Evening peak (5–8 PM)");
  if (metroSync) factors.push("Metro train arrival sync");
  if (rain >= 10) factors.push(`Heavy rain (${rain} mm)`);
  else if (rain >= 2) factors.push(`Rain (${rain} mm)`);
  const evtLabels = {
    ISL_Match: "ISL match crowd at Kaloor",
    Lulu_Sale: "Lulu Mall sale at Edapally",
    Infopark_Shift: "Infopark shift change",
    Onam_Festival: "Onam festival demand",
  };
  if (evtLabels[evt]) factors.push(evtLabels[evt]);
  if (!factors.length) factors.push("Off-peak clear conditions");

  return {
    ...route,
    prediction,
    surge_probability_pct: score,
    est_passengers: total,
    seated,
    standing,
    seats_left: seatsLeft,
    factors,
  };
}

function levelOf(r) {
  if (r.prediction === 1) return "surge";
  if (r.surge_probability_pct >= 45) return "moderate";
  return "normal";
}

// ===== Live Weather (Open-Meteo Kochi) =====
function renderWeatherIcon(rain) {
  const box = document.getElementById("weatherSvg");
  if (rain >= 2) {
    box.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#bae6fd" stroke-width="2" stroke-linecap="round"><path d="M16 13v8M8 13v8M12 15v8M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/></svg>`;
  } else if (rain > 0) {
    box.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e0f2fe" stroke-width="2" stroke-linecap="round"><path d="M20 17.58A5 5 0 0 0 18 8h-1.26A8 8 0 1 0 4 16.25"/><line x1="12" y1="16" x2="12" y2="20"/></svg>`;
  } else {
    box.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fde047" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
  }
}

async function refreshWeather(manual = false) {
  const mBtn = document.getElementById("btnRefreshMobile");
  if (manual) mBtn.classList.add("spin");
  try {
    const url = "https://api.open-meteo.com/v1/forecast?latitude=9.9312&longitude=76.2673&current=temperature_2m,relative_humidity_2m,precipitation,rain&timezone=Asia%2FKolkata";
    const res = await fetch(url);
    const json = await res.json();
    const cur = json.current || {};
    liveWeather = {
      outdoor_temp: Number((cur.temperature_2m ?? 29.0).toFixed(1)),
      humidity_pct: Number((cur.relative_humidity_2m ?? 78.0).toFixed(1)),
      rainfall_mm: Number(Math.max(0, Number(cur.rain ?? cur.precipitation ?? 0)).toFixed(1)),
      source: "live",
    };
    if (manual) showToast("Live Kochi weather updated");
  } catch {
    liveWeather = { outdoor_temp: 29.5, humidity_pct: 78, rainfall_mm: 0, source: "fallback" };
    if (manual) showToast("Offline — using default Kochi weather");
  } finally {
    mBtn.classList.remove("spin");
    const rain = simMode ? simState.rainfall_mm : liveWeather.rainfall_mm;
    const cond = rain >= 10 ? "Heavy rain" : rain >= 2 ? "Rain" : rain > 0 ? "Light drizzle" : "Clear";
    document.getElementById("wTemp").textContent = `${liveWeather.outdoor_temp.toFixed(1)}°C`;
    document.getElementById("wDesc").textContent = `${cond} · ${liveWeather.rainfall_mm.toFixed(1)} mm · ${Math.round(liveWeather.humidity_pct)}% RH`;
    document.getElementById("statWeatherSrc").textContent = liveWeather.source === "live" ? "Live Open-Meteo" : "Offline estimate";
    renderWeatherIcon(rain);
    refreshFleet();
  }
}

// ===== Hero Clock =====
function updateClockHero() {
  const ctx = getAutoContext();
  if (simMode) {
    document.getElementById("heroClock").textContent = fmtHour(simState.hour_of_day);
    document.getElementById("heroDate").textContent = `${simState.day_type} · ${simState.event_type.replace("_", " ")} · Simulated`;
    document.getElementById("modeBadge").innerHTML = `<span class="live-dot" style="background:#fbbf24;"></span>Scenario Mode`;
    
  } else {
    document.getElementById("heroClock").textContent = ctx.now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase();
    const dStr = ctx.now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    document.getElementById("heroDate").textContent = ctx.holidayName ? `${dStr} · ${ctx.holidayName}` : `${dStr} · ${ctx.day_type} Schedule`;
    document.getElementById("modeBadge").innerHTML = `<span class="live-dot"></span>Auto · Live Kochi`;
    
  }
}

// ===== Render All Fleet Views =====
function refreshFleet() {
  const cond = activeConditions();
  const activeStandby = new Set(readList(DISP_KEY).filter((d) => d.status === "active").map((d) => d.route_id));

  fleetData = KMRL_ROUTES.map((r) => ({
    ...computeRoute(r, cond),
    standby_active: activeStandby.has(r.route_id),
  }));

  const surges = fleetData.filter((r) => r.prediction === 1);
  document.getElementById("statSurges").textContent = `${surges.length} / 6`;
  document.getElementById("statSurgeSub").textContent = surges.length ? `${surges.map((s) => s.route_id.replace("KMRL-", "")).join(", ")} elevated` : "All corridors normal";
  document.getElementById("statStandby").textContent = activeStandby.size;
    const avgLoad = Math.round(fleetData.reduce((sum, r) => sum + r.est_passengers, 0) / fleetData.length);
  document.getElementById("statLoad").textContent = `${avgLoad} / 50`;
  document.getElementById("statLoadSub").textContent = `Simulated · ${Math.round((avgLoad / 50) * 100)}% fill`;
  document.getElementById("lastUpdated").textContent = simMode
    ? `Scenario: ${fmtHour(cond.hour_of_day)} · ${cond.rainfall_mm} mm`
    : `Updated ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;

  const alertStrip = document.getElementById("alertStrip");
  const pending = surges.filter((s) => !s.standby_active);
  if (pending.length) {
    alertStrip.classList.add("show");
    document.getElementById("alertTitle").textContent = `${pending.length} surge corridor${pending.length > 1 ? "s" : ""} need standby support`;
    document.getElementById("alertSub").textContent = `Highest risk: ${pending[0].route_id} (${pending[0].surge_probability_pct}% · ${pending[0].est_passengers}/50 riders)`;
    document.getElementById("btnQuickDispatch").onclick = () => dispatchRoute(pending[0]);
  } else {
    alertStrip.classList.remove("show");
  }

  renderCorridorCards();
  renderMapSide();
  renderSchematicMap();
  renderLeafletRoutes();
  renderFleetRoster();
}

function renderCorridorCards() {
  const grid = document.getElementById("corridorGrid");
  grid.innerHTML = "";
  fleetData.forEach((r) => {
    const lvl = levelOf(r);
    const card = document.createElement("div");
    card.className = `c-card ${lvl === "surge" ? "is-surge" : ""}`;
    card.style.setProperty("--accent-route", r.color);
    card.innerHTML = `
      <div class="c-top">
        <span class="route-tag">${r.route_id}</span>
        <div class="status-group">
          ${r.standby_active ? `<span class="badge standby">Standby Sent</span>` : ""}
          <span class="badge ${lvl}">${lvl === "surge" ? "Surge" : lvl === "moderate" ? "Moderate" : "Normal"} · ${r.surge_probability_pct}%</span>
        </div>
      </div>
      <div class="c-title">${r.source} → ${r.destination}</div>
      <div class="c-sub">${r.buses} e-bus${r.buses > 1 ? "es" : ""} · ${r.waypoints.length} stops · ${r.seats_left > 0 ? `${r.seats_left} seats free` : "Standing room only"}</div>
      <div class="meter-row"><span>Est. bus load</span><span>${r.est_passengers} / 50</span></div>
      <div class="cap-bar">
        <div class="cap-seated" style="width:${(r.seated / 50) * 100}%"></div>
        <div class="cap-standing" style="width:${(r.standing / 50) * 100}%"></div>
      </div>
      <div class="cap-legend"><span>Seated ${r.seated}/32</span><span>Standing ${r.standing}/18</span></div>
      <div class="c-actions">
        <button type="button" class="btn-link" data-detail="${r.route_id}">Forecast &amp; details →</button>
        ${r.prediction === 1 || r.standby_active
          ? `<button type="button" class="btn-dispatch-sm ${r.standby_active ? "sent" : ""}" data-disp="${r.route_id}" ${r.standby_active ? "disabled" : ""}>${r.standby_active ? "Dispatched" : "Dispatch"}</button>`
          : `<button type="button" class="btn-link" style="color:var(--muted);" data-gomap="${r.route_id}">Track on map</button>`}
      </div>`;
    grid.appendChild(card);
  });

  grid.querySelectorAll("[data-detail]").forEach((b) => (b.onclick = () => openRouteDetail(b.dataset.detail)));
  grid.querySelectorAll("[data-disp]").forEach((b) => {
    b.onclick = () => {
      const r = fleetData.find((x) => x.route_id === b.dataset.disp);
      if (r) dispatchRoute(r);
    };
  });
  grid.querySelectorAll("[data-gomap]").forEach((b) => {
    b.onclick = () => {
      setMapFilter(b.dataset.gomap);
      switchTab("map");
    };
  });
}

// ===== Dispatch & Check Logging =====
function dispatchRoute(r) {
  const c = activeConditions();
  const bits = [];
  if (c.rainfall_mm >= 2) bits.push(`Rain ${c.rainfall_mm}mm`);
  if (c.metro_train_sync) bits.push("Metro sync");
  if (c.event_type !== "Regular") bits.push(c.event_type.replace("_", " "));
  bits.push(fmtHour(c.hour_of_day));

  const list = readList(DISP_KEY);
  const nextId = list.length ? Math.max(...list.map((x) => x.id)) + 1 : 1;
  list.unshift({
    id: nextId,
    created_at: nowStamp(),
    route_id: r.route_id,
    from_stop: r.source,
    reason: bits.join(" · "),
    probability: r.surge_probability_pct,
    status: "active",
  });
  writeList(DISP_KEY, list);
  showToast(`Standby e-bus dispatched for ${r.route_id}`);
  refreshFleet();
}

function logCheck(r, cond) {
  const list = readList(HIST_KEY);
  const nextId = list.length ? Math.max(...list.map((x) => x.id)) + 1 : 1;
  list.unshift({
    id: nextId,
    created_at: nowStamp(),
    route_id: r.route_id,
    day_type: cond.day_type,
    event_type: cond.event_type,
    hour_of_day: Number(cond.hour_of_day.toFixed(2)),
    rainfall_mm: cond.rainfall_mm,
    metro_sync: cond.metro_train_sync ? 1 : 0,
    prediction: r.prediction,
    label: r.prediction === 1 ? "Surge Alert" : "Normal",
    probability: r.surge_probability_pct,
    est_passengers: r.est_passengers,
  });
  writeList(HIST_KEY, list.slice(0, 100));
}

// ===== Route Detail Modal & Hourly SVG Chart =====
function openRouteDetail(routeId) {
  const r = fleetData.find((x) => x.route_id === routeId);
  if (!r) return;
  const cond = activeConditions();
  logCheck(r, cond);

  document.getElementById("dTitle").textContent = `${r.route_id} · ${r.name}`;
  document.getElementById("dSub").textContent = `${r.source} to ${r.destination}`;
  const lvl = levelOf(r);
  const badge = document.getElementById("dBadge");
  badge.className = `badge ${lvl}`;
  badge.textContent = lvl === "surge" ? "Surge Alert" : lvl === "moderate" ? "Moderate Demand" : "Normal";
  document.getElementById("dRisk").textContent = `${r.surge_probability_pct}% risk`;
  document.getElementById("dSeated").style.width = `${(r.seated / 50) * 100}%`;
  document.getElementById("dStanding").style.width = `${(r.standing / 50) * 100}%`;
  document.getElementById("dSeatTxt").textContent = `Seated: ${r.seated} / 32 (${r.seats_left} free)`;
  document.getElementById("dStandTxt").textContent = `Standing: ${r.standing} / 18`;
  document.getElementById("dFactors").innerHTML = r.factors.map((f) => `<span class="factor-chip">${f}</span>`).join("");

  // Build 6 AM – 10 PM hourly forecast
  const pts = [];
  for (let h = 6; h <= 22; h++) {
    const res = computeRoute(r, { ...cond, hour_of_day: h });
    pts.push({ hour: h, pct: res.surge_probability_pct, pred: res.prediction });
  }
  const peak = pts.reduce((a, b) => (b.pct > a.pct ? b : a));
  document.getElementById("dPeak").textContent = `Peak: ${fmtShortHr(peak.hour)}`;

  const selHr = Math.round(cond.hour_of_day);
  const w = 420, h = 120, pL = 8, pR = 8, pT = 10, pB = 22;
  const iW = w - pL - pR, iH = h - pT - pB;
  const step = iW / pts.length;
  const bW = Math.max(10, step - 6);
  const bars = [`<line x1="${pL}" y1="${pT + iH}" x2="${w - pR}" y2="${pT + iH}" stroke="#cbd5e1"/>`];
  pts.forEach((pt, i) => {
    const bh = Math.max(4, (pt.pct / 100) * iH);
    const x = pL + i * step + (step - bW) / 2;
    const y = pT + iH - bh;
    const fill = pt.hour === selHr ? "#0c3559" : pt.pred === 1 ? "#dc2626" : "#38bdf8";
    bars.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${fill}" opacity="${pt.hour === selHr ? 1 : 0.85}"><title>${fmtShortHr(pt.hour)}: ${pt.pct}%</title></rect>`);
    if (pt.hour % 2 === 0) bars.push(`<text x="${(x + bW / 2).toFixed(1)}" y="${h - 5}" text-anchor="middle" font-size="9.5" fill="#64748b">${fmtShortHr(pt.hour)}</text>`);
  });
  document.getElementById("dChart").innerHTML = bars.join("");

  const dBtn = document.getElementById("dDispatchBtn");
  dBtn.disabled = r.standby_active;
  dBtn.textContent = r.standby_active ? "Standby Already Dispatched" : `Dispatch Standby e-Bus to ${r.source}`;
  dBtn.onclick = () => {
    dispatchRoute(r);
    document.getElementById("detailModal").classList.remove("show");
  };

  document.getElementById("detailModal").classList.add("show");
}

// ===== Dual Map (Always-Working Transit SVG + CartoDB Street Map) =====
function project(lat, lng) {
  const minLat = 9.915, maxLat = 10.175, minLng = 76.255, maxLng = 76.42;
  return [40 + ((lng - minLng) / (maxLng - minLng)) * 560, 40 + ((maxLat - lat) / (maxLat - minLat)) * 440];
}

function renderSchematicMap() {
  const svg = document.getElementById("schematicSvg");
  if (!svg) return;
  const parts = [
    `<defs><filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`,
    ...Array.from({ length: 12 }, (_, i) => `<line x1="${i * 60}" y1="0" x2="${i * 60}" y2="520" stroke="rgba(148,163,184,0.06)"/>`),
    ...Array.from({ length: 9 }, (_, i) => `<line x1="0" y1="${i * 65}" x2="640" y2="${i * 65}" stroke="rgba(148,163,184,0.06)"/>`),
    `<path d="M0,0 L125,0 L118,95 L98,175 L86,255 L74,340 L60,440 L92,520 L0,520 Z" fill="rgba(14,165,233,0.14)" stroke="rgba(56,189,248,0.2)" stroke-width="1.2"/>`,
    `<text x="18" y="395" fill="rgba(186,230,253,0.45)" font-size="11" font-weight="700" transform="rotate(-90 18 395)">ARABIAN SEA / KOCHI BACKWATERS</text>`,
  ];

  const spinePts = BLUE_LINE.map((p) => project(p[0], p[1]).join(",")).join(" ");
  parts.push(`<polyline points="${spinePts}" fill="none" stroke="rgba(56,189,248,0.55)" stroke-width="6" stroke-linecap="round" stroke-dasharray="2 10"/>`);
  BLUE_LINE.forEach(([lat, lng, label]) => {
    const [x, y] = project(lat, lng);
    parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="#071625" stroke="#38bdf8" stroke-width="2"/>`);
    parts.push(`<text x="${(x - 10).toFixed(1)}" y="${(y + 16).toFixed(1)}" fill="rgba(186,230,253,0.75)" font-size="9.5" font-weight="700" text-anchor="end">${label}</text>`);
  });

  fleetData.forEach((r) => {
    if (activeMapFilter !== "ALL" && r.route_id !== activeMapFilter) return;
    const pts = r.waypoints.map((w) => project(w[0], w[1]));
    const lvl = levelOf(r);
    const col = lvl === "surge" ? "#ef4444" : lvl === "moderate" ? "#f59e0b" : "#10b981";
    parts.push(`<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${col}" stroke-width="${activeMapFilter === r.route_id ? 6 : 4}" stroke-linecap="round" opacity="0.92" filter="url(#glow)"/>`);
    pts.forEach(([x, y], i) => {
      const end = i === 0 || i === pts.length - 1;
      parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${end ? 5.5 : 3.2}" fill="${end ? "#fff" : col}" stroke="${col}" stroke-width="2"/>`);
      if (i === pts.length - 1) parts.push(`<text x="${(x + 8).toFixed(1)}" y="${(y + 4).toFixed(1)}" fill="#f8fafc" font-size="10.5" font-weight="700">${r.route_id.replace("KMRL-", "")} · ${r.est_passengers}/50</text>`);
    });
    for (let b = 0; b < r.buses; b++) {
      const prog = ((busAnimTick * 0.014) + b / r.buses) % 1;
      const idx = Math.floor(prog * (pts.length - 1));
      const next = Math.min(pts.length - 1, idx + 1);
      const frac = prog * (pts.length - 1) - idx;
      const bx = pts[idx][0] + (pts[next][0] - pts[idx][0]) * frac;
      const by = pts[idx][1] + (pts[next][1] - pts[idx][1]) * frac;
      parts.push(`<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="6" fill="#0f172a" stroke="#fff" stroke-width="2"/><circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="2.2" fill="${col}"/>`);
    }
  });
  svg.innerHTML = parts.join("");
}

function initLeafletIfNeeded() {
  if (leafletMap) {
    setTimeout(() => {
      leafletMap.invalidateSize();
      renderLeafletRoutes();
    }, 200);
    return;
  }
  if (typeof L === "undefined") {
    const t = document.getElementById("mapToast");
    t.textContent = "Street map offline — showing Transit Map.";
    t.style.display = "block";
    setMapMode("schematic");
    return;
  }

  leafletMap = L.map("leafletMap").setView([10.015, 76.332], 11);

  const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap",
  });

  const esri = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 19, attribution: "&copy; Esri" }
  );

  let errs = 0;
  let usingBackup = false;
  osm.on("tileerror", () => {
    if (!usingBackup && ++errs >= 4) {
      usingBackup = true;
      leafletMap.removeLayer(osm);
      esri.addTo(leafletMap);
    }
  });

  osm.addTo(leafletMap);
  leafletLayer = L.layerGroup().addTo(leafletMap);

  setTimeout(() => {
    leafletMap.invalidateSize();
    renderLeafletRoutes();
  }, 250);
}

function renderLeafletRoutes() {
  if (!leafletMap || !leafletLayer) return;
  leafletLayer.clearLayers();
  const bounds = [];
  fleetData.forEach((r) => {
    if (activeMapFilter !== "ALL" && r.route_id !== activeMapFilter) return;
    const lvl = levelOf(r);
    const col = lvl === "surge" ? "#dc2626" : lvl === "moderate" ? "#d97706" : "#059669";
    const lls = r.waypoints.map((w) => [w[0], w[1]]);
    lls.forEach((ll) => bounds.push(ll));
    L.polyline(lls, { color: col, weight: 5, opacity: 0.9 }).bindPopup(`<strong>${r.route_id}</strong><br>${r.name}`).addTo(leafletLayer);
    r.waypoints.forEach((w, i) => {
      L.circleMarker([w[0], w[1]], { radius: i === 0 || i === r.waypoints.length - 1 ? 6 : 3.5, color: "#fff", weight: 2, fillColor: col, fillOpacity: 1 })
        .bindPopup(`<strong>${w[2]}</strong><br>${r.route_id}`).addTo(leafletLayer);
    });
  });
  if (bounds.length) leafletMap.fitBounds(bounds, { padding: [24, 24] });
}

function setMapMode(mode) {
  mapMode = mode;
  document.getElementById("btnMapSchematic").classList.toggle("active", mode === "schematic");
  document.getElementById("btnMapStreet").classList.toggle("active", mode === "street");
  document.getElementById("schematicWrap").style.display = mode === "schematic" ? "block" : "none";
  document.getElementById("leafletMap").style.display = mode === "street" ? "block" : "none";
  if (mode === "street") { initLeafletIfNeeded(); renderLeafletRoutes(); } else renderSchematicMap();
}

function setMapFilter(routeId) {
  activeMapFilter = routeId;
  document.querySelectorAll("#mapChips .f-chip").forEach((c) => c.classList.toggle("active", c.dataset.route === routeId));
  renderSchematicMap();
  renderLeafletRoutes();
}

function renderMapSide() {
  const box = document.getElementById("mapSideList");
  box.innerHTML = "";
  fleetData.forEach((r) => {
    const lvl = levelOf(r);
    const row = document.createElement("div");
    row.className = "s-row";
    row.innerHTML = `<div><strong style="font-size:12.5px;">${r.route_id} · ${r.name}</strong><div style="font-size:11px;color:var(--muted);">${r.est_passengers}/50 riders · ${r.buses} e-bus${r.buses > 1 ? "es" : ""}</div></div><span class="badge ${lvl}">${r.surge_probability_pct}%</span>`;
    row.onclick = () => setMapFilter(activeMapFilter === r.route_id ? "ALL" : r.route_id);
    box.appendChild(row);
  });
}

// ===== Logs & Dispatches =====
function loadLogs() {
  const box = document.getElementById("logsContainer");
  document.getElementById("btnExportCsv").style.display = logTab === "dispatches" ? "none" : "inline-flex";

  if (logTab === "dispatches") {
    const items = readList(DISP_KEY);
    if (!items.length) {
      box.innerHTML = `<div class="empty">No standby dispatches yet.<br>Tap <strong>Dispatch</strong> on any surging corridor to log one.</div>`;
      return;
    }
    box.innerHTML = "";
    items.forEach((d) => {
      const active = d.status === "active";
      const el = document.createElement("div");
      el.className = "log-card";
      el.innerHTML = `
        <div class="log-main"><strong>${d.route_id} · from ${d.from_stop}</strong><div class="log-meta">${d.reason}<br>Risk: ${d.probability}% · ${d.created_at}</div></div>
        <div class="log-right">
          <span class="badge ${active ? "standby" : "normal"}">${active ? "Active" : "Completed"}</span>
          <div style="display:flex;gap:10px;">
            ${active ? `<button type="button" class="btn-link" data-done="${d.id}">Mark done</button>` : ""}
            <button type="button" class="btn-link" style="color:var(--muted);" data-rmd="${d.id}">Remove</button>
          </div>
        </div>`;
      box.appendChild(el);
    });
    box.querySelectorAll("[data-done]").forEach((b) => {
      b.onclick = () => {
        writeList(DISP_KEY, readList(DISP_KEY).map((x) => (x.id === Number(b.dataset.done) ? { ...x, status: "completed" } : x)));
        loadLogs();
        refreshFleet();
      };
    });
    box.querySelectorAll("[data-rmd]").forEach((b) => {
      b.onclick = () => {
        writeList(DISP_KEY, readList(DISP_KEY).filter((x) => x.id !== Number(b.dataset.rmd)));
        loadLogs();
        refreshFleet();
      };
    });
    return;
  }

  const items = readList(HIST_KEY).filter((x) => logTab !== "surge" || x.prediction === 1);
  if (!items.length) {
    box.innerHTML = `<div class="empty">No corridor checks logged yet.<br>Open any corridor card on Live Monitor to record a check.</div>`;
    return;
  }
  box.innerHTML = "";
  items.forEach((h) => {
    const el = document.createElement("div");
    el.className = "log-card";
    el.innerHTML = `
      <div class="log-main"><strong>${h.route_id} · ${fmtHour(h.hour_of_day)}</strong><div class="log-meta">${h.day_type} · ${h.event_type.replace("_", " ")} · ${h.rainfall_mm} mm rain${h.metro_sync ? " · Metro sync" : ""}<br>Est. ${h.est_passengers}/50 riders · ${h.created_at}</div></div>
      <div class="log-right">
        <span class="badge ${h.prediction === 1 ? "surge" : "normal"}">${h.prediction === 1 ? "Surge" : "Normal"} · ${h.probability}%</span>
        <button type="button" class="btn-link" style="color:var(--muted);" data-rmh="${h.id}">Remove</button>
      </div>`;
    box.appendChild(el);
  });
  box.querySelectorAll("[data-rmh]").forEach((b) => {
    b.onclick = () => {
      writeList(HIST_KEY, readList(HIST_KEY).filter((x) => x.id !== Number(b.dataset.rmh)));
      loadLogs();
    };
  });
}

function renderFleetRoster() {
  const box = document.getElementById("busGrid");
  const byRoute = Object.fromEntries(fleetData.map((r) => [r.route_id, r]));
  box.innerHTML = FLEET_BUSES.map((bus) => {
    const r = byRoute[bus.route];
    const lvl = r ? levelOf(r) : "normal";
    return `<div class="bus-card"><div><strong>${bus.id}</strong><small>${bus.route} · Driver: ${bus.driver}</small></div><span class="badge ${lvl}">${r ? `${r.est_passengers}/50` : "Ready"}</span></div>`;
  }).join("");
}

function exportCsv() {
  const rows = readList(HIST_KEY);
  const header = "id,created_at,route_id,day_type,event_type,hour_of_day,rainfall_mm,metro_sync,label,probability_pct,est_passengers";
  const lines = rows.map((r) => [r.id, r.created_at, r.route_id, r.day_type, r.event_type, r.hour_of_day, r.rainfall_mm, r.metro_sync, r.label, r.probability, r.est_passengers].join(","));
  const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "pavan_doot_log.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

// ===== Navigation & Modals =====
function switchTab(tab) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.getElementById(`view-${tab}`).classList.add("active");
  if (tab === "map") setMapMode(mapMode);
  if (tab === "dispatch") loadLogs();
}

document.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));
document.getElementById("btnMapSchematic").onclick = () => setMapMode("schematic");
document.getElementById("btnMapStreet").onclick = () => setMapMode("street");

const setLogTab = (tab, id) => {
  logTab = tab;
  ["logTabActive", "logTabSurge", "logTabAll"].forEach((x) => document.getElementById(x).classList.toggle("active", x === id));
  loadLogs();
};
document.getElementById("logTabActive").onclick = () => setLogTab("dispatches", "logTabActive");
document.getElementById("logTabSurge").onclick = () => setLogTab("surge", "logTabSurge");
document.getElementById("logTabAll").onclick = () => setLogTab("all", "logTabAll");
document.getElementById("btnExportCsv").onclick = exportCsv;
document.getElementById("btnClearLogs").onclick = () => {
  writeList(logTab === "dispatches" ? DISP_KEY : HIST_KEY, []);
  loadLogs();
  refreshFleet();
};

document.getElementById("closeDetail").onclick = () => document.getElementById("detailModal").classList.remove("show");
document.getElementById("detailModal").onclick = (e) => { if (e.target.id === "detailModal") e.target.classList.remove("show"); };

const openSim = () => document.getElementById("simModal").classList.add("show");
document.getElementById("btnSimMobile").onclick = openSim;
document.getElementById("btnSimDesktop").onclick = openSim;
document.getElementById("closeSim").onclick = () => document.getElementById("simModal").classList.remove("show");
document.getElementById("simModal").onclick = (e) => { if (e.target.id === "simModal") e.target.classList.remove("show"); };

const syncSimLabels = () => {
  document.getElementById("simHourLbl").textContent = fmtHour(parseFloat(document.getElementById("simHour").value));
  document.getElementById("simRainLbl").textContent = `${parseFloat(document.getElementById("simRain").value).toFixed(1)} mm`;
};
document.getElementById("simHour").oninput = syncSimLabels;
document.getElementById("simRain").oninput = syncSimLabels;

const PRESETS = {
  monsoon: { day: "Weekday", evt: "Regular", hr: 18.5, rain: 22, metro: "1" },
  isl: { day: "Weekend", evt: "ISL_Match", hr: 19.0, rain: 2, metro: "1" },
  lulu: { day: "Weekend", evt: "Lulu_Sale", hr: 17.5, rain: 0, metro: "1" },
  onam: { day: "Weekday", evt: "Onam_Festival", hr: 11.0, rain: 0, metro: "1" },
  clear: { day: "Weekday", evt: "Regular", hr: 13.0, rain: 0, metro: "0" },
};
document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.onclick = () => {
    const p = PRESETS[btn.dataset.preset];
    document.getElementById("simDay").value = p.day;
    document.getElementById("simEvent").value = p.evt;
    document.getElementById("simHour").value = p.hr;
    document.getElementById("simRain").value = p.rain;
    document.getElementById("simMetro").value = p.metro;
    syncSimLabels();
  };
});

function resetToLive() {
  simMode = false;
  document.getElementById("simBanner").classList.remove("show");
  document.getElementById("btnSimMobile").classList.remove("active");
  document.getElementById("btnSimDesktop").classList.remove("active");
  document.getElementById("simModal").classList.remove("show");
  updateClockHero();
  refreshFleet();
  showToast("Returned to live Kochi mode");
}

document.getElementById("btnResetLive").onclick = resetToLive;
document.getElementById("btnSimBackLive").onclick = resetToLive;
document.getElementById("btnApplySim").onclick = () => {
  simMode = true;
  simState = {
    day_type: document.getElementById("simDay").value,
    event_type: document.getElementById("simEvent").value,
    hour_of_day: parseFloat(document.getElementById("simHour").value),
    rainfall_mm: parseFloat(document.getElementById("simRain").value),
    metro_train_sync: document.getElementById("simMetro").value === "1",
  };
  document.getElementById("simBanner").classList.add("show");
  document.getElementById("simBannerText").textContent = `Scenario: ${simState.day_type} · ${simState.event_type.replace("_", " ")} · ${fmtHour(simState.hour_of_day)} · ${simState.rainfall_mm} mm rain`;
  document.getElementById("btnSimMobile").classList.add("active");
  document.getElementById("btnSimDesktop").classList.add("active");
  document.getElementById("simModal").classList.remove("show");
  renderWeatherIcon(simState.rainfall_mm);
  updateClockHero();
  refreshFleet();
};

document.getElementById("btnRefreshMobile").onclick = () => refreshWeather(true);
document.getElementById("btnRefreshDesktop").onclick = () => refreshWeather(true);

// ===== Start App =====
(function boot() {
  syncSimLabels();
  updateClockHero();

  const strip = document.getElementById("mapChips");
  KMRL_ROUTES.forEach((r) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "f-chip";
    b.dataset.route = r.route_id;
    b.textContent = r.route_id.replace("KMRL-", "");
    b.onclick = () => setMapFilter(r.route_id);
    strip.appendChild(b);
  });

  document.getElementById("mAcc").textContent = `${MODEL_META.metrics.test_accuracy}%`;
  document.getElementById("mF1").textContent = `${MODEL_META.metrics.test_macro_f1}%`;
  document.getElementById("mCv").textContent = `${MODEL_META.metrics.cv_macro_f1}%`;
  document.getElementById("mRecall").textContent = `${MODEL_META.metrics.surge_recall}%`;
  document.getElementById("mAuc").textContent = MODEL_META.metrics.roc_auc.toFixed(3);
  document.getElementById("cmTN").textContent = MODEL_META.confusion_matrix.tn;
  document.getElementById("cmFP").textContent = MODEL_META.confusion_matrix.fp;
  document.getElementById("cmFN").textContent = MODEL_META.confusion_matrix.fn;
  document.getElementById("cmTP").textContent = MODEL_META.confusion_matrix.tp;

  refreshWeather(false);
  setInterval(updateClockHero, 15000);
  setInterval(() => {
    busAnimTick++;
    if (document.getElementById("view-map").classList.contains("active") && mapMode === "schematic") {
      renderSchematicMap();
    }
  }, 220);
})();