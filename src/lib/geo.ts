/** Great-circle distance in metres. */
export function distanceMetres(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

export type LocationFlag = "on_site" | "off_site" | "no_gps" | "no_job_location";

export function locationCheck(
  pos: { lat?: number | null; lng?: number | null; accuracyM?: number | null },
  job: { lat: number | null; lng: number | null } | null,
  geofenceMetres: number,
): { distanceM: number | null; flag: LocationFlag } {
  if (pos.lat == null || pos.lng == null) return { distanceM: null, flag: "no_gps" };
  if (!job || job.lat == null || job.lng == null) return { distanceM: null, flag: "no_job_location" };
  const d = distanceMetres(pos.lat, pos.lng, job.lat, job.lng);
  // Allow for poor GPS accuracy, capped so a 5 km fix can't pass as on site.
  const slack = Math.min(pos.accuracyM ?? 0, 200);
  return { distanceM: d, flag: d <= geofenceMetres + slack ? "on_site" : "off_site" };
}
