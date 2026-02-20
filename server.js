const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3030;
const PUBLIC_DIR = path.join(__dirname, 'public');

const INTENT_PATTERNS = {
  buying: [
    /recommend/i,
    /what\s+tool/i,
    /best\s+(tool|software|platform)/i,
    /budget/i,
    /pricing/i,
    /paid\s+plan/i,
    /willing\s+to\s+pay/i,
    /need\s+a\s+tool/i
  ],
  pain: [
    /struggl/i,
    /frustrat/i,
    /pain/i,
    /takes\s+too\s+long/i,
    /can'?t\s+find/i,
    /stuck/i,
    /overwhelmed/i,
    /manual/i,
    /waste\s+of\s+time/i
  ],
  urgency: [
    /asap/i,
    /urgent/i,
    /today/i,
    /this\s+week/i,
    /deadline/i,
    /launch/i
  ],
  diyFail: [
    /tried\s+.*\s+didn'?t\s+work/i,
    /nothing\s+works/i,
    /still\s+not\s+working/i,
    /spent\s+\$?\d+/i
  ]
};

function scorePost(post, keywordRegexes = []) {
  const haystack = `${post.title || ''}\n${post.selftext || ''}`;
  let score = 0;
  const matched = [];

  for (const [bucket, patterns] of Object.entries(INTENT_PATTERNS)) {
    for (const pattern of patterns) {
      if (pattern.test(haystack)) {
        matched.push(bucket);
        if (bucket === 'buying') score += 18;
        if (bucket === 'pain') score += 12;
        if (bucket === 'urgency') score += 10;
        if (bucket === 'diyFail') score += 8;
      }
    }
  }

  let keywordHits = 0;
  for (const rx of keywordRegexes) {
    if (rx.test(haystack)) keywordHits += 1;
  }
  score += Math.min(20, keywordHits * 4);

  score += Math.min(10, Math.log10((post.num_comments || 0) + 1) * 6);
  score += Math.min(8, Math.log10((post.score || 0) + 1) * 4);

  const ageHours = Math.max(1, (Date.now() / 1000 - (post.created_utc || 0)) / 3600);
  score += Math.max(0, 16 - Math.log2(ageHours));

  return {
    intentScore: Math.round(score),
    signals: [...new Set(matched)],
    keywordHits
  };
}

function opener(post) {
  const title = (post.title || '').replace(/\s+/g, ' ').trim();
  return `Saw your post about "${title.slice(0, 90)}${title.length > 90 ? '…' : ''}" — quick thought: I built a small workflow for this exact issue. Happy to share if useful.`;
}

async function fetchSubreddit(subreddit, query, time = 'month', limit = 30) {
  const safeSub = subreddit.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeSub) return [];

  const now = Math.floor(Date.now() / 1000);
  const timeToSecs = { week: 7 * 24 * 3600, month: 30 * 24 * 3600, year: 365 * 24 * 3600, all: null };
  const since = timeToSecs[time] ? now - timeToSecs[time] : null;

  const endpoint = new URL('https://api.pullpush.io/reddit/search/submission/');
  endpoint.searchParams.set('subreddit', safeSub);
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('sort', 'desc');
  endpoint.searchParams.set('sort_type', 'created_utc');
  endpoint.searchParams.set('size', String(Math.min(100, Math.max(5, limit))));
  if (since) endpoint.searchParams.set('after', String(since));

  const res = await fetch(endpoint);
  if (!res.ok) throw new Error(`Reddit mirror fetch failed for r/${safeSub}: ${res.status}`);

  const data = await res.json();
  return (data?.data || []).map((x) => ({
    ...x,
    permalink: x.permalink || (x.id && x.subreddit ? `/r/${x.subreddit}/comments/${x.id}/` : null)
  }));
}

async function handleSearch(req, res) {
  try {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    await new Promise((resolve) => req.on('end', resolve));
    const payload = JSON.parse(body || '{}');

    const problem = (payload.problem || '').trim();
    const subreddits = (payload.subreddits || 'SaaS,Entrepreneur,smallbusiness,startups').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8);
    const keywords = (payload.keywords || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12);
    const limit = Number(payload.limit || 20);
    const time = (payload.time || 'month').trim();

    if (!problem || subreddits.length === 0) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'problem and at least one subreddit are required.' }));
      return;
    }

    const queryParts = [problem, ...keywords].filter(Boolean);
    const query = queryParts.join(' ');
    const keywordRegexes = queryParts.map((k) => new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));

    const rawSets = await Promise.allSettled(subreddits.map((s) => fetchSubreddit(s, query, time, 40)));
    const posts = [];
    const errors = [];

    rawSets.forEach((result, idx) => {
      if (result.status === 'fulfilled') posts.push(...result.value);
      else errors.push(`r/${subreddits[idx]}: ${result.reason.message}`);
    });

    const dedup = new Map();
    for (const post of posts) {
      const key = post.permalink || `${post.subreddit}-${post.id}`;
      if (!dedup.has(key)) dedup.set(key, post);
    }

    const ranked = [...dedup.values()].map((post) => {
      const s = scorePost(post, keywordRegexes);
      return {
        id: post.id,
        subreddit: post.subreddit,
        title: post.title,
        excerpt: (post.selftext || '').slice(0, 220),
        url: post.permalink?.startsWith('http') ? post.permalink : `https://www.reddit.com${post.permalink || ''}`,
        comments: post.num_comments || 0,
        upvotes: post.score || 0,
        createdUtc: post.created_utc,
        intentScore: s.intentScore,
        signals: s.signals,
        keywordHits: s.keywordHits,
        suggestedOpener: opener(post)
      };
    }).sort((a, b) => b.intentScore - a.intentScore).slice(0, Math.min(50, Math.max(5, limit)));

    const response = {
      query,
      totalFetched: posts.length,
      uniquePosts: dedup.size,
      returned: ranked.length,
      highIntentCount: ranked.filter((r) => r.intentScore >= 55).length,
      errors,
      results: ranked
    };

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(response));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err.message }));
  }
}

function serveFile(filePath, res) {
  const ext = path.extname(filePath);
  const contentTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8'
  };

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'POST' && urlObj.pathname === '/api/search') {
    handleSearch(req, res);
    return;
  }

  const requested = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  serveFile(fullPath, res);
});

server.listen(PORT, () => {
  console.log(`Reddit Intent Radar running on http://localhost:${PORT}`);
});
