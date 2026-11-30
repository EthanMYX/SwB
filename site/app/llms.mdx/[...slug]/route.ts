import { getLLMText, markdownResponse, source } from '@/lib/source';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return source.getPages().flatMap((page) => [page.url, ...page.slugs.join('/') === 'get-started' ? [page.url.slice(0, -'/get-started'.length)] : []].map((url) => ({
    slug: url.slice(1).split('/').map(decodeURIComponent),
  })));
}

export async function GET(_: Request, context: RouteContext<'/llms.mdx/[...slug]'>) {
  const { slug } = await context.params;
  const path = `/${slug.join('/')}`;
  const target = /^(?:\/[^/]+)?\/docs$/.test(path) ? `${path}/get-started` : path;
  const page = source.getPages().find(({ url }) => decodeURI(url) === target);
  return page ? markdownResponse(await getLLMText(page)) : new Response(null, { status: 404 });
}
