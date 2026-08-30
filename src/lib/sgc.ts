import type { SismoEvent, SismoQuery } from './types';

const SGC_API = 'https://apicatalogador.sgc.gov.co/api/events/search/?page=1';

const FETCH_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 2;

const bogotaFmt = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'America/Bogota',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hour12: false,
});

function fmtLocal(d: Date): string {
	const parts = bogotaFmt.formatToParts(d);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
	return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

interface SgcResponse {
	count: number;
	results: {
		results: Array<Record<string, unknown>>;
	};
}

const CACHE_TTL_MS = 120_000;
const cache = new Map<string, { ts: number; data: SismoEvent[] }>();
const inflight = new Map<string, Promise<SismoEvent[]>>();

export function getSismosCached(query: SismoQuery): Promise<SismoEvent[]> {
	const key = `${query.days}:${query.minMag}`;
	const hit = cache.get(key);
	if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
		return Promise.resolve(hit.data);
	}
	if (!inflight.has(key)) {
		const p = fetchSismos(query)
			.then((data) => {
				cache.set(key, { ts: Date.now(), data });
				return data;
			})
			.catch((err) => {
				if (hit) return hit.data;
				throw err;
			})
			.finally(() => inflight.delete(key));
		inflight.set(key, p);
	}
	return inflight.get(key)!;
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise((resolve, reject) => {
		const t = setTimeout(() => reject(new Error('timeout')), ms);
		promise.then(
			(v) => {
				clearTimeout(t);
				resolve(v);
			},
			(e) => {
				clearTimeout(t);
				reject(e);
			}
		);
	});
}

export async function fetchSismos({ days, minMag }: SismoQuery): Promise<SismoEvent[]> {
	const now = new Date();
	const after = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

	const body = {
		local_time_after: fmtLocal(after),
		local_time_before: fmtLocal(now),
		magnitude_min: minMag,
		magnitude_max: 10,
	};

	let lastError: unknown;
	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		try {
			const res = await fetch(SGC_API, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			});

			if (!res.ok) {
				throw new Error(`SGC responded with status ${res.status}`);
			}

			const data = (await res.json()) as SgcResponse;
			return (data.results?.results ?? []).map(normalizeEvent);
		} catch (err) {
			lastError = err;
			if (attempt < MAX_ATTEMPTS) {
				await new Promise((r) => setTimeout(r, 500 * attempt));
			}
		}
	}
	throw lastError instanceof Error ? lastError : new Error('SGC fetch failed');
}

function normalizeEvent(raw: Record<string, unknown>): SismoEvent {
	return {
		id: String(raw.id ?? ''),
		status: raw.status === 'manual' ? 'manual' : 'automatic',
		place: String(raw.place ?? 'Ubicación desconocida'),
		closer_towns: raw.closer_towns ? String(raw.closer_towns) : null,
		local_time: String(raw.local_time ?? ''),
		utc_time: String(raw.utc_time ?? ''),
		magnitude: Number(raw.magnitude ?? 0),
		mag_type: raw.mag_type ? String(raw.mag_type) : null,
		depth: raw.depth != null ? Number(raw.depth) : null,
		latitude: Number(raw.latitude ?? 0),
		longitude: Number(raw.longitude ?? 0),
		cdi: raw.cdi != null ? Number(raw.cdi) : null,
		mmi: raw.mmi != null ? Number(raw.mmi) : null,
		felt_report_records: Number(raw.felt_report_records ?? 0),
		event_type: String(raw.event_type ?? 'earthquake'),
		is_outstanding: Boolean(raw.is_outstanding),
		magnitude_error: raw.magnitude_error != null ? Number(raw.magnitude_error) : null,
		depth_error: raw.depth_error != null ? Number(raw.depth_error) : null,
	};
}
