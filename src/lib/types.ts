export interface SismoEvent {
	id: string;
	status: 'manual' | 'automatic';
	place: string;
	closer_towns: string | null;
	local_time: string;
	utc_time: string;
	magnitude: number;
	mag_type: string | null;
	depth: number | null;
	latitude: number;
	longitude: number;
	cdi: number | null;
	mmi: number | null;
	felt_report_records: number;
	event_type: string;
	is_outstanding: boolean;
	magnitude_error?: number | null;
	depth_error?: number | null;
}

export interface SismoQuery {
	days: number;
	minMag: number;
}
