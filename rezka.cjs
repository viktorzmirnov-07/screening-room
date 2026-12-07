const { chromium } = require('playwright-core');

function titleUrl(url) {
    return url.origin === 'https://rezka.ag'
        && /^\/(?:series|films|animation|cartoons)\/[a-z0-9-]+\/\d+-[a-z0-9-]+\.html$/i.test(url.pathname)
        && !url.search && !url.hash;
}

async function readTitle(page) {
    return page.evaluate(() => {
        const clean = value => (value || '').replace(/\s+/g, ' ').trim();
        const text = sel => clean(document.querySelector(sel)?.textContent);
        const getLinks = selectors => Array.from(new Set(Array.from(document.querySelectorAll(selectors),
            element => clean(element.textContent)).filter(Boolean)));
        const details = document.querySelector('.b-post__info');
        const title = text('.b-post__title h1, .b-post__title');
        if (!title || !details) return null;
        const info = {};
        const credits = {};
        for (const row of details.querySelectorAll('tr')) {
            const cells = row.querySelectorAll('td, th');
            if (cells.length < 2) continue;
            const label = clean(cells[0].textContent).replace(/:$/, '').toLowerCase();
            info[label] = clean(cells[1].textContent).slice(0, 320);
            credits[label] = Array.from(cells[1].querySelectorAll('a'), a => clean(a.textContent)).filter(Boolean);
        }
        const imdb = Array.from(details.querySelectorAll('a[href*="imdb.com/title/tt"]'))
            .map(a => /\/title\/(tt\d+)/.exec(a.href)?.[1]).find(Boolean);
        const runtime = Number.parseInt(info['время'] || info['продолжительность']);
        const genres = credits['жанр'] || credits['жанры'];
        const poster = document.querySelector('.b-sidecover img');
        const abs = value => {
            try { return new URL(value, location.href).href; }
            catch { return ''; }
        };
        const posterUrl = poster && abs(poster.getAttribute('src'));
        const parts = [];
        for (const group of document.querySelectorAll('.b-post__franchise, [class*="franchise"]')) {
            for (const a of group.querySelectorAll('a[href]')) {
                const href = abs(a.getAttribute('href'));
                const match = /\/(?:series|films|animation|cartoons)\/[a-z0-9-]+\/\d+-[a-z0-9-]+\.html$/i.exec(new URL(href || location.href).pathname);
                if (!match || !href.startsWith('https://rezka.ag/') || !clean(a.textContent)) continue;
                const row = a.closest('tr') || a.closest('li') || a.parentElement;
                const year = /\b(19\d{2}|20\d{2})\b/.exec(row?.textContent || '');
                parts.push({source:href,title:clean(a.textContent),year:year ? Number(year[1]) : null,
                            kind:href.includes('/series/') ? 'tv' : 'movie'});
            }
        }
        const episodeNumbers = Array.from(document.querySelectorAll('.b-simple_episodes__list_item[data-episode_id]'),
            node => ({season:Number(node.dataset.season_id), episode:Number(node.dataset.episode_id)}))
            .filter(item => Number.isInteger(item.season) && item.season > 0 && item.season <= 99 &&
                Number.isInteger(item.episode) && item.episode > 0 && item.episode <= 999)
            .sort((left,right) => left.season - right.season || left.episode - right.episode);
        const data = {
            listed_episode:episodeNumbers.at(-1) || null,
            title, original_title:text('.b-post__origtitle'),
            status:text('.b-post__status, .b-post__status_info') || info['статус'],
            country:info['страна'], release:info['дата выхода'],
            tagline:info['слоган'], runtime:runtime || null,
            poster:posterUrl?.startsWith('https://') ? posterUrl : null,
            genres:(genres || getLinks('.b-post__info [itemprop="genre"]')).filter(Boolean),
            cast:credits['в ролях'] || credits['в ролях актеры'] || [],
            directors:credits['режиссер'] || credits['режиссёр'] || [],
            summary:text('.b-post__description_text, .b-post__description .b-post__description_text').slice(0, 420),
            imdb_id:imdb, parts:Array.from(new Map(parts.map(part=>[part.source,part])).values()).slice(0, 60)
        };
        return data;
    });
}

(async () => {
    const url = new URL(process.argv[2]);
    if (!titleUrl(url)) throw Error('Enter a public Rezka title page URL.');
    const browser = await chromium.launch({channel: 'msedge', headless: true});
    try {
        const context = await browser.newContext({serviceWorkers: 'block', acceptDownloads: false});
        await context.route('**/*', route => {
            const request = route.request();
            const target = new URL(request.url());
            const sameTitle = titleUrl(target) && target.pathname.split('/').at(-1).split('-')[0] ===
                url.pathname.split('/').at(-1).split('-')[0];
            return request.resourceType() === 'document' && sameTitle ? route.continue() : route.abort();
        });
        const page = await context.newPage();
        const response = await page.goto(url.href, {waitUntil: 'domcontentloaded', timeout: 12000});
        const title = await page.title();
        const code = response?.status();
        const intro = await page.evaluate(() => document.body?.innerText?.slice(0, 500) || '');
        const challenged = [401,403,429].includes(code) ||
            /не\s+бот|captcha|access denied|just a moment|checking your browser|verify you are human|доступ\s+запрещ[её]н|защищено\s+anubis/i.test(title + ' ' + intro);
        const data = response?.ok() && !challenged ? await readTitle(page) : null;
        const status = challenged ? 'blocked' : [404,410].includes(code) ? 'not_found' :
            data ? 'ok' : response?.ok() ? 'unrecognized' : 'unreachable';
        process.stdout.write(JSON.stringify({
            url:url.href, status, data,
            text:data ? [data.title,data.original_title,data.status,data.release].filter(Boolean).join('\n') : ''
        }));
    } finally {
        await browser.close();
    }
})().catch(error => {
    process.stdout.write(JSON.stringify({status: 'error', error: String(error.message).split('\n')[0].slice(0, 200)}));
    process.exitCode = 1;
});
