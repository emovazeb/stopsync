import type { LatLng } from "./distance";

export type Place = {
  id: string;
  name: string;
  address: string;
  coords: LatLng;
};

const NOMINATIM_URL = "https://nominatim.openstreetmap.org";

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<Place[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = `${NOMINATIM_URL}/search?format=json&limit=8&q=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": "AlmostHere/1.0 (location-alarm)",
      Accept: "application/json",
    },
    signal,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as Array<{
    place_id: number;
    display_name: string;
    lat: string;
    lon: string;
    name?: string;
  }>;

  return data.map((d) => {
    const parts = d.display_name.split(",");
    const name = (d.name && d.name.length > 0 ? d.name : parts[0]?.trim()) ?? "Unknown";
    return {
      id: String(d.place_id),
      name,
      address: d.display_name,
      coords: {
        latitude: parseFloat(d.lat),
        longitude: parseFloat(d.lon),
      },
    };
  });
}

type OverpassNode = {
  lat: number;
  lon: number;
  tags?: Record<string, string | undefined>;
};

/**
 * Find the closest transit stop (bus stop, subway station, or train station)
 * to the given coordinates using the OpenStreetMap Overpass API.
 */
export async function findNearestTransitStop(
  coords: LatLng,
  mode: "bus" | "subway" | "train",
): Promise<{ name: string; coords: LatLng } | null> {
  try {
    const radius = mode === "bus" ? 600 : 2000;

    // Build a union query so we catch the most common tagging styles
    const subQueries =
      mode === "bus"
        ? `node(around:${radius},${coords.latitude},${coords.longitude})["highway"="bus_stop"];`
        : mode === "subway"
          ? `node(around:${radius},${coords.latitude},${coords.longitude})["station"="subway"];
node(around:${radius},${coords.latitude},${coords.longitude})["railway"="subway_entrance"];
node(around:${radius},${coords.latitude},${coords.longitude})["railway"="station"]["subway"="yes"];`
          : `node(around:${radius},${coords.latitude},${coords.longitude})["railway"~"station|halt"];
way(around:${radius},${coords.latitude},${coords.longitude})["railway"~"station|halt"];`;

    const query = `[out:json][timeout:8];(${subQueries});out center 20;`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    let res: Response;
    try {
      res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) return null;

    const data = (await res.json()) as {
      elements: Array<OverpassNode & { center?: { lat: number; lon: number } }>;
    };
    if (!data.elements.length) return null;

    // Prefer elements that have a name; fall back to all results
    const named = data.elements.filter((el) => el.tags?.name);
    const pool = named.length > 0 ? named : data.elements;

    // Pick the closest by straight-line lat/lon delta (good enough for sorting)
    let closest = pool[0];
    let minDist = Infinity;
    for (const el of pool) {
      const elLat = el.lat ?? el.center?.lat ?? 0;
      const elLon = el.lon ?? el.center?.lon ?? 0;
      const d = Math.hypot(elLat - coords.latitude, elLon - coords.longitude);
      if (d < minDist) {
        minDist = d;
        closest = el;
      }
    }

    const elLat = closest.lat ?? closest.center?.lat ?? coords.latitude;
    const elLon = closest.lon ?? closest.center?.lon ?? coords.longitude;
    const name =
      closest.tags?.name ??
      (mode === "bus"
        ? "Bus stop"
        : mode === "subway"
          ? "Subway station"
          : "Train station");

    return { name, coords: { latitude: elLat, longitude: elLon } };
  } catch {
    return null;
  }
}

export async function reverseGeocode(coords: LatLng): Promise<string | null> {
  try {
    const url = `${NOMINATIM_URL}/reverse?format=json&lat=${coords.latitude}&lon=${coords.longitude}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "AlmostHere/1.0 (location-alarm)",
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { display_name?: string };
    return data.display_name ?? null;
  } catch {
    return null;
  }
}
