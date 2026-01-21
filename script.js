const API_KEY = 'bc3041af-c567-48cc-ba9a-bd61243ea0d2';

document.getElementById('searchBtn').addEventListener('click', async () => {
    const cityInput = document.getElementById('cityInput').value;
    const from = document.getElementById('startDate').value;
    const to = document.getElementById('endDate').value;
    const grid = document.getElementById('newsGrid');
    const loading = document.getElementById('loading');

    if (!cityInput) return alert("Please enter a city");

    loading.classList.remove('hidden');
    grid.innerHTML = '';

    try {
        let perigonUrl = `https://api.goperigon.com/v1/all?apiKey=${API_KEY}` +
            `&city=${encodeURIComponent(cityInput)}` +
            `&sortBy=date&size=50&showReprints=false` +
            `&excludeLabel=Opinion&excludeLabel=Roundup&excludeLabel=Non-news`;

        if (from) perigonUrl += `&from=${from}`;
        if (to) perigonUrl += `&to=${to}`;

        const newsRes = await fetch(perigonUrl);
        const newsData = await newsRes.json();

        if (!newsData.articles || newsData.articles.length === 0) {
            grid.innerHTML = `<p class="no-results">No news found for "${cityInput}".</p>`;
            return;
        }

        // --- STEP 1: STRICT DATA CLEANING ---
        const cityWords = cityInput.toLowerCase().split(' ');
        const noiseWords = new Set([
            'a', 'an', 'the', 'is', 'are', 'was', 'were', 'will', 'be', 'been', 'being',
            'have', 'has', 'had', 'do', 'does', 'did', 'but', 'and', 'or', 'nor', 'as',
            'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'to', 'with', 'about',
            'says', 'said', 'reported', 'update', 'breaking', 'monday', 'tuesday', 'wednesday',
            'thursday', 'friday', 'saturday', 'sunday', 'official', 'latest', ...cityWords
        ]);

        newsData.articles.forEach(art => {
            const titleWords = art.title.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/);
            // Strict match: words must be > 3 chars and not in the noise list
            art.matchWords = titleWords.filter(w => w.length > 3 && !noiseWords.has(w));
            art.matchEntities = art.entities ? art.entities.map(e => e.data.toLowerCase()) : [];

            // Priority Hashtag Logic
            let label = "NEWS";
            if (art.categories && art.categories.length > 0) label = art.categories[0].name || art.categories[0];
            else if (art.topics && art.topics.length > 0) label = art.topics[0].name;
            else if (art.keywords && art.keywords.length > 0) {
                const topKey = art.keywords.sort((a, b) => b.weight - a.weight)[0];
                label = topKey.name;
            }

            art.matchCat = label.toLowerCase();
            art.hashtag = `#${label.toUpperCase().replace(/\s+/g, '')}`;
            art.storyId = art.clusterId || `item-${art.articleId}`;
            art.isTrending = false;
        });

        // --- STEP 2: STICKY TRANSITIVE GROUPING ---
        // This loop ensures that if A matches B, and B matches C, all three stay together
        for (let i = 0; i < newsData.articles.length; i++) {
            for (let j = i + 1; j < newsData.articles.length; j++) {
                const a = newsData.articles[i];
                const b = newsData.articles[j];
                let score = 0;

                // LAYER 1: Cluster Match (Instant link)
                if (a.clusterId && a.clusterId === b.clusterId) score += 15;

                // LAYER 2: Keyword Overlap (Score 1 per word)
                const sharedWords = a.matchWords.filter(w => b.matchWords.includes(w));
                score += sharedWords.length;

                // LAYER 3: Entity Match (Score 3 per entity)
                const sharedEnt = a.matchEntities.filter(e => b.matchEntities.includes(e));
                score += (sharedEnt.length * 3);

                // ULTRA-STRICT THRESHOLD
                const isSameCat = a.matchCat === b.matchCat;
                // Match if Score >= 8 (Same Category) OR Score >= 12 (Different Categories)
                if (score >= 15 || (isSameCat && score >= 8) || score >= 12) {
                    const oldId = b.storyId;
                    const newId = a.storyId;
                    const syncHashtag = a.hashtag;

                    // Sync every article in the "Family"
                    newsData.articles.forEach(art => {
                        if (art.storyId === oldId) {
                            art.storyId = newId;
                            art.hashtag = syncHashtag;
                        }
                    });
                }
            }
        }

        // --- STEP 3: FINAL VALIDATION ---
        const storyCounts = {};
        newsData.articles.forEach(art => {
            storyCounts[art.storyId] = (storyCounts[art.storyId] || 0) + 1;
        });

        newsData.articles.forEach(art => {
            if (storyCounts[art.storyId] > 1) {
                art.isTrending = true;
            } else {
                art.isTrending = false;
                // Move single news to the bottom feed
                art.storyId = `normal-${art.articleId}`;
                art.hashtag = '#LATEST';
            }
        });

        // --- STEP 4: SEQUENTIAL RENDERING ---
        const sorted = [...newsData.articles].sort((a, b) => {
            if (b.isTrending !== a.isTrending) return b.isTrending - a.isTrending;
            // First by hashtag category
            if (a.hashtag !== b.hashtag) return a.hashtag.localeCompare(b.hashtag);
            // Then by story group (keeps them next to each other)
            if (a.storyId !== b.storyId) return a.storyId.localeCompare(b.storyId);
            return new Date(b.pubDate) - new Date(a.pubDate);
        });

        sorted.forEach(article => {
            grid.innerHTML += createCard(article, article.isTrending);
        });

    } catch (e) {
        console.error("Error Processing News:", e);
    } finally {
        loading.classList.add('hidden');
    }
});

function getRelativeTime(date) {
    const now = new Date();
    const diff = Math.floor((now - date) / 1000);
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return date.toLocaleDateString();
}

function createCard(a, isTrending) {
    const pubDate = new Date(a.pubDate);
    const dateStr = pubDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const img = a.imageUrl || 'https://via.placeholder.com/400x200?text=News+Update';

    return `
        <article class="card">
            <div style="position: relative;">
                ${isTrending ? `<div class="trending-badge">🔥 Trending Story</div>` : ''}
                <img src="${img}" class="card-img" onerror="this.src='https://via.placeholder.com/400x200?text=News+Image'">
            </div>
            <div class="card-content">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                    <span class="card-date">${dateStr}</span>
                    <span style="font-size: 11px; color: #3b82f6; font-weight: bold;">${a.hashtag}</span>
                </div>
                <p style="font-size: 11px; color: #64748b; font-weight: bold; margin-bottom: 5px;">${a.source.domain.toUpperCase()}</p>
                <h3 class="card-title">${a.title}</h3>
                <p class="card-desc">${a.description ? a.description.substring(0, 100) + '...' : 'Full coverage available via link.'}</p>
                <div style="margin-top: 15px;">
                    <a href="${a.url}" target="_blank" class="read-more">View Full Story →</a>
                </div>
            </div>
        </article>
    `;
}