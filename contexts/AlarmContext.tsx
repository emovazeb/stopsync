import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { router } from "expo-router";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";

import { haversineMeters, type LatLng } from "@/lib/distance";

export type Destination = {
  name: string;
  address: string;
  coords: LatLng;
};

export type TransportMode = "walk" | "bus" | "train" | "car" | "subway";

export type TransportModeInfo = {
  id: TransportMode;
  label: string;
  // Typical cruising speed in m/s, used for ETA estimates and as the
  // minimum effective speed for the wake-up trigger.
  speedMps: number;
  // Multiplier applied to straight-line distance to estimate route distance.
  // Walking/transit usually follows streets so the actual path is longer.
  routeFactor: number;
};

export const TRANSPORT_MODES: Record<TransportMode, TransportModeInfo> = {
  walk: { id: "walk", label: "Walk", speedMps: 1.4, routeFactor: 1.3 },
  bus: { id: "bus", label: "Bus", speedMps: 7.0, routeFactor: 1.4 },
  subway: { id: "subway", label: "Subway", speedMps: 9.5, routeFactor: 1.2 },
  train: { id: "train", label: "Train", speedMps: 16.7, routeFactor: 1.15 },
  car: { id: "car", label: "Car", speedMps: 11.1, routeFactor: 1.4 },
};

export const TRANSPORT_MODE_ORDER: TransportMode[] = [
  "walk",
  "bus",
  "subway",
  "train",
  "car",
];

export type AlarmSoundId = "buzzer" | "chime" | "train" | "custom";

export type AlarmConfig = {
  destination: Destination;
  radiusMinutes: number;
  mode: TransportMode;
  label?: string;
  /** Optional target arrival time (epoch ms). UI uses to compute "leave by". */
  arriveByMs?: number;
  /** Extra minutes to push back the wake threshold (manual delay). */
  snoozeMinutes?: number;
  createdAt: number;
};

export type PinnedPlaceIcon = "home" | "briefcase" | "heart" | "star" | "map-pin";

export type PinnedPlace = {
  id: string;
  label: string;
  icon: PinnedPlaceIcon;
  destination: Destination | null;
};

export type RecentTrip = {
  id: string;
  destination: Destination;
  mode: TransportMode;
  radiusMinutes: number;
  label?: string;
  lastUsedAt: number;
};

type Preferences = {
  defaultRadiusMinutes: number;
  defaultMode: TransportMode;
  vibrationEnabled: boolean;
  pinnedPlaces: PinnedPlace[];
  recentTrips: RecentTrip[];
  alarmSoundId: AlarmSoundId;
  customSoundUri: string | null;
  customSoundName: string | null;
};

// Default speed used to draw the visual radius circle when no live speed is known.
// 15 m/s ≈ 54 km/h — typical urban transit / commuter rail.
export const DEFAULT_TRANSIT_SPEED_MPS = 15;

// Effective approach speed: never lower than the chosen transport mode's
// typical speed, so a brief stop won't prevent the alarm from firing.
export function effectiveSpeedMps(
  measured: number | null | undefined,
  mode: TransportMode,
): number {
  return Math.max(measured ?? 0, TRANSPORT_MODES[mode].speedMps);
}

export function radiusMinutesToMeters(
  minutes: number,
  speedMps: number | null | undefined,
  mode: TransportMode,
): number {
  return effectiveSpeedMps(speedMps, mode) * minutes * 60;
}

// Estimate travel time in seconds for a straight-line distance using the
// transport mode's typical speed and street/route detour factor.
export function estimateTravelSeconds(
  straightLineMeters: number,
  mode: TransportMode,
): number {
  const info = TRANSPORT_MODES[mode];
  return (straightLineMeters * info.routeFactor) / info.speedMps;
}

type AlarmState =
  | { kind: "idle" }
  | { kind: "armed"; config: AlarmConfig }
  | { kind: "triggered"; config: AlarmConfig };

type AlarmContextValue = {
  state: AlarmState;
  currentLocation: LatLng | null;
  distanceMeters: number | null;
  speedMps: number | null;
  locationPermission: Location.PermissionStatus | null;
  preferences: Preferences;
  armAlarm: (config: Omit<AlarmConfig, "createdAt">) => Promise<void>;
  disarmAlarm: () => Promise<void>;
  acknowledgeTrigger: () => Promise<void>;
  requestLocationPermission: () => Promise<boolean>;
  updatePreferences: (prefs: Partial<Preferences>) => Promise<void>;
  setPinnedPlace: (id: string, destination: Destination | null) => Promise<void>;
  removeRecentTrip: (id: string) => Promise<void>;
  pushBackAlarm: (extraMinutes: number) => Promise<void>;
};

const AlarmContext = createContext<AlarmContextValue | null>(null);

const PREFS_KEY = "stopsync:preferences:v4";
const ALARM_KEY = "stopsync:alarm:v4";
const MAX_RECENT_TRIPS = 5;

const DEFAULT_PINNED_PLACES: PinnedPlace[] = [
  { id: "home", label: "Home", icon: "home", destination: null },
  { id: "work", label: "Work", icon: "briefcase", destination: null },
];

const DEFAULT_PREFS: Preferences = {
  defaultRadiusMinutes: 2,
  defaultMode: "train",
  vibrationEnabled: true,
  pinnedPlaces: DEFAULT_PINNED_PLACES,
  recentTrips: [],
  alarmSoundId: "buzzer",
  customSoundUri: null,
  customSoundName: null,
};

export function AlarmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AlarmState>({ kind: "idle" });
  const [currentLocation, setCurrentLocation] = useState<LatLng | null>(null);
  const [speedMps, setSpeedMps] = useState<number | null>(null);
  const [locationPermission, setLocationPermission] =
    useState<Location.PermissionStatus | null>(null);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFS);

  const watcherRef = useRef<Location.LocationSubscription | null>(null);
  const webWatchIdRef = useRef<number | null>(null);
  const stateRef = useRef<AlarmState>(state);
  stateRef.current = state;

  // Load persisted state on mount.
  useEffect(() => {
    (async () => {
      try {
        const [prefsRaw, alarmRaw] = await Promise.all([
          AsyncStorage.getItem(PREFS_KEY),
          AsyncStorage.getItem(ALARM_KEY),
        ]);
        if (prefsRaw) {
          const parsed = JSON.parse(prefsRaw) as Partial<Preferences>;
          setPreferences({ ...DEFAULT_PREFS, ...parsed });
        }
        if (alarmRaw) {
          const parsed = JSON.parse(alarmRaw) as AlarmConfig;
          if (parsed?.destination?.coords) {
            setState({ kind: "armed", config: parsed });
          }
        }
      } catch {
        // ignore
      }
      const { status } = await Location.getForegroundPermissionsAsync();
      setLocationPermission(status);
    })();
  }, []);

  // Trigger logic — runs on every location update.
  const handleLocationUpdate = useCallback((loc: LatLng, speed: number | null) => {
    setCurrentLocation(loc);
    setSpeedMps(speed);

    const s = stateRef.current;
    if (s.kind === "armed") {
      const dist = haversineMeters(loc, s.config.destination.coords);
      const totalMinutes = s.config.radiusMinutes + (s.config.snoozeMinutes ?? 0);
      const triggerMeters = radiusMinutesToMeters(
        totalMinutes,
        speed,
        s.config.mode,
      );
      if (dist <= triggerMeters) {
        setState({ kind: "triggered", config: s.config });
        AsyncStorage.removeItem(ALARM_KEY).catch(() => {});
        try {
          router.replace("/alarm");
        } catch {
          // navigation may not be mounted yet
        }
      }
    }
  }, []);

  // Start/stop location tracking based on alarm state and permissions.
  useEffect(() => {
    let cancelled = false;

    const stop = () => {
      if (watcherRef.current) {
        watcherRef.current.remove();
        watcherRef.current = null;
      }
      if (webWatchIdRef.current !== null && Platform.OS === "web") {
        if (typeof navigator !== "undefined" && navigator.geolocation) {
          navigator.geolocation.clearWatch(webWatchIdRef.current);
        }
        webWatchIdRef.current = null;
      }
    };

    const shouldTrack = state.kind === "armed" || state.kind === "triggered";
    if (!shouldTrack || locationPermission !== "granted") {
      stop();
      return () => {
        cancelled = true;
        stop();
      };
    }

    (async () => {
      if (Platform.OS === "web") {
        if (typeof navigator === "undefined" || !navigator.geolocation) return;
        webWatchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => {
            if (cancelled) return;
            handleLocationUpdate(
              {
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
              },
              pos.coords.speed ?? null,
            );
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
        );
      } else {
        try {
          const sub = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.High,
              timeInterval: 3000,
              distanceInterval: 10,
            },
            (loc) => {
              if (cancelled) return;
              handleLocationUpdate(
                {
                  latitude: loc.coords.latitude,
                  longitude: loc.coords.longitude,
                },
                loc.coords.speed ?? null,
              );
            },
          );
          if (cancelled) {
            sub.remove();
            return;
          }
          watcherRef.current = sub;
        } catch {
          // ignore
        }
      }
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [state.kind, locationPermission, handleLocationUpdate]);

  // Also do a one-shot location fetch when idle, so home screen can show the map.
  useEffect(() => {
    if (state.kind !== "idle" || locationPermission !== "granted") return;
    if (currentLocation) return;
    (async () => {
      try {
        if (Platform.OS === "web") {
          if (typeof navigator === "undefined" || !navigator.geolocation) return;
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              setCurrentLocation({
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
              }),
            () => {},
            { enableHighAccuracy: true },
          );
        } else {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          setCurrentLocation({
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
          });
        }
      } catch {
        // ignore
      }
    })();
  }, [state.kind, locationPermission, currentLocation]);

  const requestLocationPermission = useCallback(async () => {
    if (Platform.OS === "web") {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setLocationPermission("denied" as Location.PermissionStatus);
        return false;
      }
      return await new Promise<boolean>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setLocationPermission("granted" as Location.PermissionStatus);
            setCurrentLocation({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            });
            resolve(true);
          },
          () => {
            setLocationPermission("denied" as Location.PermissionStatus);
            resolve(false);
          },
          { enableHighAccuracy: true },
        );
      });
    }
    const { status } = await Location.requestForegroundPermissionsAsync();
    setLocationPermission(status);
    return status === "granted";
  }, []);

  const armAlarm = useCallback(
    async (input: Omit<AlarmConfig, "createdAt">) => {
      const config: AlarmConfig = { ...input, createdAt: Date.now() };
      setState({ kind: "armed", config });
      await AsyncStorage.setItem(ALARM_KEY, JSON.stringify(config));

      // Push to recent trips (dedupe by destination coords).
      setPreferences((prev) => {
        const sameSpot = (a: LatLng, b: LatLng) =>
          Math.abs(a.latitude - b.latitude) < 1e-5 &&
          Math.abs(a.longitude - b.longitude) < 1e-5;
        const filtered = prev.recentTrips.filter(
          (t) => !sameSpot(t.destination.coords, config.destination.coords),
        );
        const trip: RecentTrip = {
          id: `trip-${Date.now()}`,
          destination: config.destination,
          mode: config.mode,
          radiusMinutes: config.radiusMinutes,
          label: config.label,
          lastUsedAt: Date.now(),
        };
        const next = {
          ...prev,
          recentTrips: [trip, ...filtered].slice(0, MAX_RECENT_TRIPS),
        };
        AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );

  const disarmAlarm = useCallback(async () => {
    setState({ kind: "idle" });
    await AsyncStorage.removeItem(ALARM_KEY);
  }, []);

  const acknowledgeTrigger = useCallback(async () => {
    setState({ kind: "idle" });
    await AsyncStorage.removeItem(ALARM_KEY);
  }, []);

  const updatePreferences = useCallback(async (patch: Partial<Preferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const setPinnedPlace = useCallback(
    async (id: string, destination: Destination | null) => {
      setPreferences((prev) => {
        const next = {
          ...prev,
          pinnedPlaces: prev.pinnedPlaces.map((p) =>
            p.id === id ? { ...p, destination } : p,
          ),
        };
        AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );

  const removeRecentTrip = useCallback(async (id: string) => {
    setPreferences((prev) => {
      const next = {
        ...prev,
        recentTrips: prev.recentTrips.filter((t) => t.id !== id),
      };
      AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const pushBackAlarm = useCallback(async (extraMinutes: number) => {
    const s = stateRef.current;
    if (s.kind !== "armed") return;
    const nextConfig: AlarmConfig = {
      ...s.config,
      snoozeMinutes: (s.config.snoozeMinutes ?? 0) + extraMinutes,
    };
    setState({ kind: "armed", config: nextConfig });
    await AsyncStorage.setItem(ALARM_KEY, JSON.stringify(nextConfig));
  }, []);

  const distanceMeters = useMemo(() => {
    if (!currentLocation) return null;
    if (state.kind === "armed" || state.kind === "triggered") {
      return haversineMeters(currentLocation, state.config.destination.coords);
    }
    return null;
  }, [currentLocation, state]);

  const value = useMemo<AlarmContextValue>(
    () => ({
      state,
      currentLocation,
      distanceMeters,
      speedMps,
      locationPermission,
      preferences,
      armAlarm,
      disarmAlarm,
      acknowledgeTrigger,
      requestLocationPermission,
      updatePreferences,
      setPinnedPlace,
      removeRecentTrip,
      pushBackAlarm,
    }),
    [
      state,
      currentLocation,
      distanceMeters,
      speedMps,
      locationPermission,
      preferences,
      armAlarm,
      disarmAlarm,
      acknowledgeTrigger,
      requestLocationPermission,
      updatePreferences,
      setPinnedPlace,
      removeRecentTrip,
      pushBackAlarm,
    ],
  );

  return <AlarmContext.Provider value={value}>{children}</AlarmContext.Provider>;
}

export function useAlarm() {
  const ctx = useContext(AlarmContext);
  if (!ctx) throw new Error("useAlarm must be used within AlarmProvider");
  return ctx;
}
