import { cleanIsbn, lookup } from '../lib/lookup.js';

const reply = (status, body, cache) => Response.json(body, { status, headers: { 'Cache-Control': cache || 'no-store' } });

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const title = (q.get('title') || '').trim().slice(0, 200), author = (q.get('author') || '').trim().slice(0, 100);
  const isbn = q.get('isbn') ? cleanIsbn(q.get('isbn')) : null;
  if (q.get('isbn') && !isbn) return reply(400, { error: 'That is not a valid ISBN.' });
  if (!isbn && title.length < 2) return reply(400, { error: 'Add a title or an ISBN.' });
  try {
    const books = await lookup({ isbn, title, author, typing: q.has('typing') });
    return reply(200, { books }, `public, max-age=3600, s-maxage=${books.length ? 86400 : 3600}`);
  } catch (e) {
    console.error('lookup failed:', e.message);
    return reply(502, { error: 'The book catalogues are not answering.' });
  }
}
