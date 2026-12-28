// Finds book details. Open Library first; Apple Books only when Open Library has nothing or is down.
// Anything a source does not say stays empty. Nothing is guessed.
const FIELDS = 'title,author_name,cover_i,number_of_pages_median,first_publish_year,series_name,series_position,genre_name,literary_form_name,subject,key,language';
const HEADERS = { 'User-Agent': 'book-lookup/1.0', Accept: 'application/json' };

async function getJson(url, ms = 7000) {
  const get = () => fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(ms) });
  const r = await get().catch(e => { if (e.name === 'TimeoutError') throw e; return get(); });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

const GENRES = ['Science fiction', 'Fantasy', 'Historical fiction', 'Horror', 'Thriller', 'Mystery', 'Romance', 'Graphic novel', 'Poetry', 'Memoir', 'Autobiography', 'Biography', 'Cookbook', 'True crime'];
export function genreOf(names = [], subjects = [], forms = []) {
  // Open Library files some nonfiction under "Literary", which is a kind of fiction.
  if (forms.includes('Nonfiction') && !forms.includes('Fiction')) names = names.filter(x => !/^(literary|contemporary|classics?)$/i.test(x));
  const n = names.find(x => !/^(fiction|nonfiction|general)$/i.test(x));
  if (n) return n;
  const s = subjects.map(x => String(x).toLowerCase().replace(/^genre:/, ''));
  return GENRES.find(g => s.some(x => new RegExp(`^${g.toLowerCase()}s?(,| fiction|$)`).test(x))) || (forms.length === 1 && forms[0] === 'Nonfiction' ? 'Nonfiction' : '');
}

const cut = (v, k) => String(v || '').slice(0, k);
const whole = v => (Number.isFinite(+v) && +v > 0 ? Math.round(+v) : null);
const fromDoc = d => ({
  title: cut(d.title, 300), author: cut((d.author_name || []).slice(0, 3).join(', '), 200),
  pages: whole(d.number_of_pages_median), year: whole(d.first_publish_year),
  genre: cut(genreOf(d.genre_name, d.subject, d.literary_form_name), 100), series: cut(d.series_name?.[0], 200),
  series_no: parseFloat(d.series_position?.[0]) || null, cover: whole(d.cover_i) ? String(d.cover_i) : null, source: 'Open Library',
});
async function openLibrary(params, limit = 8) {
  const j = await getJson('https://openlibrary.org/search.json?' + new URLSearchParams({ ...params, fields: FIELDS, limit }));
  // Records with an English edition first, otherwise in the catalogue's own order.
  const docs = (j?.docs || []).filter(d => d.title).sort((a, b) => isEnglish(b.language) - isEnglish(a.language));
  const covers = await Promise.all(docs.map((d, i) => englishCover(d, i < 5).catch(() => null)));
  return docs.map((d, i) => ({ ...fromDoc(d), ...covers[i] }));
}

const isEnglish = langs => (langs || []).some(l => (l.key || l).endsWith('eng'));
// Open Library groups every translation of a book together and shows one cover for all of them, sometimes a translated one.
// Swaps that cover for an English edition's only when it is known to belong to another language. "was" names the one replaced.
async function englishCover(d, look) {
  if (!whole(d.cover_i) || !isEnglish(d.language) || d.language.length < 2) return null;
  const title = flat(d.title);
  // When the list of editions is late, the cover stays as it is.
  const all = look && (await getJson(`https://openlibrary.org${d.key}/editions.json?limit=300`, 3000).catch(() => null))?.entries;
  // Some editions name no language. Those count as English only when they carry the English title.
  const english = x => (x.languages?.length ? isEnglish(x.languages) : flat(x.title || '').startsWith(title));
  const same = (all || []).filter(x => x.covers?.includes(d.cover_i));
  if (!same.length || same.some(english)) return null;
  // The catalogue's own pick of English edition, or else the first one listed.
  const e = (await getJson('https://openlibrary.org/search.json?' + new URLSearchParams({ q: `key:${d.key}`, lang: 'en', limit: 1, fields: 'key,editions,editions.cover_i,editions.language' }), 3000).catch(() => null))?.docs?.[0]?.editions?.docs?.[0];
  const next = isEnglish(e?.language) && whole(e.cover_i) || all.find(x => isEnglish(x.languages) && whole(x.covers?.[0]))?.covers[0];
  return next ? { cover: String(next), was: String(d.cover_i) } : null;
}
async function apple(url) {
  const j = await getJson(url, 5000);
  return (j?.results || []).filter(x => x.trackName && x.artistName).slice(0, 6).map(x => ({
    title: cut(x.trackName, 300), author: cut(x.artistName, 200), pages: null, year: whole(String(x.releaseDate || '').slice(0, 4)),
    genre: cut((x.genres || []).find(g => !/^books$/i.test(g)), 100), series: '', series_no: null, cover: null, source: 'Apple Books',
  }));
}

export function cleanIsbn(v) {
  const s = String(v || '').replace(/[\s-]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(s)) return [...s].reduce((a, c, i) => a + +c * (i % 2 ? 3 : 1), 0) % 10 ? null : s;
  if (/^\d{9}[\dX]$/.test(s)) return [...s].reduce((a, c, i) => a + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 ? null : s;
  return null;
}

async function byIsbn(isbn) {
  const [work, ed] = await Promise.allSettled([openLibrary({ isbn }, 1), getJson(`https://openlibrary.org/isbn/${isbn}.json`)]);
  const w = work.value?.[0], e = ed.value;
  if (w) return [{ ...w, pages: whole(e?.number_of_pages) || w.pages, cover: whole(e?.covers?.[0]) ? String(e.covers[0]) : w.cover, isbn }];
  const a = await apple(`https://itunes.apple.com/lookup?isbn=${isbn}`).catch(() => []);
  if (a[0]) {
    // Apple knows this edition but not its cover or length. Open Library often has the same book under another ISBN.
    const same = (await openLibrary({ title: a[0].title, author: a[0].author }, 5).catch(() => [])).find(d => flat(d.title) === flat(a[0].title));
    return [{ ...a[0], ...(same ? { pages: same.pages, cover: same.cover, series: same.series, series_no: same.series_no } : {}), isbn }];
  }
  if (e?.title) return [{ title: cut(e.title, 300), author: '', pages: whole(e.number_of_pages), year: null, genre: '', series: '', series_no: null, cover: whole(e.covers?.[0]) ? String(e.covers[0]) : null, source: 'Open Library', isbn }];
  if (work.status === 'rejected') throw work.reason;
  return [];
}

export const flat = t => String(t).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|an?) /, '');
function rank(list, title) {
  const t = flat(title), score = d => { const x = flat(d.title); return (x === t ? 4 : x.startsWith(t) ? 2 : 0) + (d.cover ? 1 : 0); };
  return list.map((d, i) => [score(d), i, d]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[2]);
}

export async function lookup({ isbn, title, author, typing }) {
  if (isbn) return byIsbn(isbn);
  let failed = null, out = [];
  try {
    // While someone is still typing, the last word may be half finished.
    const words = flat(title);
    if (typing && words) out = await openLibrary({ q: `title:(${words}*)${author ? ` author:(${flat(author)})` : ''}` });
    if (!out.length) out = await openLibrary(author ? { title, author } : { title });
    // Shops add subtitles and series names that the catalogue leaves out.
    const short = String(title).split(/[:(]/)[0].trim();
    if (!out.length && author && short.length > 2 && short !== title) out = await openLibrary({ title: short, author });
    if (!out.length) out = await openLibrary({ q: [title, author].filter(Boolean).join(' ') });
  } catch (e) { failed = e; }
  if (!out.length) {
    try { out = await apple('https://itunes.apple.com/search?' + new URLSearchParams({ term: [title, author].filter(Boolean).join(' '), media: 'ebook', limit: 6 })); }
    catch (e) { failed ||= e; }
  }
  if (!out.length && failed) throw failed;
  return rank(out, title);
}

const surname = a => flat(String(a).split(',')[0]).split(' ').pop();
const isBook = (t, a, title, author) => { const x = flat(t), y = flat(title); return !!y && (x === y || flat(String(t).split(/[:(]/)[0]) === y || x === flat(title.split(/[:(]/)[0])) && flat(a).split(' ').includes(surname(author)); };
const words = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&#?\w+;/g, ' ').replace(/[*_]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 2500);

// What the catalogues say about one book: its published descriptions and subject headings. Empty when they say too little.
export async function sourceText(title, author) {
  const [ol, ap] = await Promise.allSettled([
    getJson('https://openlibrary.org/search.json?' + new URLSearchParams({ title, author, fields: 'title,author_name,key,subject,genre_name,literary_form_name', limit: 5 })).then(async j => {
      const d = (j?.docs || []).find(x => isBook(x.title, (x.author_name || []).join(' '), title, author));
      if (!d) return null;
      const w = await getJson(`https://openlibrary.org${d.key}.json`).catch(() => null), v = w?.description;
      const topics = [...new Set([...(d.literary_form_name || []), ...(d.subject || [])])].filter(x => !/^(nyt|award|serie|collection|lexile|form):|bestseller|accessible|protected daisy|large type/i.test(x)).map(x => x.replace(/^genre:/, '')).slice(0, 30);
      return { text: words(typeof v === 'string' ? v : v?.value), topics };
    }),
    getJson('https://itunes.apple.com/search?' + new URLSearchParams({ term: `${title} ${author}`, media: 'ebook', limit: 5 }), 5000).then(j => {
      const x = (j?.results || []).find(y => isBook(y.trackName, y.artistName, title, author));
      return x && { text: words(x.description), topics: (x.genres || []).filter(g => !/^books$/i.test(g)) };
    }),
  ]);
  const a = ol.value, b = ap.value;
  if (!a && !b && ol.status === 'rejected') throw ol.reason;
  const texts = [a?.text, b?.text].filter(t => t && t.length > 60), topics = [...(a?.topics || []), ...(b?.topics || [])];
  if (!texts.length && topics.length < 3) return '';
  return [...texts.map(t => 'Description: ' + t), topics.length ? 'Catalogue subjects: ' + topics.join('; ') : ''].filter(Boolean).join('\n\n');
}
