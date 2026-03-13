const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const BROWSE_CACHE_TTL_MS = 5 * 60 * 1000;
const DETAIL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20 * 1000;

const browseCache = new Map();
const detailCache = new Map();

function toMirrorUrl(url) {
  const cleaned = url.replace(/^https?:\/\//, "");
  return `https://r.jina.ai/http://${cleaned}`;
}

async function fetchText(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Request failed (${response.status}) for ${url}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

function parseBrowseLine(line) {
  if (!line.startsWith("| [](https://boardgamegeek.com/)")) {
    return null;
  }

  const cells = line.split("|").map((cell) => cell.trim());
  if (cells.length < 8) {
    return null;
  }

  const rankCell = cells[1];
  const gameCell = cells[2];
  const titleCell = cells[3];
  const geekRatingCell = cells[4];
  const avgRatingCell = cells[5];
  const votersCell = cells[6];

  const rankMatch = rankCell.match(/(\d+)$/);
  const gameMatch = gameCell.match(/\]\((https?:\/\/.+)\)\]\(https?:\/\/boardgamegeek\.com\/boardgame\/(\d+)\/([^)]+)\)\s*$/);
  const titleMatch = titleCell.match(/\[(.+?)\]\(https?:\/\/boardgamegeek\.com\/boardgame\/\d+\/[^)]+\)\((\d{4})\)\s*(.*)$/);

  if (!rankMatch || !gameMatch || !titleMatch) {
    return null;
  }

  const rank = rankMatch[1];
  const thumbnail = gameMatch[1];
  const id = gameMatch[2];
  const slug = gameMatch[3];
  const title = titleMatch[1];
  const year = titleMatch[2];
  const description = titleMatch[3];
  const geekRating = geekRatingCell;
  const avgRating = avgRatingCell;
  const numVoters = votersCell;

  return {
    id: Number(id),
    rank: Number(rank),
    slug,
    title: title.trim(),
    year: Number(year),
    description: description.trim(),
    thumbnail,
    geekRating: Number(geekRating),
    avgRating: Number(avgRating),
    numVoters: Number(numVoters.replaceAll(",", "")),
    bggUrl: `https://boardgamegeek.com/boardgame/${id}/${slug}`,
  };
}

function extractLinksWithinChunk(chunk) {
  const links = [...chunk.matchAll(/\[([^\]]+)\]\(https?:\/\/boardgamegeek\.com\/[^)]+\)/g)];
  const excluded = new Set(["N/A", "Learn more about complexity ratings"]);
  const cleaned = links
    .map((entry) => entry[1].trim())
    .filter(Boolean)
    .filter((item) => !excluded.has(item))
    .filter((item) => !/^\+\s*\d+\s+more$/i.test(item));
  return [...new Set(cleaned)];
}

function extractSection(text, headingRegex, endRegex) {
  const startMatch = text.match(headingRegex);
  if (!startMatch || startMatch.index == null) {
    return "";
  }

  const start = startMatch.index + startMatch[0].length;
  const rest = text.slice(start);
  const endMatch = rest.match(endRegex);
  const end = endMatch && endMatch.index != null ? endMatch.index : rest.length;
  return rest.slice(0, end);
}

function parseDetailMarkdown(markdown) {
  const playersRange = markdown.match(/(\d+)\s*[–-]\s*(\d+)\s*Players/i);
  const singlePlayers = markdown.match(/(\d+)\s*Players/i);
  const bestPlayers = markdown.match(/Best:\s*(\d+\s*(?:[–-]\s*\d+)?)/i);

  const playTimeRange = markdown.match(/(\d+)\s*[–-]\s*(\d+)\s*Min/i);
  const playTimeSingle = markdown.match(/(\d+)\s*Min/i);
  const ageMatch = markdown.match(/Age:\s*(\d+)\+/i);
  const weightMatch = markdown.match(/Weight:\s*(?:––\s*)?([\d.]+)\s*\/\s*5/i);

  const designerSection = extractSection(
    markdown,
    /####\s+\*\*Designer\*\*/i,
    /\n\*\s+####\s+\*\*[A-Za-z ]+\*\*/,
  );
  const publisherSection = extractSection(
    markdown,
    /####\s+\*\*Publisher\*\*/i,
    /\n\*\s+####\s+\*\*[A-Za-z ]+\*\*/,
  );

  const categorySection = extractSection(markdown, /####\s+Category/i, /\n\*   \[\]\(https?:\/\/boardgamegeek\.com\/\)\n####\s+/);
  const mechanismSection = extractSection(markdown, /####\s+Mechanism/i, /\n\*   \[\]\(https?:\/\/boardgamegeek\.com\/\)\n####\s+/);
  const familySection = extractSection(markdown, /####\s+Family/i, /\n\*   \[\]\(https?:\/\/boardgamegeek\.com\/\)\n####\s+/);

  const typeMatch = markdown.match(/####\s+Type\s*\n\n\[([^\]]+)\]/i);

  return {
    minPlayers: playersRange ? Number(playersRange[1]) : singlePlayers ? Number(singlePlayers[1]) : null,
    maxPlayers: playersRange ? Number(playersRange[2]) : singlePlayers ? Number(singlePlayers[1]) : null,
    bestPlayers: bestPlayers ? bestPlayers[1].replace(/\s+/g, " ").trim() : null,
    minPlayTime: playTimeRange ? Number(playTimeRange[1]) : playTimeSingle ? Number(playTimeSingle[1]) : null,
    maxPlayTime: playTimeRange ? Number(playTimeRange[2]) : playTimeSingle ? Number(playTimeSingle[1]) : null,
    minAge: ageMatch ? Number(ageMatch[1]) : null,
    weight: weightMatch ? Number(weightMatch[1]) : null,
    type: typeMatch ? typeMatch[1].trim() : null,
    designers: extractLinksWithinChunk(designerSection),
    publishers: extractLinksWithinChunk(publisherSection),
    categories: extractLinksWithinChunk(categorySection),
    mechanics: extractLinksWithinChunk(mechanismSection),
    families: extractLinksWithinChunk(familySection),
  };
}

async function fetchBrowsePage(page) {
  const cacheKey = String(page);
  const now = Date.now();
  const cached = browseCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const sourceUrl = `https://boardgamegeek.com/browse/boardgame?page=${page}`;
  const markdown = await fetchText(toMirrorUrl(sourceUrl));
  const lines = markdown.split("\n");
  const rows = lines.map(parseBrowseLine).filter(Boolean);

  const data = { sourceUrl, rows, fetchedAt: new Date().toISOString() };
  browseCache.set(cacheKey, { data, expiresAt: now + BROWSE_CACHE_TTL_MS });
  return data;
}

async function fetchGameDetail(id, slug) {
  const cacheKey = String(id);
  const now = Date.now();
  const cached = detailCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const sourceUrl = `https://boardgamegeek.com/boardgame/${id}/${slug || ""}`;
  const markdown = await fetchText(toMirrorUrl(sourceUrl));
  const details = parseDetailMarkdown(markdown);

  detailCache.set(cacheKey, { data: details, expiresAt: now + DETAIL_CACHE_TTL_MS });
  return details;
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function consume() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => consume());
  await Promise.all(workers);
  return results;
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/boardgames", async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));

  try {
    const browseData = await fetchBrowsePage(page);
    const baseItems = browseData.rows.slice(0, limit);

    const enrichedItems = await mapWithConcurrency(baseItems, 8, async (item) => {
      try {
        const details = await fetchGameDetail(item.id, item.slug);
        return { ...item, ...details };
      } catch (error) {
        return {
          ...item,
          minPlayers: null,
          maxPlayers: null,
          bestPlayers: null,
          minPlayTime: null,
          maxPlayTime: null,
          minAge: null,
          weight: null,
          type: null,
          designers: [],
          publishers: [],
          categories: [],
          mechanics: [],
          families: [],
          detailError: error instanceof Error ? error.message : "Unknown error",
        };
      }
    });

    res.json({
      sourceUrl: browseData.sourceUrl,
      fetchedAt: new Date().toISOString(),
      page,
      limit,
      totalFromCatalogPage: browseData.rows.length,
      items: enrichedItems,
    });
  } catch (error) {
    res.status(500).json({
      error: "Failed to load board game catalog data.",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.listen(PORT, () => {
  console.log(`Board game catalog app running at http://localhost:${PORT}`);
});
