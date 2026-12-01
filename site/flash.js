// FLASH estimates page. Reads data/flash.json (written every hour by run_update.py, vg/flash.py).
// Kept apart from the virtual gages (index.html) so the two are never mixed.

const C = { olive: "#AFAB23", ink: "#2b2230", muted: "#6b6068", orange: "#EF6F3C" };
const CAT = { action: ["Action", "rgb(255,255,0)"], minor: ["Minor flooding", "rgb(255,153,0)"],
  moderate: ["Moderate flooding", "rgb(255,0,0)"], major: ["Major flooding", "rgb(204,51,255)"] };
let D = null;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (x) => (x === null || x === undefined ? "—" : Number(x).toLocaleString("en-US", { maximumFractionDigits: 0 }));
const when = (t) => (t ? t.replace("T", " ") + " " + D.local_time : "—");
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

fetch("data/flash.json", { cache: "no-store" })
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((d) => { D = d; start(); })
  .catch(() => { $("#panel").innerHTML = '<p class="empty">The FLASH data file is not available yet. Try again after the next hourly update.</p>'; });

function start() {
  $("#status-text").textContent = D.status_label.replace(/^Research prototype,?\s*/i, "");
  $("#method-version").textContent = D.method_version;
  $("#updated").textContent = ` Last update: ${when(D.generated)}.`;
  const ageH = (Date.now() - new Date(D.generated + ":00-04:00").getTime()) / 3600e3;
  if (ageH > 3) $("#updated").insertAdjacentHTML("afterend", `<span class="stale"> The data is ${Math.floor(ageH)} hours old.</span>`);
  $("#panel").innerHTML = D.points.map(card).join("");
  D.points.forEach(draw);
  footer();
}

function card(p) {
  const L = p.latest, c = p.nws.categories, n = D.notes;
  const flag = p.possible_minor
    ? `<div class="warn"><strong>Possible minor flood.</strong> Raw FLASH HP reached ${fmt(p.flag_peak_raw)} cfs in the last ${D.flag_window_h} h
        (NWS minor flood flow ${fmt(c.minor.flow)} cfs). ${esc(n.flag)}</div>`
    : `<p class="note">No "possible minor flood" flag: raw FLASH HP stayed below the NWS minor flood flow (${fmt(c.minor.flow)} cfs) in the last ${D.flag_window_h} h.</p>`;
  const rows = Object.entries(CAT).reverse().map(([k, [lab, col]]) =>
    `<tr><td><i class="sw" style="background:${col}"></i>${lab}</td><td class="num">${c[k].stage} ft</td><td class="num">${fmt(c[k].flow)} cfs</td></tr>`).join("");
  return `
  <section class="section flashcard">
    <div class="point-head">
      <h2>${esc(p.name)} <span class="tag exp">FLASH · NOT VALIDATED</span></h2>
      <p>${esc(p.description)}</p>
      <p>NWS ${esc(p.nws.lid)} · USGS ${esc(p.usgs_site)} · FLASH pixel row ${p.pixel_row_col[0]}, col ${p.pixel_row_col[1]} (${p.pixel_area_km2} km² upstream in FLASH)</p>
    </div>
    <table class="ftable">
      <thead><tr><th>Latest FLASH (${when(L.time)})</th><th>Flow</th></tr></thead>
      <tbody>
        <tr><td><strong>Corrected estimate</strong> (raw HP ÷ ${p.divisor})</td><td class="num"><strong>${fmt(L.corrected)} cfs</strong></td></tr>
        <tr><td>Likely range (raw HP ÷ ${p.range_divisors.low} to ÷ ${p.range_divisors.high})</td><td class="num">${fmt(L.range_low)}–${fmt(L.range_high)} cfs</td></tr>
        <tr><td>Raw FLASH HP</td><td class="num">${fmt(L.hp_raw)} cfs</td></tr>
        <tr><td>USGS observed (for comparison, last reading ${when(p.usgs.last)})</td><td class="num">${fmt(p.usgs.q.at(-1))} cfs</td></tr>
      </tbody>
    </table>
    ${flag}
    <p class="note">${esc(n.low)}</p>
    <div class="zoom"><span>Scale:</span><button data-s="log" data-p="${p.id}">Log</button><button data-s="linear" data-p="${p.id}">Linear</button></div>
    <div id="ch-${p.id}" class="chart flashchart"></div>
    <p class="note">Dashed lines: NWS flood categories (colours as in the table). FLASH files found: ${p.files_found} of ${p.files_expected} (every 10 min, last ${D.hours_shown} h).</p>
    <table class="cattable"><caption>NWS flood categories (${esc(p.nws.lid)}, NWS National Water Prediction Service)</caption>
      <thead><tr><th>Category</th><th>Stage</th><th>Flow</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="flashnotes">
      <p><strong>What this is.</strong> ${esc(n.what)}</p>
      <p><strong>Corrected estimate.</strong> ${esc(n.corrected)}</p>
      <p><strong>Likely range.</strong> ${esc(n.range)}</p>
      <p><strong>USGS gage.</strong> ${esc(n.gage)}</p>
    </div>
  </section>`;
}

function draw(p) {
  const s = p.series, c = p.nws.categories;
  const tr = [
    { x: s.time, y: s.range_low, type: "scatter", mode: "lines", line: { width: 0, color: C.olive }, hoverinfo: "skip", showlegend: false },
    { x: s.time, y: s.range_high, type: "scatter", mode: "lines", fill: "tonexty", fillcolor: rgba(C.olive, 0.22), line: { width: 0, color: C.olive },
      name: "Likely range (8 in 10 past floods)", hovertemplate: "%{y:,.0f} cfs (range top)<extra></extra>" },
    { x: s.time, y: s.hp_raw, type: "scatter", mode: "lines", name: "Raw FLASH HP", line: { color: C.olive, width: 1.2, dash: "dot" },
      hovertemplate: "%{y:,.0f} cfs<extra>Raw HP</extra>" },
    { x: s.time, y: s.corrected, type: "scatter", mode: "lines", name: `Corrected (raw HP ÷ ${p.divisor})`, line: { color: C.olive, width: 2.5 },
      hovertemplate: "%{y:,.0f} cfs<extra>Corrected</extra>" },
    { x: p.usgs.time, y: p.usgs.q, type: "scatter", mode: "lines", name: "USGS observed (comparison)", line: { color: C.ink, width: 2 },
      hovertemplate: "%{y:,.0f} cfs<extra>USGS</extra>" },
  ];
  const shapes = [], ann = [];
  for (const [k, [lab, col]] of Object.entries(CAT)) {
    shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, y0: c[k].flow, y1: c[k].flow, line: { color: col, width: 1.5, dash: "dash" } });
    // labels only for action and minor (minor = the flag level); moderate and major are close to minor, see the table
    if (k === "action" || k === "minor") ann.push({ xref: "paper", x: 0.005, y: Math.log10(c[k].flow), yref: "y", text: `NWS ${lab.toLowerCase()} ${fmt(c[k].flow)} cfs`,
      showarrow: false, xanchor: "left", yanchor: k === "minor" ? "top" : "bottom", font: { size: 10, color: C.muted }, _k: k });
  }
  const layout = {
    margin: { l: 64, r: 12, t: 40, b: 52 }, height: 420, hovermode: "x unified",
    font: { family: "system-ui, sans-serif", size: 12, color: C.ink },
    xaxis: { type: "date", title: { text: `Time (${D.local_time}, UTC−4)` }, gridcolor: "#eee", nticks: 7 },
    yaxis: { type: "log", title: { text: "Flow (cfs)" }, gridcolor: "#eee", separatethousands: true, exponentformat: "none" },
    legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { size: 11 } },
    shapes, annotations: ann, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
  };
  const div = `ch-${p.id}`;
  Plotly.newPlot(div, tr, layout, { displaylogo: false, responsive: true, modeBarButtonsToRemove: ["lasso2d", "select2d"] });
  document.querySelectorAll(`button[data-p="${p.id}"]`).forEach((b) => b.addEventListener("click", () => {
    const log = b.dataset.s === "log";
    const upd = { "yaxis.type": b.dataset.s };
    ann.forEach((a, i) => { upd[`annotations[${i}].y`] = log ? Math.log10(c[a._k].flow) : c[a._k].flow; });
    Plotly.relayout(div, upd);
  }));
}

function footer() {
  $("#footer").innerHTML = `
    <h4>Status</h4>
    <p>${esc(D.status_label)} ${esc(D.method_version)}. Last update ${when(D.generated)}.</p>
    <h4>Method</h4>
    <p>FLASH HP "maximum streamflow" read every 10 minutes at the channel pixel of the gage (0.005° grid). Corrected = raw HP ÷ a fixed divisor learned on past floods;
      likely range from the spread of past floods. Tested on 80 Moca floods at or above the NWS action flow (2021–2026), as a stand-in for an ungaged point upstream (San Sebastián).
      The correction is not tested below the action flow.</p>
    <h4>Data sources</h4>
    <p>NOAA/NSSL FLASH (MRMS Caribbean, FLASH_HP_MAXSTREAMFLOW, NOAA Open Data on AWS). USGS Water Data API (flow 00060; provisional data, may be revised).
      NWS National Water Prediction Service (flood categories, retrieved 2026-12-01). Flamig, Z. L., Vergara, H., Gourley, J. J. (2020), The Ensemble Framework For Flash Flood Forecasting (EF5) v1.2, Geosci. Model Dev. 13, 4943–4958.</p>
    <p>Victoria Vega Zapata, NOAA NERTO / CESSRST-II. Not an official NWS product. Do not use for warnings or decisions.</p>`;
}
