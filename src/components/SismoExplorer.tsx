import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { SismoEvent } from '../lib/types';

const COLOMBIA: [number, number] = [4.5, -73.6];

const DARK_TILES = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const LIGHT_TILES = 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
const TILE_ATTR =
	'&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>';

const DAY_OPTIONS = [
	{ value: 1, label: '24 h' },
	{ value: 3, label: '3 d' },
	{ value: 7, label: '7 d' },
	{ value: 30, label: '30 d' },
];

const MAG_OPTIONS = [
	{ value: 0, label: 'Todos' },
	{ value: 3, label: 'M ≥ 3' },
	{ value: 4, label: 'M ≥ 4' },
	{ value: 5, label: 'M ≥ 5' },
];

function magColor(mag: number): string {
	if (mag >= 6) return '#ef4444';
	if (mag >= 5) return '#f97316';
	if (mag >= 4) return '#facc15';
	if (mag >= 3) return '#4ade80';
	return '#38bdf8';
}

function magRadius(mag: number): number {
	return 8 + Math.max(0, mag - 1) * 2.4;
}

function parseUtc(s: string): Date | null {
	if (!s) return null;
	const d = new Date(s.replace(' ', 'T') + 'Z');
	return isNaN(d.getTime()) ? null : d;
}

function timeAgo(utc: string): string {
	const d = parseUtc(utc);
	if (!d) return '';
	const diff = Date.now() - d.getTime();
	const mins = Math.floor(diff / 60000);
	if (mins < 1) return 'hace un momento';
	if (mins < 60) return `hace ${mins} min`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `hace ${hours} h`;
	const days = Math.floor(hours / 24);
	return `hace ${days} d`;
}

function formatDateLocal(localTime: string): string {
	if (!localTime) return '';
	const [date, time] = localTime.split(' ');
	return `${date} · ${time}`;
}

function magnitudeLabel(ev: SismoEvent): string {
	const t = ev.mag_type ? ` ${ev.mag_type}` : '';
	return `${ev.magnitude.toFixed(1)}${t}`;
}

interface Props {
	initialEvents?: SismoEvent[];
}

export default function SismoExplorer({ initialEvents = [] }: Props) {
	const [days, setDays] = useState(7);
	const [minMag, setMinMag] = useState(0);
	const [events, setEvents] = useState<SismoEvent[]>(initialEvents);
	const [loading, setLoading] = useState(initialEvents.length === 0);
	const [error, setError] = useState<string | null>(null);
	const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
	const [selected, setSelected] = useState<SismoEvent | null>(null);
	const [detailOpen, setDetailOpen] = useState(false);

	const mapRef = useRef<L.Map | null>(null);
	const markersRef = useRef<L.LayerGroup | null>(null);
	const containerRef = useRef<HTMLDivElement | null>(null);

	const load = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			const res = await fetch(`/api/sismos/${days}/${minMag}`, {
				signal: AbortSignal.timeout(35_000),
			});
			if (!res.ok) throw new Error('bad response');
			const data = await res.json();
			setEvents(data.events ?? []);
			setUpdatedAt(new Date());
		} catch (err) {
			if (err instanceof DOMException && err.name === 'TimeoutError') {
				setError('El SGC tardó demasiado en responder. Intenta de nuevo en un momento.');
			} else {
				setError('No fue posible cargar los sismos. Verifica tu conexión e intenta de nuevo.');
			}
		} finally {
			setLoading(false);
		}
	}, [days, minMag]);

	const isFirst = useRef(true);
	useEffect(() => {
		if (isFirst.current) {
			isFirst.current = false;
			load();
		} else {
			setEvents([]);
			load();
		}
	}, [days, minMag, load]);

	useEffect(() => {
		if (mapRef.current || !containerRef.current) return;
		const map = L.map(containerRef.current, {
			center: COLOMBIA,
			zoom: 6,
			zoomControl: false,
			attributionControl: true,
		});
		L.control.zoom({ position: 'bottomright' }).addTo(map);

		const theme = document.documentElement.getAttribute('data-theme') ?? 'light';
		const tile = L.tileLayer(theme === 'dark' ? DARK_TILES : LIGHT_TILES, {
			attribution: TILE_ATTR,
			subdomains: 'abcd',
			maxZoom: 19,
		}).addTo(map);

		const onThemeChange = (e: Event) => {
			const next = (e as CustomEvent<string>).detail;
			tile.setUrl(next === 'dark' ? DARK_TILES : LIGHT_TILES);
		};
		window.addEventListener('themechange', onThemeChange);

		markersRef.current = L.layerGroup().addTo(map);
		mapRef.current = map;

		const t = window.setTimeout(() => map.invalidateSize(), 200);
		return () => {
			window.clearTimeout(t);
			window.removeEventListener('themechange', onThemeChange);
			map.remove();
			mapRef.current = null;
			markersRef.current = null;
		};
	}, []);

	useEffect(() => {
		const group = markersRef.current;
		if (!group) return;
		group.clearLayers();

		for (const ev of events) {
			const lat = Number(ev.latitude);
			const lng = Number(ev.longitude);
			if (!isFinite(lat) || !isFinite(lng)) continue;

			const color = magColor(ev.magnitude);
			const radius = magRadius(ev.magnitude);
			const icon = L.divIcon({
				className: 'sismo-marker',
				html: `<div class="sismo-marker-dot" style="width:${radius * 2}px;height:${radius * 2}px;background:${color};box-shadow:0 0 0 ${Math.max(2, radius / 3)}px ${color}33;"></div>`,
				iconSize: [radius * 2, radius * 2],
				iconAnchor: [radius, radius],
			});

			const marker = L.marker([lat, lng], { icon });
			const mag = ev.magnitude.toFixed(1);
			marker.bindPopup(
				`<div class="sismo-popup"><strong>M ${mag} ${ev.mag_type ?? ''}</strong><br/><span>${ev.place}</span><br/><small>${formatDateLocal(ev.local_time)}</small><br/><small>Prof. ${ev.depth != null ? ev.depth.toFixed(1) : '—'} km</small></div>`
			);
			marker.on('click', () => {
				setSelected(ev);
				setDetailOpen(true);
			});
			group.addLayer(marker);
		}

		if (events.length > 0) {
			const map = mapRef.current;
			if (map) {
				const bounds = L.latLngBounds(
					events
						.filter((e) => isFinite(Number(e.latitude)) && isFinite(Number(e.longitude)))
						.map((e) => [Number(e.latitude), Number(e.longitude)] as [number, number])
				);
				if (bounds.isValid() && events.length > 1) {
					map.fitBounds(bounds.pad(0.2), { maxZoom: 8 });
				}
			}
		}
	}, [events]);

	const sorted = useCallback((list: SismoEvent[]) => {
		return [...list].sort((a, b) => (b.utc_time ?? '').localeCompare(a.utc_time ?? ''));
	}, []);

	const ordered = useMemo(() => sorted(events), [events, sorted]);

	return (
		<>
			<section className="filters" aria-label="Filtros">
				<div className="filter-group">
					<span className="filter-label">Período</span>
					<div className="chips">
						{DAY_OPTIONS.map((o) => (
							<button
								key={o.value}
								type="button"
								className={`chip ${days === o.value ? 'chip-active' : ''}`}
								onClick={() => setDays(o.value)}
							>
								{o.label}
							</button>
						))}
					</div>
				</div>
				<div className="filter-group">
					<span className="filter-label">Magnitud</span>
					<div className="chips">
						{MAG_OPTIONS.map((o) => (
							<button
								key={o.value}
								type="button"
								className={`chip ${minMag === o.value ? 'chip-active' : ''}`}
								onClick={() => setMinMag(o.value)}
							>
								{o.label}
							</button>
						))}
					</div>
				</div>
			</section>

			<section className="stats" aria-live="polite">
				{loading && events.length === 0 ? (
					<span className="stats-note">Consultando sismos…</span>
				) : error ? (
					<span className="stats-note stats-error">{error}</span>
				) : (
					<>
						<span>
							<strong>{events.length}</strong> eventos en {days} día(s)
						</span>
						{events.length > 0 && (
							<span>
								Máx. <strong>{Math.max(...events.map((e) => e.magnitude)).toFixed(1)}</strong>
							</span>
						)}
						{updatedAt && (
							<span className="stats-note">
								Actualizado {updatedAt.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}
							</span>
						)}
					</>
				)}
			</section>

			<main className="app-grid">
				<section className="map-card">
					<div className="map-wrap">
						<div ref={containerRef} className="sismo-map" aria-label="Mapa de sismos recientes" />
						<button type="button" className="refresh-btn" onClick={() => load()} aria-label="Actualizar">
							↻ Actualizar
						</button>
					</div>
				</section>

				<section className="list-card">
					<header className="list-header">
						<h2>Sismos recientes</h2>
						<span className="list-count">{events.length}</span>
					</header>
					{loading && events.length === 0 ? (
						<ul className="sismo-list" aria-label="Cargando sismos">
							{[...Array(6)].map((_, i) => (
								<li key={i} className="sismo-item sismo-skeleton" />
							))}
						</ul>
					) : ordered.length === 0 ? (
						<div className="empty">
							<p>No se registraron sismos para los filtros seleccionados.</p>
						</div>
					) : (
						<ul className="sismo-list">
							{ordered.map((ev) => (
								<li key={ev.id}>
									<button
										type="button"
										className={`sismo-item ${selected?.id === ev.id ? 'sismo-item-active' : ''}`}
										onClick={() => {
											setSelected(ev);
											setDetailOpen(true);
										}}
									>
										<span className="mag-badge" style={{ background: magColor(ev.magnitude) }}>
											{ev.magnitude.toFixed(1)}
										</span>
										<span className="sismo-info">
											<span className="sismo-place">{ev.place}</span>
											<span className="sismo-meta">
												{formatDateLocal(ev.local_time)} · {timeAgo(ev.utc_time)}
												{ev.depth != null && <> · {ev.depth.toFixed(1)} km</>}
											</span>
											{ev.closer_towns && <span className="sismo-towns">{ev.closer_towns}</span>}
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</section>
			</main>

			{selected && (
				<>
					<div
						className={`backdrop ${detailOpen ? 'backdrop-open' : ''}`}
						onClick={() => setDetailOpen(false)}
						aria-hidden="true"
					/>
					<aside
						className={`detail ${detailOpen ? 'detail-open' : ''}`}
						aria-label="Detalle del sismo"
						role="dialog"
						aria-modal="true"
					>
						<header className="detail-header">
							<span
								className="mag-badge mag-badge-lg"
								style={{ background: magColor(selected.magnitude) }}
							>
								{selected.magnitude.toFixed(1)}
							</span>
							<div>
								<h3>{selected.place}</h3>
								<p className="detail-sub">{formatDateLocal(selected.local_time)} · {timeAgo(selected.utc_time)}</p>
							</div>
							<button type="button" className="close-btn" onClick={() => setDetailOpen(false)} aria-label="Cerrar">
								✕
							</button>
						</header>
						<dl className="detail-grid">
							<div>
								<dt>Magnitud</dt>
								<dd>
									{magnitudeLabel(selected)}
									{selected.magnitude_error != null && (
										<small> ± {selected.magnitude_error.toFixed(2)}</small>
									)}
								</dd>
							</div>
							<div>
								<dt>Profundidad</dt>
								<dd>
									{selected.depth != null ? `${selected.depth.toFixed(1)} km` : '—'}
									{selected.depth_error != null && <small> ± {selected.depth_error.toFixed(1)} km</small>}
								</dd>
							</div>
							<div>
								<dt>Coordenadas</dt>
								<dd>
									{selected.latitude.toFixed(4)}°, {selected.longitude.toFixed(4)}°
								</dd>
							</div>
							<div>
								<dt>Estado</dt>
								<dd>{selected.status === 'manual' ? 'Reporte manual' : 'Automático'}</dd>
							</div>
							{selected.felt_report_records > 0 && (
								<div>
									<dt>Reportes de percepción</dt>
									<dd>{selected.felt_report_records}</dd>
								</div>
							)}
							{selected.cdi != null && selected.cdi > 0 && (
								<div>
									<dt>Intensidad (CDI)</dt>
									<dd>{selected.cdi}</dd>
								</div>
							)}
						</dl>
						{selected.closer_towns && <p className="detail-towns">{selected.closer_towns}</p>}
						<a
							className="detail-link"
							href={`https://www.sgc.gov.co/detallesismo/${selected.id}`}
							target="_blank"
							rel="noreferrer"
						>
							Ver detalle en el SGC ↗
						</a>
					</aside>
				</>
			)}
		</>
	);
}
