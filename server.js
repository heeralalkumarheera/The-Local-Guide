const express = require('express');
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const app = express();
const PORT = process.env.PORT || 3000;

const PRODUCT_PATH = path.join(__dirname, '.kiro', 'product.md');
const RATINGS_PATH = path.join(__dirname, '.kiro', 'ratings.json');

app.use(express.json());

function loadProduct() {
  const raw = fs.readFileSync(PRODUCT_PATH, 'utf8');
  try {
    // support files that may contain YAML frontmatter or multiple docs
    const docs = yaml.loadAll(raw);
    return docs && docs.length ? docs[0] : {};
  } catch (e) {
    console.error('Failed to parse product.md', e);
    return {};
  }
}

function loadRatings() {
  try {
    if (!fs.existsSync(RATINGS_PATH)) return {};
    const raw = fs.readFileSync(RATINGS_PATH, 'utf8');
    return JSON.parse(raw || '{}');
  } catch (e) {
    console.error('Failed to load ratings', e);
    return {};
  }
}

function saveRatings(ratings) {
  try {
    fs.writeFileSync(RATINGS_PATH, JSON.stringify(ratings, null, 2), 'utf8');
  } catch (e) {
    console.error('Failed to save ratings', e);
  }
}

function timeInRange(rangeStr, hour) {
  if (!rangeStr) return true;
  const parts = rangeStr.split('-').map(s => parseInt(s.split(':')[0], 10));
  if (parts.length !== 2) return true;
  const [start, end] = parts;
  if (isNaN(start) || isNaN(end)) return true;
  if (start <= end) return hour >= start && hour <= end;
  return hour >= start || hour <= end;
}

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/items', (req, res) => {
  const p = loadProduct();
  res.json(p.items || []);
});

app.get('/api/recommend', (req, res) => {
  const { neighborhood, category, time } = req.query;
  const p = loadProduct();
  const ratings = loadRatings();
  let items = (p.items || []).slice();
  if (neighborhood) {
    const n = neighborhood.toLowerCase();
    items = items.filter(i => i.neighborhood && i.neighborhood.toLowerCase().includes(n));
  }
  if (category) {
    const c = category.toLowerCase();
    items = items.filter(i => i.category && i.category.toLowerCase() === c);
  }
  // scoring: neighborhood match, category, time, price preference, rating
  const pricePref = (req.query.price_pref || '').toLowerCase();
  const hour = time ? parseInt(time.split(':')[0], 10) : null;
  const scored = items.map(i => {
    let score = 0;
    if (neighborhood && i.neighborhood && i.neighborhood.toLowerCase().includes(neighborhood.toLowerCase())) score += 2;
    if (category && i.category && i.category.toLowerCase() === category.toLowerCase()) score += 1;
    if (hour !== null && timeInRange(i.best_time || '', hour)) score += 1;
    // simple price preference matching
    try {
      const pr = i.price_range || '';
      const nums = pr.match(/(\d+)/g) || [];
      const low = nums.length ? parseInt(nums[0], 10) : 0;
      const high = nums.length>1 ? parseInt(nums[1], 10) : low;
      if (pricePref === 'low' && high <= 80) score += 1;
      if (pricePref === 'medium' && low >=50 && high <=200) score += 1;
      if (pricePref === 'high' && low >=150) score += 1;
    } catch (e) {}
    // rating influence
    const r = ratings[i.name];
    const avg = r && r.count ? (r.sum / r.count) : 0;
    score += avg * 0.5; // rated items get a boost (scale 0-2.5)
    return { item: i, score: Math.round(score*100)/100, avgRating: avg };
  });
  scored.sort((a,b)=>b.score - a.score);
  res.json({ query: req.query, results: scored });
});

app.post('/api/rate', (req, res) => {
  const { name, rating } = req.body;
  if (!name || !rating) return res.status(400).json({ error: 'name and rating required' });
  const rts = loadRatings();
  const cur = rts[name] || { count: 0, sum: 0 };
  cur.count += 1;
  cur.sum += Number(rating);
  rts[name] = cur;
  saveRatings(rts);
  return res.json({ name, avg: cur.sum/cur.count, count: cur.count });
});

app.get('/api/phrases', (req, res) => {
  const p = loadProduct();
  res.json(p.phrases || []);
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
