import { renderBlacklistDocHtml } from '@nomite/core';

export const dynamic = 'force-dynamic';

function htmlResponse(print: boolean): Response {
  return new Response(renderBlacklistDocHtml({ print }), {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300, must-revalidate',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });
}

export function GET(request: Request): Response {
  const url = new URL(request.url);
  return htmlResponse(url.searchParams.get('print') === '1');
}
