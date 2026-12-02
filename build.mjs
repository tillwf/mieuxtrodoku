import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const BASE_URL = "https://metrodoku.fr";

async function fetchText(url) {
  const res = await fetch(url, { headers: { "User-Agent": "mieuxtrodoku-daily-builder" } });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return res.text();
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": "mieuxtrodoku-daily-builder" } });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mieuxtrodoku-"));
  const jsDir = path.join(tmpDir, "js");
  fs.mkdirSync(jsDir, { recursive: true });

  try {
    // Download upstream ES modules without cache-busting query params so we always get the latest version.
    const jsFiles = [
      "config.js",
      "data.js",
      "game.js",
      "utils.js",
      "supabase.js",
      "published-grids.js"
    ];

    await Promise.all(
      jsFiles.map(async (file) => {
        const raw = await fetchText(`${BASE_URL}/js/${file}?v=${Date.now()}`);
        // Strip ?v=... from relative JS imports so Node ESM resolves local files.
        const cleaned = raw.replace(/(\.js)\?v=[^"'`]+/g, "$1");
        fs.writeFileSync(path.join(jsDir, file), cleaned, "utf8");
      })
    );

    const rawStations = await fetchJson(`${BASE_URL}/data/stations.json?v=${Date.now()}`);

    const { FACT_DEFINITIONS } = await import(pathToFileURL(path.join(jsDir, "config.js")).href);
    const { normalizeStationsData } = await import(pathToFileURL(path.join(jsDir, "data.js")).href);
    const { createDailyGame, getPossibleStationsForCell } = await import(
      pathToFileURL(path.join(jsDir, "game.js")).href
    );
    const { fetchPublishedDailyGrid } = await import(
      pathToFileURL(path.join(jsDir, "published-grids.js")).href
    );
    const { getDateKey } = await import(pathToFileURL(path.join(jsDir, "utils.js")).href);

    const stations = normalizeStationsData(rawStations);
    const dateKey = process.argv[2] || getDateKey(new Date(), "Europe/Paris");
    const published = await fetchPublishedDailyGrid(dateKey);

    const game = createDailyGame(
      stations,
      FACT_DEFINITIONS,
      dateKey,
      published
        ? {
            rowIds: published.rowIds,
            columnIds: published.columnIds
          }
        : {}
    );

    if (!game) {
      throw new Error(`Could not create daily game for ${dateKey}`);
    }

    const metroLineOrder = (line) => {
      const m = /^(\d+)(.*)$/.exec(line);
      if (!m) return [999, line];
      return [Number(m[1]), m[2]];
    };

    const compactStations = stations
      .map((s) => {
        const allLines = [...new Set([...(s.corresp_metro || []), ...(s.corresp_metro_RER || [])])];
        const metro = allLines
          .filter((l) => !/^[A-E]$/.test(l))
          .sort((a, b) => {
            const [na, sa] = metroLineOrder(a);
            const [nb, sb] = metroLineOrder(b);
            return na !== nb ? na - nb : sa.localeCompare(sb);
          });
        const rer = allLines.filter((l) => /^[A-E]$/.test(l)).sort();
        return { id: s.id, nom: s.nom, metro, rer };
      })
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

    const cells = {};
    let totalAnswers = 0;
    for (const row of game.rows) {
      for (const col of game.columns) {
        const possible = getPossibleStationsForCell(stations, row, col).map((s) => s.id);
        cells[`${row.id}::${col.id}`] = possible;
        totalAnswers += possible.length;
      }
    }

    const puzzleData = {
      dateKey,
      source: BASE_URL,
      totalAnswers,
      rows: game.rows.map((r) => ({ id: r.id, label: r.label, description: r.description })),
      columns: game.columns.map((c) => ({ id: c.id, label: c.label, description: c.description })),
      cells
    };

    const templatePath = path.resolve("template.html");
    let html = fs.readFileSync(templatePath, "utf8");
    html = html
      .replaceAll("__DATE_KEY__", dateKey)
      .replaceAll("__TOTAL_ANSWERS__", String(totalAnswers))
      .replace("__PUZZLE_JSON__", JSON.stringify(puzzleData))
      .replace("__STATIONS_JSON__", JSON.stringify(compactStations));

    const distDir = path.resolve("dist");
    const upstreamJsDir = path.join(distDir, "upstream", "js");
    const upstreamDataDir = path.join(distDir, "upstream", "data");
    fs.mkdirSync(upstreamJsDir, { recursive: true });
    fs.mkdirSync(upstreamDataDir, { recursive: true });

    for (const file of jsFiles) {
      fs.copyFileSync(path.join(jsDir, file), path.join(upstreamJsDir, file));
    }
    fs.writeFileSync(path.join(upstreamDataDir, "stations.json"), JSON.stringify(rawStations), "utf8");

    const outPath = path.join(distDir, "index.html");
    fs.writeFileSync(outPath, html, "utf8");

    console.log(
      `Built ${outPath} for ${dateKey} (${published ? "published" : "seeded fallback"}, ${totalAnswers} answers across 9 cells)`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
