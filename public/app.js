const pageInput = document.getElementById("pageInput");
const limitInput = document.getElementById("limitInput");
const playersInput = document.getElementById("playersInput");
const ageMaxInput = document.getElementById("ageMaxInput");
const weightMinInput = document.getElementById("weightMinInput");
const weightMaxInput = document.getElementById("weightMaxInput");
const timeMinInput = document.getElementById("timeMinInput");
const timeMaxInput = document.getElementById("timeMaxInput");

const loadButton = document.getElementById("loadButton");
const resetButton = document.getElementById("resetButton");
const tableBody = document.getElementById("tableBody");
const statusText = document.getElementById("statusText");
const metaText = document.getElementById("metaText");

let allGames = [];
let isLoading = false;

function parseNumber(value) {
  if (value === "" || value === null || value === undefined) return null;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function formatRange(min, max, suffix = "") {
  if (min == null && max == null) return "N/A";
  if (min != null && max != null && min !== max) return `${min}-${max}${suffix}`;
  return `${min ?? max}${suffix}`;
}

function formatList(values) {
  if (!values || values.length === 0) {
    return `<span class="muted">N/A</span>`;
  }
  return `<div class="chips">${values.map((value) => `<span class="chip">${value}</span>`).join("")}</div>`;
}

function createRow(game) {
  const row = document.createElement("tr");
  row.innerHTML = `
    <td>${game.rank ?? "N/A"}</td>
    <td>
      <div class="game-cell">
        <img class="thumb" src="${game.thumbnail || ""}" alt="" loading="lazy" />
        <div>
          <a href="${game.bggUrl}" target="_blank" rel="noreferrer">${game.title}</a>
        </div>
      </div>
    </td>
    <td>${game.year ?? "N/A"}</td>
    <td>${game.type || `<span class="muted">N/A</span>`}</td>
    <td>${formatRange(game.minPlayers, game.maxPlayers)}</td>
    <td>${game.bestPlayers || `<span class="muted">N/A</span>`}</td>
    <td>${formatRange(game.minPlayTime, game.maxPlayTime, " min")}</td>
    <td>${game.minAge != null ? `${game.minAge}+` : `<span class="muted">N/A</span>`}</td>
    <td>${game.weight != null ? game.weight.toFixed(2) : `<span class="muted">N/A</span>`}</td>
    <td>${game.geekRating != null ? game.geekRating.toFixed(3) : "N/A"}</td>
    <td>${game.avgRating != null ? game.avgRating.toFixed(2) : "N/A"}</td>
    <td>${game.numVoters?.toLocaleString?.() || "N/A"}</td>
    <td>${formatList(game.designers)}</td>
    <td>${formatList(game.publishers)}</td>
    <td>${formatList(game.categories)}</td>
    <td>${formatList(game.mechanics)}</td>
    <td>${game.description || `<span class="muted">N/A</span>`}</td>
  `;
  return row;
}

function passesFilters(game) {
  const players = parseNumber(playersInput.value);
  const ageMax = parseNumber(ageMaxInput.value);
  const weightMin = parseNumber(weightMinInput.value);
  const weightMax = parseNumber(weightMaxInput.value);
  const timeMin = parseNumber(timeMinInput.value);
  const timeMax = parseNumber(timeMaxInput.value);

  if (players != null) {
    if (game.minPlayers == null || game.maxPlayers == null) return false;
    if (!(players >= game.minPlayers && players <= game.maxPlayers)) return false;
  }

  if (ageMax != null) {
    if (game.minAge == null || game.minAge > ageMax) return false;
  }

  if (weightMin != null) {
    if (game.weight == null || game.weight < weightMin) return false;
  }

  if (weightMax != null) {
    if (game.weight == null || game.weight > weightMax) return false;
  }

  if (timeMin != null) {
    if (game.maxPlayTime == null || game.maxPlayTime < timeMin) return false;
  }

  if (timeMax != null) {
    if (game.minPlayTime == null || game.minPlayTime > timeMax) return false;
  }

  return true;
}

function renderTable() {
  const filtered = allGames.filter(passesFilters);
  tableBody.innerHTML = "";

  for (const game of filtered) {
    tableBody.appendChild(createRow(game));
  }

  statusText.textContent = `Showing ${filtered.length} of ${allGames.length} loaded games.`;
}

async function loadCatalog() {
  if (isLoading) return;
  isLoading = true;
  loadButton.disabled = true;
  statusText.textContent = "Loading catalog and details...";
  metaText.textContent = "";

  try {
    const page = Math.max(1, parseNumber(pageInput.value) || 1);
    const limit = Math.min(100, Math.max(1, parseNumber(limitInput.value) || 50));
    const response = await fetch(`/api/boardgames?page=${page}&limit=${limit}`);

    if (!response.ok) {
      throw new Error(`API request failed (${response.status})`);
    }

    const payload = await response.json();
    allGames = payload.items || [];
    renderTable();

    metaText.textContent = `Catalog page ${payload.page} | loaded ${payload.items.length} rows | source: ${payload.sourceUrl}`;
  } catch (error) {
    statusText.textContent = "Failed to load catalog.";
    metaText.textContent = error instanceof Error ? error.message : "Unknown error";
  } finally {
    isLoading = false;
    loadButton.disabled = false;
  }
}

function resetFilters() {
  playersInput.value = "";
  ageMaxInput.value = "";
  weightMinInput.value = "";
  weightMaxInput.value = "";
  timeMinInput.value = "";
  timeMaxInput.value = "";
  renderTable();
}

loadButton.addEventListener("click", loadCatalog);
resetButton.addEventListener("click", resetFilters);

[playersInput, ageMaxInput, weightMinInput, weightMaxInput, timeMinInput, timeMaxInput].forEach((element) => {
  element.addEventListener("input", renderTable);
});

loadCatalog();
