// Превью ссылки (Telegram, WhatsApp) на языке игры: для ссылок с ?lang=pl подменяем заголовок и описание страницы.
const PL = {
  title: 'SKUFDRAFT — zbierz ekipę',
  description: 'Zbierz ekipę ze znajomymi: zapisy przez link, wybór kapitanów, draft, taktyka i wynik.',
};

export default async (req: Request, ctx: { next: () => Promise<Response> }) => {
  if (new URL(req.url).searchParams.get('lang') !== 'pl') return;
  const res = await ctx.next();
  if (!(res.headers.get('content-type') ?? '').includes('text/html')) return res;
  const html = (await res.text())
    .replace('<html lang="ru">', '<html lang="pl">')
    .replace(/<title>[^<]*<\/title>/, `<title>${PL.title}</title>`)
    .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*/g, `$1${PL.description}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${PL.title}`)
    .replace(/(<meta property="og:locale" content=")[^"]*/, '$1pl_PL');
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  return new Response(html, { status: res.status, headers });
};

export const config = { path: '/*', excludedPath: ['/assets/*', '/maps/*', '/home/*', '/favicon.svg'], onError: 'bypass' };
