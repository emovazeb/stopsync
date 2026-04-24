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
