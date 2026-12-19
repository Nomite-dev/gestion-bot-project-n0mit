import { fetchManagerHealth } from '../../../../lib/manager-client';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const baseUrl = process.env.MANAGER_URL?.trim() || 'http://localhost:3100';
  const result = await fetchManagerHealth(baseUrl, process.env.MANAGER_API_KEY);
  return new Response(JSON.stringify(result), {
    status: result.ok ? 200 : 502,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
