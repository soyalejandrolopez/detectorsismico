import { getSismosCached } from './lib/sgc';
import type { APIContext, MiddlewareNext } from 'astro';

getSismosCached({ days: 7, minMag: 0 }).catch(() => {});

export function onRequest(_context: APIContext, next: MiddlewareNext) {
	return next();
}
