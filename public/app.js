const form = document.getElementById('scanForm');
const resultsEl = document.getElementById('results');
const summaryEl = document.getElementById('summary');

function fmtAge(createdUtc) {
  if (!createdUtc) return 'unknown';
  const ms = Date.now() - createdUtc * 1000;
  const hours = Math.floor(ms / (1000 * 60 * 60));
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function badge(signal) {
  const map = { buying: '💸 buying', pain: '🔥 pain', urgency: '⏱ urgency', diyFail: '🧪 failed attempts' };
  return `<span class="badge">${map[signal] || signal}</span>`;
}

function renderResults(data) {
  summaryEl.hidden = false;
  summaryEl.innerHTML = `
    <h2>Scan summary</h2>
    <ul>
      <li>Query: <code>${data.query}</code></li>
      <li>Fetched: ${data.totalFetched} posts • Unique: ${data.uniquePosts}</li>
      <li>High-intent (score ≥55): <strong>${data.highIntentCount}</strong></li>
      <li>Errors: ${data.errors?.length ? data.errors.join(' | ') : 'none'}</li>
    </ul>
  `;

  if (!data.results.length) {
    resultsEl.innerHTML = '<h2>No matching posts found</h2><p>Try broader keywords or a longer time window.</p>';
    return;
  }

  const cards = data.results.map((r, idx) => `
    <article class="card">
      <div class="card-head">
        <strong>#${idx + 1} • intent ${r.intentScore}</strong>
        <span>r/${r.subreddit} • ${fmtAge(r.createdUtc)} • ${r.upvotes}↑ • ${r.comments} comments</span>
      </div>
      <h3><a href="${r.url}" target="_blank" rel="noreferrer">${r.title}</a></h3>
      <p>${r.excerpt || 'No body text'}</p>
      <div class="badges">${(r.signals || []).map(badge).join(' ') || '<span class="badge">no explicit signal</span>'}</div>
      <details>
        <summary>Suggested opener</summary>
        <pre>${r.suggestedOpener}</pre>
      </details>
    </article>
  `).join('');

  resultsEl.innerHTML = `<h2>Ranked opportunities</h2>${cards}`;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  resultsEl.innerHTML = '<p>Scanning Reddit…</p>';
  summaryEl.hidden = true;

  const payload = {
    problem: document.getElementById('problem').value,
    keywords: document.getElementById('keywords').value,
    subreddits: document.getElementById('subreddits').value,
    time: document.getElementById('time').value,
    limit: Number(document.getElementById('limit').value || 20)
  };

  const res = await fetch('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok) {
    resultsEl.innerHTML = `<p class="error">${data.error || 'Request failed'}</p>`;
    return;
  }

  renderResults(data);
});
