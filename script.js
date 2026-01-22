const API_KEY = 'bc3041af-c567-48cc-ba9a-bd61243ea0d2';

document.getElementById('searchBtn').addEventListener('click', async () => {
    const cityInput = document.getElementById('cityInput').value.trim();
    const from = document.getElementById('startDate').value;
    const to = document.getElementById('endDate').value;
    const grid = document.getElementById('newsGrid');
    const loading = document.getElementById('loading');

    if (!cityInput) return alert("Please enter a city");

    loading.classList.remove('hidden');
    grid.innerHTML = '';

    try {
        let url =
            `https://api.goperigon.com/v1/all?apiKey=${API_KEY}` +
            `&city=${encodeURIComponent(cityInput)}` +
            `&sortBy=date&size=60&showReprints=false` +
            `&excludeLabel=Opinion&excludeLabel=Roundup&excludeLabel=Non-news`;

        if (from) url += `&from=${from}`;
        if (to) url += `&to=${to}`;

        const res = await fetch(url);
        const data = await res.json();

        if (!data.articles?.length) {
            grid.innerHTML = `<p class="no-results">No news found for "${cityInput}".</p>`;
            return;
        }

        /* ---------------- SEMANTIC PREP ---------------- */

        data.articles.forEach(a => {
            a.semanticText = buildSemanticText(a, cityInput);
            a.tokens = tokenize(a.semanticText);
            a.entityTokens = (a.entities || [])
    .map(e => e.data.toLowerCase())
    .filter(e => e.length > 3);

            a.storyId = `story-${a.articleId}`;
            a.isTrending = false;
            a.debugLogs = [];

            let label = 'LATEST';
            if (a.categories?.length) label = a.categories[0].name || a.categories[0];
            else if (a.topics?.length) label = a.topics[0].name;

            a.hashtag = `#${label.toUpperCase().replace(/\s+/g, '')}`;
        });

        /* ---------------- SEMANTIC CLUSTERING ---------------- */

    const SIMILARITY_THRESHOLD = 0.18;

// helper: find root story id
function findRoot(id, parent) {
    while (parent[id] !== id) {
        parent[id] = parent[parent[id]];
        id = parent[id];
    }
    return id;
}

// 1️⃣ init parent map
const parent = {};
data.articles.forEach(a => {
    parent[a.storyId] = a.storyId;
});

// 2️⃣ union similar articles
for (let i = 0; i < data.articles.length; i++) {
    for (let j = i + 1; j < data.articles.length; j++) {
        const a = data.articles[i];
        const b = data.articles[j];

        if (!a.tokens.length || !b.tokens.length) continue;

     const wordSim = jaccardSimilarity(a.tokens, b.tokens);
const entitySim = jaccardSimilarity(a.entityTokens, b.entityTokens);

// entities are stronger signals
const sim = (wordSim * 0.7) + (entitySim * 0.3);


        if (sim >= SIMILARITY_THRESHOLD) {
            const rootA = findRoot(a.storyId, parent);
            const rootB = findRoot(b.storyId, parent);

            if (rootA !== rootB) {
                parent[rootB] = rootA; // merge
                b.debugLogs.push(`SEMANTIC_SIM=${sim.toFixed(2)}`);
            }
        }
    }
}

// 3️⃣ compress story ids
data.articles.forEach(a => {
    a.storyId = findRoot(a.storyId, parent);
});
const storyTag = {};
data.articles.forEach(a => {
    if (!storyTag[a.storyId]) {
        storyTag[a.storyId] = a.hashtag;
    }
    a.hashtag = storyTag[a.storyId];
});


        /* ---------------- TREND DETECTION ---------------- */

        const counts = {};
        data.articles.forEach(a => {
            counts[a.storyId] = (counts[a.storyId] || 0) + 1;
        });

        data.articles.forEach(a => {
            if (counts[a.storyId] > 1) {
                a.isTrending = true;
                a.groupSize = counts[a.storyId];
            } else {
                a.storyId = `normal-${a.articleId}`;
                a.hashtag = '#LATEST';
            }
        });

        /* ---------------- SORT & RENDER ---------------- */

        const sorted = [...data.articles].sort((a, b) => {
            if (b.isTrending !== a.isTrending) return b.isTrending - a.isTrending;
            if (a.storyId !== b.storyId) return a.storyId.localeCompare(b.storyId);
            return new Date(b.pubDate) - new Date(a.pubDate);
        });

        sorted.forEach(a => {
            grid.innerHTML += createCard(a);
        });

    } catch (err) {
        console.error(err);
        alert('Failed to load news');
    } finally {
        loading.classList.add('hidden');
    }
});

/* ===================== HELPERS ===================== */

// Build semantic meaning text (NO hard coding)
function buildSemanticText(a, cityInput) {
    const cityWords = cityInput
        .split(',')
        .join(' ')
        .split(/\s+/)
        .map(w => w.toLowerCase());

    const entities = (a.entities || []).map(e => e.data).join(' ');

    let text = `${a.title || ''} ${a.description || ''} ${entities}`
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, ' ');

    cityWords.forEach(word => {
        if (word.length > 2) {
            const regex = new RegExp(`\\b${word}\\b`, 'g');
            text = text.replace(regex, '');
        }
    });

    return text;
}


// Tokenize text
function tokenize(text) {
    return text
        .split(/\s+/)
        .filter(w => w.length > 3);
}

// Jaccard similarity (meaning overlap)
function jaccardSimilarity(tokensA, tokensB) {
    const A = new Set(tokensA);
    const B = new Set(tokensB);
    let intersection = 0;

    for (const x of A) if (B.has(x)) intersection++;

    const union = A.size + B.size - intersection;
    return union === 0 ? 0 : intersection / union;
}

/* ===================== UI ===================== */

function createCard(a) {
    const date = new Date(a.pubDate);
    return `
        <article class="card" data-story-id="${a.storyId}"
            title="Debug: ${[...new Set(a.debugLogs)].join(' | ')}">
            <div style="position: relative;">
                ${a.isTrending ? `<div class="trending-badge">🔥 Trending (${a.groupSize} sources)</div>` : ''}
                <img src="${a.imageUrl || 'https://via.placeholder.com/400x200'}"
                     class="card-img"
                     onerror="this.src='https://via.placeholder.com/400x200'">
            </div>
            <div class="card-content">
                <div style="display:flex;justify-content:space-between;">
                    <span class="card-date">${date.toLocaleDateString()}</span>
                    <span style="font-size:11px;color:#3b82f6;font-weight:bold;">
                        ${a.hashtag}
                    </span>
                </div>
                <p style="font-size:10px;color:#999;">Source: ${a.source.domain}</p>
                <h3 class="card-title">${a.title}</h3>
                <a href="${a.url}" target="_blank" class="read-more">Read More</a>
            </div>
        </article>
    `;
}
