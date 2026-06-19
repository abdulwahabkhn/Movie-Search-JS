'use strict';
class LRUCache {
    constructor(limit = 80) {
        this._store = new Map();
        this._limit = limit;
    }

    has(key) {
        return this._store.has(key);
    }

    get(key) {
        if (!this._store.has(key)) return null;
        // Re-insert to mark as recently used
        const value = this._store.get(key);
        this._store.delete(key);
        this._store.set(key, value);
        return value;
    }

    set(key, value) {
        if (this._store.has(key)) this._store.delete(key);
        else if (this._store.size >= this._limit) {
            // Evict oldest entry
            this._store.delete(this._store.keys().next().value);
        }
        this._store.set(key, value);
    }

    clear() { this._store.clear(); }

    get size() { return this._store.size; }
}

// ─────────────────────────────────────────────────────────────
// MOVIE MODEL
// ─────────────────────────────────────────────────────────────
class Movie {
    constructor(raw = {}) {
        this.id        = raw.imdbID  || '';
        this.title     = raw.Title   || 'Unknown Title';
        this.year      = raw.Year    || 'N/A';
        this.type      = raw.Type    || 'movie';
        this.poster    = raw.Poster !== 'N/A' && raw.Poster ? raw.Poster : null;

        // Detail-level fields (only present when fetched by ID)
        this.plot      = raw.Plot    || '';
        this.genre     = raw.Genre   || '';
        this.director  = raw.Director || 'N/A';
        this.writer    = raw.Writer  || 'N/A';
        this.actors    = raw.Actors  || '';
        this.rated     = raw.Rated   || 'N/A';
        this.runtime   = raw.Runtime || 'N/A';
        this.released  = raw.Released|| 'N/A';
        this.language  = raw.Language|| 'N/A';
        this.country   = raw.Country || 'N/A';
        this.awards    = raw.Awards  || 'N/A';
        this.boxOffice = raw.BoxOffice || 'N/A';
        this.seasons   = raw.totalSeasons || null;
        this.ratings   = Array.isArray(raw.Ratings) ? raw.Ratings : [];

        // Raw imdbRating / Metascore from list results
        this._imdbRating = raw.imdbRating || null;
    }

    // ── Computed getters ──────────────────────────────────────
    get imdbScore() {
        const src = this.ratings.find(r => r.Source === 'Internet Movie Database');
        return src ? src.Value : (this._imdbRating || null);
    }

    get rtScore() {
        const src = this.ratings.find(r => r.Source === 'Rotten Tomatoes');
        return src ? src.Value : null;
    }

    get genreList() {
        if (!this.genre || this.genre === 'N/A') return [];
        return this.genre.split(',').map(g => g.trim()).filter(Boolean);
    }

    get castList() {
        if (!this.actors || this.actors === 'N/A') return [];
        return this.actors.split(',').map(a => a.trim()).filter(Boolean);
    }

    get hasPoster() { return Boolean(this.poster); }

    get imdbUrl() {
        return `https://www.imdb.com/title/${this.id}/`;
    }
}

// ─────────────────────────────────────────────────────────────
// MOVIE APP
// ─────────────────────────────────────────────────────────────
class MovieApp {

    // ── Constants ─────────────────────────────────────────────
    static API_KEY  = '3e5d88c5';
    static BASE_URL = 'https://www.omdbapi.com/';
    static STORAGE_KEY = 'cinesearch_recent';
    static MAX_RECENT  = 20;

    // ── Homepage categories (query + type) ───────────────────
    static CATEGORIES = [
        { label: '🔥 Trending Now',        query: 'marvel',          type: 'movie' },
        { label: '🎬 Action & Adventure',   query: 'action hero',     type: 'movie' },
        { label: '😂 Comedy',              query: 'comedy',          type: 'movie' },
        { label: '🚀 Sci-Fi & Fantasy',    query: 'space science',   type: 'movie' },
        { label: '😱 Horror & Thriller',   query: 'horror',          type: 'movie' },
        { label: '📺 Popular Series',      query: 'drama series',    type: 'series' },
        { label: '🏆 Award Winners',       query: 'oscar best',      type: 'movie' },
        { label: '❤️ Romance',             query: 'love romance',    type: 'movie' },
        { label: '🎞️ Classic Cinema',      query: 'classic 1990',    type: 'movie' },
    ];

    // ── Cast emojis for detail view ───────────────────────────
    static CAST_EMOJIS = ['🧑', '👩', '👨', '🧔', '👵', '👴', '👦', '👧'];

    constructor() {
        // App state
        this.query        = '';
        this.page         = 1;
        this.totalResults = 0;
        this.heroMovie    = null;
        this.loading      = false;
        this.toastTimer   = null;

        // LRU cache (memoization)
        this.cache = new LRUCache(80);

        // DOM element refs (populated in cacheElements)
        this.el = {};

        // Boot
        this._init();
    }

    // ── Init ──────────────────────────────────────────────────
    _init() {
        this._cacheElements();
        this._bindEvents();
        this._loadHomepage();
    }

    _cacheElements() {
        const $ = id => document.getElementById(id);
        this.el = {
            header:        $('header'),
            searchInput:   $('searchInput'),
            clearBtn:      $('clearBtn'),
            navHome:       $('navHome'),

            homeView:      $('homeView'),
            resultsView:   $('resultsView'),

            hero:          $('hero'),
            heroBg:        $('heroBg'),
            heroEyebrow:   $('heroEyebrow'),
            heroTitle:     $('heroTitle'),
            heroPlot:      $('heroPlot'),
            heroMeta:      $('heroMeta'),
            heroInfoBtn:   $('heroInfoBtn'),

            categories:    $('categories'),

            resultsGrid:   $('resultsGrid'),
            resultsTitle:  $('resultsTitle'),
            loadMoreSection: $('loadMoreSection'),
            loadMoreBtn:   $('loadMoreBtn'),

            modal:         $('detailModal'),
            modalBackdrop: $('modalBackdrop'),
            modalClose:    $('modalClose'),
            modalBody:     $('modalBody'),

            toast:         $('toast'),
        };
    }

    _bindEvents() {
        const { el } = this;

        // ── Search input (debounced) ───────────────────────────
        const debouncedSearch = this._debounce((q) => this._performSearch(q), 420);

        el.searchInput.addEventListener('input', (e) => {
            const q = e.target.value.trim();
            this.query = q;
            el.clearBtn.classList.toggle('show', q.length > 0);

            if (q.length === 0) {
                this._showView('home');
                return;
            }
            if (q.length >= 2) debouncedSearch(q);
        });

        // Clear search
        el.clearBtn.addEventListener('click', () => {
            el.searchInput.value = '';
            el.searchInput.focus();
            this.query = '';
            el.clearBtn.classList.remove('show');
            this._showView('home');
        });

        // Home nav button
        el.navHome.addEventListener('click', () => {
            el.searchInput.value = '';
            this.query = '';
            el.clearBtn.classList.remove('show');
            this._showView('home');
        });

        // Load more
        el.loadMoreBtn.addEventListener('click', () => this._loadMore());

        // Hero "More Info" button
        el.heroInfoBtn.addEventListener('click', () => {
            if (this.heroMovie) this._openDetail(this.heroMovie.id);
        });

        // Modal close — button & backdrop
        el.modalClose.addEventListener('click',    () => this._closeModal());
        el.modalBackdrop.addEventListener('click', () => this._closeModal());

        // Keyboard: Escape closes modal
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this._closeModal();
        });

        // ── Event delegation — movie card clicks ──────────────
        document.addEventListener('click', (e) => {
            const card = e.target.closest('.movie-card[data-id]');
            if (card) this._openDetail(card.dataset.id);
        });

        // ── Scroll → header style (throttled) ─────────────────
        const throttledScroll = this._throttle(() => {
            el.header.classList.toggle('solid', window.scrollY > 60);
        }, 120);
        window.addEventListener('scroll', throttledScroll, { passive: true });
    }

    // ── Utility: debounce ─────────────────────────────────────
    _debounce(fn, delay) {
        let timer;
        return (...args) => {
            clearTimeout(timer);
            timer = setTimeout(() => fn(...args), delay);
        };
    }

    // ── Utility: throttle ─────────────────────────────────────
    _throttle(fn, limit) {
        let last = 0;
        return (...args) => {
            const now = Date.now();
            if (now - last >= limit) {
                last = now;
                fn(...args);
            }
        };
    }

    // ── View management ───────────────────────────────────────
    _showView(name) {
        if (name === 'home') {
            this.el.homeView.classList.remove('hidden');
            this.el.resultsView.classList.add('hidden');
        } else {
            this.el.homeView.classList.add('hidden');
            this.el.resultsView.classList.remove('hidden');
        }
    }

    // ─────────────────────────────────────────────────────────
    // API LAYER
    // ─────────────────────────────────────────────────────────
    async _apiSearch(query, page = 1, type = '') {
        const key = `s:${query}:${page}:${type}`;
        if (this.cache.has(key)) return this.cache.get(key);

        const url = new URL(MovieApp.BASE_URL);
        url.searchParams.set('apikey', MovieApp.API_KEY);
        url.searchParams.set('s', query);
        url.searchParams.set('page', page);
        if (type) url.searchParams.set('type', type);

        try {
            const res  = await fetch(url.toString());
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            this.cache.set(key, data);
            return data;
        } catch (err) {
            console.error('[apiSearch]', err);
            return null;
        }
    }

    async _apiDetail(imdbID) {
        const key = `d:${imdbID}`;
        if (this.cache.has(key)) return this.cache.get(key);

        const url = new URL(MovieApp.BASE_URL);
        url.searchParams.set('apikey', MovieApp.API_KEY);
        url.searchParams.set('i', imdbID);
        url.searchParams.set('plot', 'full');

        try {
            const res  = await fetch(url.toString());
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();

            if (data.Response === 'True') {
                const movie = new Movie(data);
                this.cache.set(key, movie);
                return movie;
            }
            return null;
        } catch (err) {
            console.error('[apiDetail]', err);
            return null;
        }
    }

    async _fetchCategory(query, type = '') {
        const data = await this._apiSearch(query, 1, type);
        if (!data || data.Response === 'False') return [];
        return (data.Search || []).map(raw => new Movie(raw));
    }

    // ─────────────────────────────────────────────────────────
    // HOMEPAGE
    // ─────────────────────────────────────────────────────────
    async _loadHomepage() {
        this._renderHeroSkeleton();
        this._renderCategorySkeleton();

        // Fetch all categories in parallel (Promise.all)
        const categoryPromises = MovieApp.CATEGORIES.map(cat =>
            this._fetchCategory(cat.query, cat.type)
        );
        const allMovies = await Promise.all(categoryPromises);

        // Pick hero from first category
        const firstBatch = allMovies[0];
        if (firstBatch.length) {
            const pick = firstBatch[Math.floor(Math.random() * Math.min(4, firstBatch.length))];
            const detail = await this._apiDetail(pick.id);
            if (detail) {
                this.heroMovie = detail;
                this._renderHero(detail);
            }
        }

        // Render categories
        this.el.categories.innerHTML = '';
        MovieApp.CATEGORIES.forEach((cat, i) => {
            if (allMovies[i].length) {
                this._renderCategoryRow(cat.label, allMovies[i]);
            }
        });

        // Inject "Recently Viewed" if available
        const recent = this._getRecentlyViewed();
        if (recent.length >= 3) {
            const recentMovies = recent.map(r => new Movie(r));
            this._renderCategoryRow('🕐 Recently Viewed', recentMovies, true);
        }
    }

    _renderHeroSkeleton() {
        const { el } = this;
        el.heroBg.style.backgroundImage = '';
        el.heroTitle.textContent = '…';
        el.heroPlot.textContent  = '';
        el.heroMeta.innerHTML    = '';
    }

    _renderCategorySkeleton() {
        let html = '';
        for (let i = 0; i < 3; i++) {
            html += `
            <div class="category">
                <div class="category__header">
                    <div class="shimmer" style="width:160px;height:13px;border-radius:4px;"></div>
                </div>
                <div class="category__row">${this._skeletonCards(8)}</div>
            </div>`;
        }
        this.el.categories.innerHTML = html;
    }

    _skeletonCards(count) {
        return Array.from({ length: count }, () => `
            <div class="skeleton-card">
                <div class="skeleton-card__img shimmer"></div>
                <div class="skeleton-card__line shimmer"></div>
                <div class="skeleton-card__line skeleton-card__line--short shimmer"></div>
            </div>`
        ).join('');
    }

    _renderHero(movie) {
        const { el } = this;
        if (movie.hasPoster) {
            el.heroBg.style.backgroundImage = `url('${movie.poster}')`;
        }

        el.heroEyebrow.textContent = movie.type === 'series' ? 'FEATURED SERIES' : 'FEATURED FILM';
        el.heroTitle.textContent   = movie.title;
        el.heroPlot.textContent    = movie.plot || 'No description available.';

        const score = movie.imdbScore;
        el.heroMeta.innerHTML = [
            score ? `<span class="badge badge--gold">⭐ ${score}</span>` : '',
            movie.year !== 'N/A' ? `<span class="badge badge--glass">${movie.year}</span>` : '',
            ...movie.genreList.slice(0, 2).map(g => `<span class="badge badge--outline">${g}</span>`),
        ].filter(Boolean).join('');
    }

    _renderCategoryRow(label, movies, prepend = false) {
        const div = document.createElement('div');
        div.className = 'category';
        div.innerHTML = `
            <div class="category__header">
                <h2 class="category__title">${label}</h2>
                <span class="category__count">${movies.length} titles</span>
            </div>
            <div class="category__row">
                ${movies.map(m => this._cardHTML(m)).join('')}
            </div>
        `;

        if (prepend) {
            this.el.categories.prepend(div);
        } else {
            this.el.categories.appendChild(div);
        }
    }

    // ─────────────────────────────────────────────────────────
    // SEARCH
    // ─────────────────────────────────────────────────────────
    async _performSearch(query) {
        if (!query || this.loading) return;

        this.loading      = true;
        this.page         = 1;
        this.totalResults = 0;

        this._showView('results');
        this.el.resultsTitle.innerHTML = `Searching <strong>"${query}"</strong>…`;
        this.el.loadMoreSection.classList.remove('show');
        this.el.resultsGrid.innerHTML  = this._skeletonCards(12)
            .replace(/class="skeleton-card"/g, 'class="skeleton-card" style="width:100%"');

        const data = await this._apiSearch(query, 1);
        this.loading = false;

        if (!data || data.Response === 'False') {
            this.el.resultsGrid.innerHTML = `
                <div class="empty">
                    <div class="empty__icon">🎬</div>
                    <p class="empty__msg">No results for <strong>"${query}"</strong></p>
                </div>`;
            this.el.resultsTitle.innerHTML = `Results for <strong>"${query}"</strong>`;
            return;
        }

        this.totalResults = parseInt(data.totalResults) || 0;
        const movies = (data.Search || []).map(r => new Movie(r));

        this.el.resultsGrid.innerHTML = movies.map(m => this._cardHTML(m)).join('');
        this.el.resultsTitle.innerHTML =
            `<strong>${this.totalResults.toLocaleString()}</strong> results for <strong>"${query}"</strong>`;

        const loaded = movies.length;
        if (this.totalResults > loaded) {
            this.el.loadMoreSection.classList.add('show');
        }
    }

    async _loadMore() {
        if (this.loading || !this.query) return;

        this.page++;
        this.loading = true;
        this.el.loadMoreBtn.textContent = 'Loading…';
        this.el.loadMoreBtn.disabled    = true;

        const data = await this._apiSearch(this.query, this.page);
        this.loading = false;
        this.el.loadMoreBtn.textContent = 'Load More';
        this.el.loadMoreBtn.disabled    = false;

        if (!data || data.Response === 'False') {
            this.el.loadMoreSection.classList.remove('show');
            this._showToast('No more results');
            return;
        }

        const movies   = (data.Search || []).map(r => new Movie(r));
        const newCards = movies.map(m => this._cardHTML(m)).join('');
        this.el.resultsGrid.insertAdjacentHTML('beforeend', newCards);

        const totalLoaded = this.page * 10;
        if (totalLoaded >= this.totalResults) {
            this.el.loadMoreSection.classList.remove('show');
        }
    }

    // ─────────────────────────────────────────────────────────
    // CARD HTML
    // ─────────────────────────────────────────────────────────
    _cardHTML(movie) {
        const imgTag = movie.hasPoster
            ? `<img
                    class="movie-card__img"
                    src="${movie.poster}"
                    alt="${movie.title}"
                    loading="lazy"
                    onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"
               >`
            : '';
        const fallbackStyle = movie.hasPoster ? 'style="display:none"' : '';
        const fallback      = `<div class="movie-card__fallback" ${fallbackStyle}>🎬</div>`;

        const scoreText = movie._imdbRating && movie._imdbRating !== 'N/A'
            ? `⭐ ${parseFloat(movie._imdbRating).toFixed(1)}`
            : '';

        return `
        <div class="movie-card" data-id="${movie.id}" title="${movie.title}">
            <span class="movie-card__type-tag">${movie.type}</span>
            ${imgTag}
            ${fallback}
            <div class="movie-card__body">
                <div class="movie-card__title">${movie.title}</div>
                <div class="movie-card__foot">
                    <span class="movie-card__year">${movie.year}</span>
                    ${scoreText ? `<span class="movie-card__score">${scoreText}</span>` : ''}
                </div>
            </div>
        </div>`;
    }

    // ─────────────────────────────────────────────────────────
    // DETAIL MODAL
    // ─────────────────────────────────────────────────────────
    async _openDetail(imdbID) {
        const { el } = this;

        el.modal.classList.add('open');
        document.body.style.overflow = 'hidden';

        // Spinner while fetching
        el.modalBody.innerHTML = `<div class="spinner-wrap"><div class="spinner"></div></div>`;

        const movie = await this._apiDetail(imdbID);

        if (!movie) {
            el.modalBody.innerHTML = `
                <div class="spinner-wrap" style="flex-direction:column;gap:12px">
                    <span style="font-size:2rem">⚠️</span>
                    <p style="color:var(--text-1);font-size:0.9rem">Failed to load details.</p>
                </div>`;
            this._showToast('Could not load movie details');
            return;
        }

        // Save to recently viewed
        this._saveRecentlyViewed(movie);

        this._renderDetail(movie);
    }

    _renderDetail(movie) {
        const imdb  = movie.imdbScore;
        const rt    = movie.rtScore;

        // ── Badges ────────────────────────────────────────────
        const badges = [
            imdb ? `<span class="badge badge--gold">⭐ ${imdb} IMDb</span>` : '',
            rt   ? `<span class="badge badge--glass">🍅 ${rt}</span>` : '',
            movie.rated !== 'N/A'   ? `<span class="badge badge--outline">${movie.rated}</span>` : '',
            movie.year  !== 'N/A'   ? `<span class="badge badge--outline">${movie.year}</span>` : '',
            movie.runtime !== 'N/A' ? `<span class="badge badge--outline">⏱ ${movie.runtime}</span>` : '',
        ].filter(Boolean).join('');

        // ── Genre tags ────────────────────────────────────────
        const genres = movie.genreList
            .map(g => `<span class="genre-tag">${g}</span>`).join('');

        // ── Cast cards ────────────────────────────────────────
        const cast = movie.castList.map((name, i) => {
            const emoji = MovieApp.CAST_EMOJIS[i % MovieApp.CAST_EMOJIS.length];
            return `
            <div class="cast-card">
                <div class="cast-card__emoji">${emoji}</div>
                <div class="cast-card__name">${name}</div>
            </div>`;
        }).join('');

        // ── Info grid ─────────────────────────────────────────
        const infoPairs = [
            { key: 'Director',  val: movie.director },
            { key: 'Writer',    val: movie.writer.split(',')[0]?.trim() || 'N/A' },
            { key: 'Language',  val: movie.language },
            { key: 'Country',   val: movie.country  },
            { key: 'Released',  val: movie.released },
            { key: 'Box Office',val: movie.boxOffice },
            movie.seasons
                ? { key: 'Seasons', val: movie.seasons }
                : { key: 'Awards',  val: movie.awards !== 'N/A' ? movie.awards.split('.')[0] : 'N/A' },
            { key: 'Type',      val: movie.type.charAt(0).toUpperCase() + movie.type.slice(1) },
        ];
        const infoGrid = infoPairs.map(p => `
            <div class="info-pair">
                <div class="info-pair__key">${p.key}</div>
                <div class="info-pair__val">${p.val}</div>
            </div>`).join('');

        // ── Hero background ───────────────────────────────────
        const heroBg = movie.hasPoster
            ? `<img class="detail__hero-img" src="${movie.poster}" alt="${movie.title}">`
            : `<div class="detail__hero-img" style="background:linear-gradient(135deg,#0d0f1a,#1a1d2e);"></div>`;

        const subtitle = movie.type === 'series' && movie.seasons
            ? `📺 TV Series · ${movie.seasons} Seasons`
            : movie.type === 'series' ? '📺 TV Series' : '';

        // ── Assemble ──────────────────────────────────────────
        this.el.modalBody.innerHTML = `
        <div class="detail__hero">
            ${heroBg}
            <div class="detail__hero-overlay"></div>
            <div class="detail__hero-foot">
                ${movie.hasPoster
                    ? `<img class="detail__thumb" src="${movie.poster}" alt="${movie.title}">`
                    : ''}
                <div class="detail__title-block">
                    <h2 class="detail__title">${movie.title}</h2>
                    ${subtitle ? `<p class="detail__subtitle">${subtitle}</p>` : ''}
                </div>
            </div>
        </div>

        <div class="detail__content">
            <div class="detail__badges">${badges}</div>

            ${movie.plot ? `
            <div class="detail__section">
                <div class="detail__label">Overview</div>
                <p class="detail__plot">${movie.plot}</p>
            </div>` : ''}

            ${genres ? `
            <div class="detail__section">
                <div class="detail__label">Genres</div>
                <div class="detail__genres">${genres}</div>
            </div>` : ''}

            ${cast ? `
            <div class="detail__section">
                <div class="detail__label">Cast</div>
                <div class="detail__cast">${cast}</div>
            </div>` : ''}

            <div class="detail__section">
                <div class="detail__label">Details</div>
                <div class="detail__info-grid">${infoGrid}</div>
            </div>

            <a class="detail__imdb-link" href="${movie.imdbUrl}" target="_blank" rel="noopener noreferrer">
                View on IMDb ↗
            </a>
        </div>`;
    }

    _closeModal() {
        this.el.modal.classList.remove('open');
        document.body.style.overflow = '';
    }

    // ─────────────────────────────────────────────────────────
    // LOCALSTORAGE — Recently Viewed
    // ─────────────────────────────────────────────────────────
    _saveRecentlyViewed(movie) {
        try {
            let history = this._getRecentlyViewed();
            // Remove duplicate
            history = history.filter(item => item.imdbID !== movie.id);
            // Prepend
            history.unshift({
                imdbID: movie.id,
                Title:  movie.title,
                Year:   movie.year,
                Type:   movie.type,
                Poster: movie.poster || 'N/A',
                imdbRating: movie._imdbRating,
            });
            // Cap at MAX_RECENT
            if (history.length > MovieApp.MAX_RECENT) {
                history = history.slice(0, MovieApp.MAX_RECENT);
            }
            localStorage.setItem(MovieApp.STORAGE_KEY, JSON.stringify(history));
        } catch (_) {
            // localStorage not available — silently ignore
        }
    }

    _getRecentlyViewed() {
        try {
            const raw = localStorage.getItem(MovieApp.STORAGE_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch (_) {
            return [];
        }
    }

    // ─────────────────────────────────────────────────────────
    // TOAST
    // ─────────────────────────────────────────────────────────
    _showToast(message, duration = 3000) {
        const { toast } = this.el;
        clearTimeout(this.toastTimer);
        toast.textContent = message;
        toast.classList.add('show');
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
    }
}

// ─────────────────────────────────────────────────────────────
// BOOTSTRAP
// ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    window.app = new MovieApp();
});
