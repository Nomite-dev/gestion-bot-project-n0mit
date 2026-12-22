import { renderBlacklistDocHtml } from '@nomite/core';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return new Response(renderBlacklistDocHtml({ print: true }), {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300, must-revalidate',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });
}
