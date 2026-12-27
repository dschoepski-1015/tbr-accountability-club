// Serves Open Library covers from this site. Open Library hands many of them off to archive.org, which some networks block.
export async function GET(request) {
  const id = new URL(request.url).searchParams.get('id') || '';
  const no = status => new Response(null, { status, headers: { 'Cache-Control': status === 404 ? 'public, s-maxage=3600' : 'no-store' } });
  if (!/^[1-9]\d{0,11}$/.test(id)) return no(400);
  try {
    const r = await fetch(`https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false`, { headers: { 'User-Agent': 'book-lookup/1.0' }, signal: AbortSignal.timeout(9000) });
    if (r.status === 404) return no(404);
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/(jpeg|png|gif|webp)/.test(type)) { console.error('cover failed:', r.status, new URL(r.url).host); return no(502); }
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength > 3e6) return no(502);
    return new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' } });
  } catch (e) { console.error('cover failed:', e.message); return no(502); }
}
