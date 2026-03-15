/**
 * Data Fetching Layer
 * Handles all external data retrieval: Yahoo Finance, FRED, Ken French, q-factors, Damodaran
 */

const CORS_PROXY = 'https://api.allorigins.win/raw?url=';

// ─── Yahoo Finance ───────────────────────────────────────────────────────────

export async function fetchStockData(ticker, range = '10y', interval = '1mo') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}&includeAdjustedClose=true`;
  const res = await fetchWithFallback(url);
  const data = await res.json();
  if (!data.chart?.result?.[0]) throw new Error(`No data found for ticker: ${ticker}`);
  const result = data.chart.result[0];
  const timestamps = result.timestamp || [];
  const adjClose = result.indicators.adjclose?.[0]?.adjclose ||
    result.indicators.quote?.[0]?.close || [];
  const prices = timestamps.map((ts, i) => ({
    date: new Date(ts * 1000),
    dateStr: formatYearMonth(new Date(ts * 1000)),
    price: adjClose[i],
  })).filter(p => p.price != null && !isNaN(p.price));
  return prices;
}

export async function fetchCurrentQuote(ticker) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=5d&interval=1d`;
  const res = await fetchWithFallback(url);
  const data = await res.json();
  if (!data.chart?.result?.[0]) throw new Error(`No quote data for: ${ticker}`);
  const result = data.chart.result[0];
  const meta = result.meta;
  const prices = result.indicators.adjclose?.[0]?.adjclose ||
    result.indicators.quote?.[0]?.close || [];
  const currentPrice = prices.filter(p => p != null).pop() || meta.regularMarketPrice;
  return {
    price: currentPrice,
    marketCap: meta.regularMarketPrice * (meta.sharesOutstanding || 0),
    sharesOutstanding: meta.sharesOutstanding || null,
    currency: meta.currency,
    exchangeName: meta.exchangeName,
  };
}

export async function fetchDailyReturns(ticker, years = 3) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${years}y&interval=1d&includeAdjustedClose=true`;
  const res = await fetchWithFallback(url);
  const data = await res.json();
  if (!data.chart?.result?.[0]) throw new Error(`No daily data for: ${ticker}`);
  const result = data.chart.result[0];
  const timestamps = result.timestamp || [];
  const adjClose = result.indicators.adjclose?.[0]?.adjclose ||
    result.indicators.quote?.[0]?.close || [];
  const prices = timestamps.map((ts, i) => ({
    date: new Date(ts * 1000),
    price: adjClose[i],
  })).filter(p => p.price != null && !isNaN(p.price));

  const returns = [];
  for (let i = 1; i < prices.length; i++) {
    returns.push({
      date: prices[i].date,
      ret: (prices[i].price / prices[i - 1].price) - 1,
    });
  }
  return returns;
}

// ─── FRED API ────────────────────────────────────────────────────────────────

export async function fetchFredSeries(seriesId, apiKey, startDate = null) {
  let url;
  if (apiKey) {
    url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${apiKey}&file_type=json&sort_order=desc&limit=10000`;
    if (startDate) url += `&observation_start=${startDate}`;
  } else {
    url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=DEMO_KEY&file_type=json&sort_order=desc&limit=10000`;
  }
  try {
    const res = await fetchWithFallback(url);
    const data = await res.json();
    if (!data.observations) return null;
    return data.observations
      .map(o => ({ date: o.date, value: parseFloat(o.value) }))
      .filter(o => !isNaN(o.value));
  } catch {
    return null;
  }
}

export async function fetchAllFredData(apiKey) {
  const series = {
    DGS10: 'DGS10',
    DGS30: 'DGS30',
    BAA: 'BAA',
    AAA: 'AAA',
    VIXCLS: 'VIXCLS',
    T10YIE: 'T10YIE',
  };

  const results = {};
  const promises = Object.entries(series).map(async ([key, id]) => {
    results[key] = await fetchFredSeries(id, apiKey, '2000-01-01');
  });
  await Promise.all(promises);
  return results;
}

// ─── Ken French Factor Data ─────────────────────────────────────────────────

export async function fetchFamaFrenchFactors() {
  const url = 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_5_Factors_2x3_CSV.zip';
  try {
    const res = await fetchWithFallback(url, true);
    const arrayBuffer = await res.arrayBuffer();
    const csvText = await extractCSVFromZip(arrayBuffer);
    return parseFamaFrenchCSV(csvText);
  } catch (e) {
    console.error('Failed to fetch FF5 factors:', e);
    return null;
  }
}

function parseFamaFrenchCSV(csvText) {
  const lines = csvText.split('\n');
  const data = [];
  let started = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (started) break; // End of monthly data section
      continue;
    }
    // Monthly data starts with a 6-digit date (YYYYMM)
    const match = trimmed.match(/^(\d{6})\s*,/);
    if (match) {
      started = true;
      const parts = trimmed.split(',').map(s => s.trim());
      if (parts.length >= 7) {
        const dateStr = parts[0];
        const year = parseInt(dateStr.substring(0, 4));
        const month = parseInt(dateStr.substring(4, 6));
        data.push({
          date: new Date(year, month - 1, 1),
          dateStr: `${year}-${String(month).padStart(2, '0')}`,
          MktRF: parseFloat(parts[1]) / 100, // CRITICAL: Convert from percentage points
          SMB: parseFloat(parts[2]) / 100,
          HML: parseFloat(parts[3]) / 100,
          RMW: parseFloat(parts[4]) / 100,
          CMA: parseFloat(parts[5]) / 100,
          RF: parseFloat(parts[6]) / 100,
        });
      }
    }
  }
  return data.filter(d => !Object.values(d).some(v => typeof v === 'number' && isNaN(v)));
}

async function extractCSVFromZip(arrayBuffer) {
  // Minimal ZIP extraction - find the CSV file in the ZIP
  const bytes = new Uint8Array(arrayBuffer);

  // Find local file header (PK\x03\x04)
  let offset = 0;
  while (offset < bytes.length - 4) {
    if (bytes[offset] === 0x50 && bytes[offset + 1] === 0x4B &&
      bytes[offset + 2] === 0x03 && bytes[offset + 3] === 0x04) {
      break;
    }
    offset++;
  }

  if (offset >= bytes.length - 30) throw new Error('Invalid ZIP');

  const compressionMethod = bytes[offset + 8] | (bytes[offset + 9] << 8);
  const compressedSize = bytes[offset + 18] | (bytes[offset + 19] << 8) |
    (bytes[offset + 20] << 16) | (bytes[offset + 21] << 24);
  const uncompressedSize = bytes[offset + 22] | (bytes[offset + 23] << 8) |
    (bytes[offset + 24] << 16) | (bytes[offset + 25] << 24);
  const fileNameLen = bytes[offset + 26] | (bytes[offset + 27] << 8);
  const extraFieldLen = bytes[offset + 28] | (bytes[offset + 29] << 8);

  const dataStart = offset + 30 + fileNameLen + extraFieldLen;

  if (compressionMethod === 0) {
    // Stored (no compression)
    const rawData = bytes.slice(dataStart, dataStart + uncompressedSize);
    return new TextDecoder().decode(rawData);
  } else if (compressionMethod === 8) {
    // Deflate
    const compressedData = bytes.slice(dataStart, dataStart + compressedSize);
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedData);
    writer.close();
    const reader = ds.readable.getReader();
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    const result = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of chunks) {
      result.set(chunk, pos);
      pos += chunk.length;
    }
    return new TextDecoder().decode(result);
  }
  throw new Error(`Unsupported compression method: ${compressionMethod}`);
}

// ─── q-Factor Data ──────────────────────────────────────────────────────────

export async function fetchQFactors() {
  const urls = [
    'https://global-q.org/uploads/1/2/2/6/122679606/q5_factors_monthly_2024.csv',
    'https://global-q.org/uploads/1/2/2/6/122679606/q5_factors_monthly_2023.csv',
    'https://global-q.org/uploads/1/2/2/6/122679606/q5_factors_monthly.csv',
  ];
  for (const url of urls) {
    try {
      const res = await fetchWithFallback(url, true);
      const text = await res.text();
      return parseQFactorCSV(text);
    } catch {
      continue;
    }
  }
  return null;
}

function parseQFactorCSV(text) {
  const lines = text.split('\n');
  const data = [];
  let headerIdx = -1;
  let headers = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const parts = trimmed.split(',').map(s => s.trim());
    // Look for header with year/month or date fields
    if (headerIdx < 0) {
      const lower = parts.map(p => p.toLowerCase());
      if (lower.includes('year') || lower.includes('r_mkt') || lower.includes('mkt')) {
        headers = lower;
        headerIdx = i;
        continue;
      }
    }
    if (headerIdx >= 0 && parts.length >= 4) {
      const row = {};
      headers.forEach((h, j) => { row[h] = parts[j]; });

      let year, month;
      if (row.year && row.month) {
        year = parseInt(row.year);
        month = parseInt(row.month);
      } else {
        continue;
      }
      if (isNaN(year) || isNaN(month)) continue;

      // q-factor returns - find the right column names
      const mkt = parseFloat(row.r_mkt || row.mkt || row['r_mkt-rf'] || 0) / 100;
      const me = parseFloat(row.r_me || row.me || 0) / 100;
      const ia = parseFloat(row.r_ia || row.ia || 0) / 100;
      const roe = parseFloat(row.r_roe || row.roe || 0) / 100;
      const eg = parseFloat(row.r_eg || row.eg || 0) / 100; // q5 has expected growth

      data.push({
        date: new Date(year, month - 1, 1),
        dateStr: `${year}-${String(month).padStart(2, '0')}`,
        MktRF: mkt,
        R_ME: me,
        R_IA: ia,
        R_ROE: roe,
        R_EG: eg,
      });
    }
  }
  return data.filter(d => !isNaN(d.MktRF));
}

// ─── Damodaran Data ─────────────────────────────────────────────────────────

export async function fetchDamodaranERP() {
  try {
    const url = 'https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/implpr.html';
    const res = await fetchWithFallback(url, true);
    const text = await res.text();
    // Try to parse the implied ERP from the HTML table
    const match = text.match(/Implied Premium[^<]*<[^>]*>[^<]*<[^>]*>[\s\S]*?(\d+\.?\d*)%/i);
    if (match) return parseFloat(match[1]) / 100;
    // Alternative: look for the most recent ERP value
    const nums = text.match(/\d\.\d{2}%/g);
    if (nums && nums.length > 0) {
      const last = nums[nums.length - 1];
      return parseFloat(last) / 100;
    }
    return null;
  } catch {
    return null;
  }
}

// Damodaran synthetic rating table (Interest Coverage → Rating → Default Spread in bps)
export const SYNTHETIC_RATING_TABLE = [
  { minIC: 12.5, maxIC: Infinity, rating: 'AAA', spread: 63 },
  { minIC: 9.5, maxIC: 12.5, rating: 'AA', spread: 78 },
  { minIC: 7.5, maxIC: 9.5, rating: 'A+', spread: 98 },
  { minIC: 6.0, maxIC: 7.5, rating: 'A', spread: 108 },
  { minIC: 4.5, maxIC: 6.0, rating: 'A-', spread: 122 },
  { minIC: 4.0, maxIC: 4.5, rating: 'BBB+', spread: 156 },
  { minIC: 3.5, maxIC: 4.0, rating: 'BBB', spread: 175 },
  { minIC: 3.0, maxIC: 3.5, rating: 'BBB-', spread: 200 },
  { minIC: 2.5, maxIC: 3.0, rating: 'BB+', spread: 250 },
  { minIC: 2.0, maxIC: 2.5, rating: 'BB', spread: 300 },
  { minIC: 1.5, maxIC: 2.0, rating: 'B+', spread: 400 },
  { minIC: 1.25, maxIC: 1.5, rating: 'B', spread: 500 },
  { minIC: 0.8, maxIC: 1.25, rating: 'B-', spread: 600 },
  { minIC: 0.5, maxIC: 0.8, rating: 'CCC', spread: 850 },
  { minIC: -Infinity, maxIC: 0.5, rating: 'CC/D', spread: 1100 },
];

export function getSyntheticRating(interestCoverage) {
  for (const row of SYNTHETIC_RATING_TABLE) {
    if (interestCoverage >= row.minIC && interestCoverage < row.maxIC) {
      return { rating: row.rating, spread: row.spread };
    }
  }
  return { rating: 'CCC', spread: 850 };
}

// Credit rating to default spread mapping
export const CREDIT_RATING_SPREADS = {
  'AAA': 63, 'AA+': 70, 'AA': 78, 'AA-': 88,
  'A+': 98, 'A': 108, 'A-': 122,
  'BBB+': 156, 'BBB': 175, 'BBB-': 200,
  'BB+': 250, 'BB': 300, 'BB-': 350,
  'B+': 400, 'B': 500, 'B-': 600,
  'CCC': 850, 'CC': 1100, 'C': 1100, 'D': 1100,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function fetchWithFallback(url, useCorsProxy = false) {
  try {
    const directRes = await fetch(url, { mode: 'cors' });
    if (directRes.ok) return directRes;
  } catch { /* try proxy */ }

  if (useCorsProxy) {
    const proxyUrl = CORS_PROXY + encodeURIComponent(url);
    const proxyRes = await fetch(proxyUrl);
    if (proxyRes.ok) return proxyRes;
  }

  throw new Error(`Failed to fetch: ${url}`);
}

function formatYearMonth(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function computeMonthlyReturns(prices) {
  const returns = [];
  for (let i = 1; i < prices.length; i++) {
    returns.push({
      date: prices[i].date,
      dateStr: prices[i].dateStr,
      ret: (prices[i].price / prices[i - 1].price) - 1,
    });
  }
  return returns;
}
