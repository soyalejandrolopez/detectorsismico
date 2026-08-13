import type { APIRoute } from 'astro';
import { getSismosCached } from '../../../../lib/sgc';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
	const days = Math.min(30, Math.max(1, Number(params.days ?? '7') || 7));
	const minMag = Math.min(10, Math.max(0, Number(params.mag ?? '0') || 0));

	try {
		const events = await getSismosCached({ days, minMag });
		return new Response(JSON.stringify({ days, minMag, count: events.length, events }), {
			headers: { 'Content-Type': 'application/json; charset=utf-8' },
		});
	} catch (err) {
		console.error('SGC proxy error:', err);
		return new Response(JSON.stringify({ error: 'No fue posible consultar los datos del SGC' }), {
			status: 502,
			headers: { 'Content-Type': 'application/json; charset=utf-8' },
		});
	}
};
