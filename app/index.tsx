import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { Redirect, router } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import MapView, { Circle, Marker } from "@/components/Map";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "@/components/PrimaryButton";
import {
  estimateTravelSeconds,
  radiusMinutesToMeters,
  TRANSPORT_MODE_ORDER,
  TRANSPORT_MODES,
  useAlarm,
  type TransportMode,
} from "@/contexts/AlarmContext";
import { useColors } from "@/hooks/useColors";
import { formatDistance, formatEta, haversineMeters } from "@/lib/distance";
import { findNearestTransitStop, searchPlaces, type Place } from "@/lib/geocoding";

const MODE_ICON: Record<TransportMode, React.ComponentProps<typeof MaterialCommunityIcons>["name"]> = {
  walk: "walk",
  bus: "bus",
  subway: "subway-variant",
  train: "train",
  car: "car",
};

const DEFAULT_REGION = {
  latitude: 40.7128,
  longitude: -74.006,
  latitudeDelta: 0.05,
  longitudeDelta: 0.05,
};

const RADIUS_PRESETS = [
  { label: "1 min", value: 1 },
  { label: "2 min", value: 2 },
  { label: "5 min", value: 5 },
  { label: "10 min", value: 10 },
];

function formatMinutes(min: number): string {
  return min === 1 ? "1 minute" : `${min} minutes`;
}

export default function HomeScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const webInsets = Platform.OS === "web";

  const {
    state,
    currentLocation,
    locationPermission,
    preferences,
    requestLocationPermission,
    armAlarm,
    setPinnedPlace,
    removeRecentTrip,
  } = useAlarm();

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Place | null>(null);
  const [label, setLabel] = useState<string>("");
  const [arriveBy, setArriveBy] = useState<string>("");
  const [radiusMinutes, setRadiusMinutes] = useState<number>(
    preferences.defaultRadiusMinutes,
  );
  const [mode, setMode] = useState<TransportMode>(preferences.defaultMode);
  const mapRef = useRef<MapView>(null);

  // Nearest transit stop state
  const [nearestStop, setNearestStop] = useState<{ name: string; coords: { latitude: number; longitude: number }; walkMinutes: number } | null>(null);
  const [nearestStopLoading, setNearestStopLoading] = useState(false);

  // Search debounce.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const ctrl = new AbortController();
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const r = await searchPlaces(q, ctrl.signal);
        setResults(r);
      } catch {
        // ignore abort
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    setRadiusMinutes(preferences.defaultRadiusMinutes);
  }, [preferences.defaultRadiusMinutes]);

  useEffect(() => {
    setMode(preferences.defaultMode);
  }, [preferences.defaultMode]);

  // Find nearest transit stop when a transit mode is selected
  useEffect(() => {
    const isTransit = mode === "bus" || mode === "subway" || mode === "train";
    if (!isTransit || !currentLocation) {
      setNearestStop(null);
      setNearestStopLoading(false);
      return;
    }
    let cancelled = false;
    setNearestStop(null);
    setNearestStopLoading(true);
    findNearestTransitStop(currentLocation, mode as "bus" | "subway" | "train").then((stop) => {
      if (cancelled) return;
      if (stop) {
        const distM = haversineMeters(currentLocation, stop.coords);
        const walkMinutes = Math.max(1, Math.round(distM / 84)); // ~1.4 m/s walking
        setNearestStop({ ...stop, walkMinutes });
      } else {
        setNearestStop(null);
      }
      setNearestStopLoading(false);
    });
    return () => { cancelled = true; };
  }, [mode, currentLocation?.latitude, currentLocation?.longitude]);

  const previewRadiusMeters = useMemo(
    () => radiusMinutesToMeters(radiusMinutes, null, mode),
    [radiusMinutes, mode],
  );

  const tripDistanceMeters = useMemo(() => {
    if (!selected || !currentLocation) return null;
    return haversineMeters(currentLocation, selected.coords);
  }, [selected, currentLocation]);

  const tripEtaSeconds = useMemo(() => {
    if (tripDistanceMeters === null) return null;
    return estimateTravelSeconds(tripDistanceMeters, mode);
  }, [tripDistanceMeters, mode]);

  const tripRouteMeters = useMemo(() => {
    if (tripDistanceMeters === null) return null;
    return tripDistanceMeters * TRANSPORT_MODES[mode].routeFactor;
  }, [tripDistanceMeters, mode]);

  // Fly map to selection.
  useEffect(() => {
    if (!selected || !mapRef.current) return;
    mapRef.current.animateToRegion(
      {
        ...selected.coords,
        latitudeDelta: 0.02,
        longitudeDelta: 0.02,
      },
      500,
    );
  }, [selected]);

  const initialRegion = useMemo(() => {
    if (currentLocation) {
      return {
        ...currentLocation,
        latitudeDelta: 0.05,
        longitudeDelta: 0.05,
      };
    }
    return DEFAULT_REGION;
  }, [currentLocation]);

  if (state.kind === "armed") {
    return <Redirect href="/active" />;
  }
  if (state.kind === "triggered") {
    return <Redirect href="/alarm" />;
  }

  const needsPermission =
    locationPermission !== null && locationPermission !== "granted";

  const onPickResult = (place: Place) => {
    Keyboard.dismiss();
    setSelected(place);
    setQuery(place.name);
    setResults([]);
  };

  // Parse arriveBy "HH:MM" into next-occurrence epoch ms.
  const arriveByMs = useMemo(() => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(arriveBy.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    const now = new Date();
    const target = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      h,
      min,
      0,
      0,
    );
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    return target.getTime();
  }, [arriveBy]);

  // Computed "leave by" — arrival minus ETA seconds.
  const leaveByMs = useMemo(() => {
    if (arriveByMs === null || tripEtaSeconds === null) return null;
    return arriveByMs - tripEtaSeconds * 1000;
  }, [arriveByMs, tripEtaSeconds]);

  const formatClock = (ms: number) => {
    const d = new Date(ms);
    const h = d.getHours();
    const min = d.getMinutes();
    const hh = ((h + 11) % 12) + 1;
    const ampm = h < 12 ? "AM" : "PM";
    return `${hh}:${min.toString().padStart(2, "0")} ${ampm}`;
  };

  const onArm = async () => {
    if (!selected) return;
    await armAlarm({
      destination: {
        name: selected.name,
        address: selected.address,
        coords: selected.coords,
      },
      radiusMinutes,
      mode,
      label: label.trim() || undefined,
      arriveByMs: arriveByMs ?? undefined,
    });
    router.replace("/active");
  };

  const onPickRecent = (trip: typeof preferences.recentTrips[number]) => {
    Keyboard.dismiss();
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    setSelected({
      id: `recent-${Date.now()}`,
      name: trip.destination.name,
      address: trip.destination.address,
      coords: trip.destination.coords,
    });
    setQuery(trip.destination.name);
    setMode(trip.mode);
    setRadiusMinutes(trip.radiusMinutes);
    setLabel(trip.label ?? "");
    setResults([]);
  };

  const onPickPinned = (pin: { destination: NonNullable<typeof preferences.pinnedPlaces[number]["destination"]> }) => {
    Keyboard.dismiss();
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    setSelected({
      id: `pinned-${Date.now()}`,
      name: pin.destination.name,
      address: pin.destination.address,
      coords: pin.destination.coords,
    });
    setQuery(pin.destination.name);
    setResults([]);
  };

  const onSavePinned = (id: string) => {
    if (!selected) return;
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
    }
    setPinnedPlace(id, {
      name: selected.name,
      address: selected.address,
      coords: selected.coords,
    });
  };

  const headerPad = (webInsets ? 67 : insets.top) + 8;
  const bottomPad = (webInsets ? 34 : insets.bottom) + 16;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass={false}
        userInterfaceStyle="dark"
        onLongPress={(e) => {
          const { latitude, longitude } = e.nativeEvent.coordinate;
          setSelected({
            id: `pin-${Date.now()}`,
            name: "Dropped pin",
            address: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
            coords: { latitude, longitude },
          });
          setQuery("Dropped pin");
          setResults([]);
        }}
      >
        {selected ? (
          <>
            <Marker
              coordinate={selected.coords}
              pinColor={colors.primary}
              title={selected.name}
            />
            <Circle
              center={selected.coords}
              radius={previewRadiusMeters}
              strokeColor={colors.primary}
              fillColor="rgba(167,139,250,0.15)"
              strokeWidth={2}
            />
          </>
        ) : null}
      </MapView>

      {/* Top gradient for legibility */}
      <LinearGradient
        colors={["rgba(10,10,10,0.95)", "rgba(10,10,10,0)"]}
        style={[styles.topGradient, { height: headerPad + 180 }]}
        pointerEvents="none"
      />

      {/* Brand header */}
      <View style={[styles.header, { paddingTop: headerPad }]}>
        <View style={styles.brandRow}>
          <View style={[styles.logoDot, { backgroundColor: colors.primary }]}>
            <Feather name="map-pin" size={16} color={colors.primaryForeground} />
          </View>
          <Text style={[styles.brand, { color: colors.foreground }]}>AlmostHere</Text>
          <Pressable
            onPress={() => router.push("/settings")}
            hitSlop={12}
            style={styles.settingsBtn}
          >
            <Feather name="settings" size={22} color={colors.mutedForeground} />
          </Pressable>
        </View>

        {/* Search box */}
        <View
          style={[
            styles.searchWrap,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          <Feather name="search" size={18} color={colors.mutedForeground} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Where should we wake you up?"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
            returnKeyType="search"
            autoCorrect={false}
          />
          {searching ? (
            <ActivityIndicator size="small" color={colors.mutedForeground} />
          ) : query.length > 0 ? (
            <Pressable
              onPress={() => {
                setQuery("");
                setResults([]);
                setSelected(null);
              }}
              hitSlop={8}
            >
              <Feather name="x" size={18} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        {/* Results */}
        {results.length > 0 ? (
          <View
            style={[
              styles.results,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <FlatList
              data={results}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              ItemSeparatorComponent={() => (
                <View style={{ height: 1, backgroundColor: colors.border }} />
              )}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => onPickResult(item)}
                  style={({ pressed }) => [
                    styles.resultItem,
                    pressed && { backgroundColor: colors.secondary },
                  ]}
                >
                  <Feather
                    name="map-pin"
                    size={16}
                    color={colors.primary}
                    style={{ marginTop: 3 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={[styles.resultTitle, { color: colors.foreground }]}
                    >
                      {item.name}
                    </Text>
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.resultAddr,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {item.address}
                    </Text>
                  </View>
                </Pressable>
              )}
            />
          </View>
        ) : null}

        {/* Recent trips — only when not searching */}
        {results.length === 0 && query.length === 0 && preferences.recentTrips.length > 0 ? (
          <View style={styles.recentSection}>
            <Text
              style={[styles.recentHeader, { color: colors.mutedForeground }]}
            >
              Recent trips
            </Text>
            <FlatList
              data={preferences.recentTrips}
              keyExtractor={(t) => t.id}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingRight: 8 }}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => onPickRecent(item)}
                  onLongPress={() => {
                    if (Platform.OS !== "web") {
                      Haptics.impactAsync(
                        Haptics.ImpactFeedbackStyle.Medium,
                      ).catch(() => {});
                    }
                    removeRecentTrip(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.recentChip,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: colors.radius,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Feather
                    name="clock"
                    size={14}
                    color={colors.primary}
                  />
                  <View style={{ maxWidth: 180 }}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.recentName,
                        { color: colors.foreground },
                      ]}
                    >
                      {item.destination.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.recentMeta,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      By {TRANSPORT_MODES[item.mode].label.toLowerCase()} ·{" "}
                      {item.radiusMinutes} min
                    </Text>
                  </View>
                </Pressable>
              )}
            />
          </View>
        ) : null}

        {/* Pinned places — only when not searching */}
        {results.length === 0 && query.length === 0 ? (
          <View style={styles.pinnedRow}>
            {preferences.pinnedPlaces.map((pin) => {
              const filled = pin.destination !== null;
              return (
                <Pressable
                  key={pin.id}
                  onPress={() => {
                    if (filled) onPickPinned(pin as { destination: NonNullable<typeof pin.destination> });
                    else onSavePinned(pin.id);
                  }}
                  onLongPress={() => {
                    if (filled) {
                      if (Platform.OS !== "web") {
                        Haptics.impactAsync(
                          Haptics.ImpactFeedbackStyle.Medium,
                        ).catch(() => {});
                      }
                      setPinnedPlace(pin.id, null);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.pinnedChip,
                    {
                      backgroundColor: colors.card,
                      borderColor: filled ? colors.primary : colors.border,
                      opacity: pressed ? 0.7 : 1,
                      borderRadius: colors.radius,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.pinnedIcon,
                      {
                        backgroundColor: filled
                          ? "rgba(167,139,250,0.15)"
                          : "rgba(255,255,255,0.05)",
                      },
                    ]}
                  >
                    <Feather
                      name={pin.icon}
                      size={16}
                      color={filled ? colors.primary : colors.mutedForeground}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.pinnedLabel,
                        { color: colors.foreground },
                      ]}
                    >
                      {pin.label}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.pinnedSub,
                        {
                          color: filled
                            ? colors.mutedForeground
                            : colors.mutedForeground,
                        },
                      ]}
                    >
                      {filled
                        ? pin.destination!.name
                        : selected
                          ? "Tap to save here"
                          : "Tap to set"}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>

      {/* Permission banner */}
      {needsPermission ? (
        <View
          style={[
            styles.permBanner,
            {
              bottom: bottomPad + 200,
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          <Ionicons name="location-outline" size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.permTitle, { color: colors.foreground }]}>
              Location needed
            </Text>
            <Text style={[styles.permBody, { color: colors.mutedForeground }]}>
              AlmostHere uses GPS only while an alarm is armed to wake you at the
              right spot.
            </Text>
          </View>
          <Pressable
            onPress={requestLocationPermission}
            style={[
              styles.permBtn,
              { backgroundColor: colors.primary, borderRadius: 999 },
            ]}
          >
            <Text style={[styles.permBtnText, { color: colors.primaryForeground }]}>
              Enable
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Bottom sheet */}
      <LinearGradient
        colors={["rgba(10,10,10,0)", "rgba(10,10,10,0.95)"]}
        style={[styles.bottomGradient, { height: bottomPad + 260 }]}
        pointerEvents="none"
      />

      <View style={[styles.sheet, { paddingBottom: bottomPad }]}>
        {selected ? (
          <View
            style={[
              styles.destCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <View style={styles.destRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.destLabel, { color: colors.mutedForeground }]}>
                  Destination
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.destName, { color: colors.foreground }]}
                >
                  {selected.name}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[styles.destAddr, { color: colors.mutedForeground }]}
                >
                  {selected.address}
                </Text>
              </View>
            </View>

            {/* Save as Home / Work shortcuts */}
            <View style={styles.saveRow}>
              {preferences.pinnedPlaces.map((pin) => {
                const alreadySaved =
                  pin.destination !== null &&
                  Math.abs(pin.destination.coords.latitude - selected.coords.latitude) < 1e-5 &&
                  Math.abs(pin.destination.coords.longitude - selected.coords.longitude) < 1e-5;
                return (
                  <Pressable
                    key={pin.id}
                    onPress={() => onSavePinned(pin.id)}
                    disabled={alreadySaved}
                    style={({ pressed }) => [
                      styles.saveBtn,
                      {
                        borderColor: alreadySaved ? colors.primary : colors.border,
                        backgroundColor: alreadySaved
                          ? "rgba(167,139,250,0.12)"
                          : "transparent",
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Feather
                      name={alreadySaved ? "check" : pin.icon}
                      size={14}
                      color={alreadySaved ? colors.primary : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.saveBtnText,
                        {
                          color: alreadySaved
                            ? colors.primary
                            : colors.mutedForeground,
                        },
                      ]}
                    >
                      {alreadySaved ? `Saved as ${pin.label}` : `Save as ${pin.label}`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Custom alarm label */}
            <Text style={[styles.radiusLabel, { color: colors.mutedForeground }]}>
              Wake-up message
            </Text>
            <TextInput
              value={label}
              onChangeText={setLabel}
              placeholder={`Wake up — ${selected.name} is next!`}
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.labelInput,
                {
                  color: colors.foreground,
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                },
              ]}
              maxLength={80}
            />

            {/* Arrive-by → leave-by helper */}
            <View style={styles.arriveRow}>
              <View style={{ flex: 1 }}>
                <Text
                  style={[styles.radiusLabel, { color: colors.mutedForeground, marginTop: 12 }]}
                >
                  Arrive by (optional)
                </Text>
                <TextInput
                  value={arriveBy}
                  onChangeText={setArriveBy}
                  placeholder="HH:MM"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numbers-and-punctuation"
                  style={[
                    styles.timeInput,
                    {
                      color: colors.foreground,
                      backgroundColor: colors.input,
                      borderColor: colors.border,
                      borderRadius: colors.radius,
                    },
                  ]}
                  maxLength={5}
                />
              </View>
              {leaveByMs !== null ? (
                <View style={styles.leaveByBox}>
                  <Text style={[styles.leaveByLabel, { color: colors.mutedForeground }]}>
                    Leave by
                  </Text>
                  <Text style={[styles.leaveByTime, { color: colors.primary }]}>
                    {formatClock(leaveByMs)}
                  </Text>
                  {leaveByMs < Date.now() ? (
                    <Text style={[styles.leaveByHint, { color: "#ff8a65" }]}>
                      Already past — leave now
                    </Text>
                  ) : null}
                </View>
              ) : arriveBy.length > 0 && arriveByMs === null ? (
                <View style={styles.leaveByBox}>
                  <Text
                    style={[styles.leaveByHint, { color: colors.mutedForeground }]}
                  >
                    Use HH:MM
                  </Text>
                </View>
              ) : null}
            </View>

            <Text style={[styles.radiusLabel, { color: colors.mutedForeground }]}>
              How are you traveling?
            </Text>
            <View style={styles.modeRow}>
              {TRANSPORT_MODE_ORDER.map((m) => {
                const info = TRANSPORT_MODES[m];
                const active = m === mode;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setMode(m)}
                    style={[
                      styles.modeChip,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active
                          ? "rgba(167,139,250,0.12)"
                          : "transparent",
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={MODE_ICON[m]}
                      size={20}
                      color={active ? colors.primary : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.modeChipText,
                        {
                          color: active ? colors.primary : colors.mutedForeground,
                        },
                      ]}
                    >
                      {info.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Nearest transit stop card — shown when a transit mode is active */}
            {(mode === "bus" || mode === "subway" || mode === "train") ? (
              nearestStopLoading ? (
                <View
                  style={[
                    styles.nearestStopCard,
                    { borderColor: colors.border },
                  ]}
                >
                  <ActivityIndicator size="small" color={colors.mutedForeground} />
                  <Text
                    style={[
                      styles.nearestStopText,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Finding nearest {mode === "bus" ? "bus stop" : "station"}…
                  </Text>
                </View>
              ) : nearestStop ? (
                <Pressable
                  onPress={() => {
                    const { latitude, longitude } = nearestStop.coords;
                    const url =
                      Platform.OS === "ios"
                        ? `http://maps.apple.com/?daddr=${latitude},${longitude}&dirflg=w`
                        : `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=walking`;
                    Linking.openURL(url).catch(() => {});
                  }}
                  style={({ pressed }) => [
                    styles.nearestStopCard,
                    {
                      borderColor: colors.primary,
                      backgroundColor: "rgba(167,139,250,0.08)",
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.tripIcon,
                      { backgroundColor: "rgba(167,139,250,0.12)" },
                    ]}
                  >
                    <Feather name="navigation" size={18} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.nearestStopLabel,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      Nearest{" "}
                      {mode === "bus"
                        ? "bus stop"
                        : mode === "subway"
                          ? "subway station"
                          : "train station"}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.nearestStopName,
                        { color: colors.foreground },
                      ]}
                    >
                      {nearestStop.name}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text
                      style={[
                        styles.nearestStopWalk,
                        { color: colors.primary },
                      ]}
                    >
                      {nearestStop.walkMinutes} min walk
                    </Text>
                    <Text
                      style={[
                        styles.nearestStopHint,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      Tap for directions
                    </Text>
                  </View>
                </Pressable>
              ) : currentLocation ? (
                <View
                  style={[
                    styles.nearestStopCard,
                    { borderColor: colors.border },
                  ]}
                >
                  <Feather
                    name="alert-circle"
                    size={14}
                    color={colors.mutedForeground}
                  />
                  <Text
                    style={[
                      styles.nearestStopText,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    No {mode === "bus" ? "bus stops" : "stations"} found nearby
                  </Text>
                </View>
              ) : null
            ) : null}

            <Pressable
              onPress={() => {
                const { latitude, longitude } = selected.coords;
                const travelMode =
                  mode === "walk"
                    ? "walking"
                    : mode === "car"
                      ? "driving"
                      : "transit";
                const url =
                  Platform.OS === "ios"
                    ? `http://maps.apple.com/?daddr=${latitude},${longitude}&dirflg=${
                        mode === "walk" ? "w" : mode === "car" ? "d" : "r"
                      }`
                    : `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=${travelMode}`;
                Linking.openURL(url).catch(() => {});
              }}
              style={({ pressed }) => [
                styles.tripSummary,
                {
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.tripIcon,
                  { backgroundColor: "rgba(167,139,250,0.12)" },
                ]}
              >
                <MaterialCommunityIcons
                  name={MODE_ICON[mode]}
                  size={22}
                  color={colors.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tripEta, { color: colors.foreground }]}>
                  {tripEtaSeconds !== null
                    ? formatEta(tripEtaSeconds)
                    : currentLocation
                      ? "—"
                      : "Need location"}
                </Text>
                <Text
                  style={[styles.tripMeta, { color: colors.mutedForeground }]}
                >
                  {tripRouteMeters !== null
                    ? `${formatDistance(tripRouteMeters)} by ${TRANSPORT_MODES[mode].label.toLowerCase()}`
                    : `Estimated by ${TRANSPORT_MODES[mode].label.toLowerCase()}`}
                </Text>
              </View>
              {tripDistanceMeters !== null ? (
                <View style={styles.tripCrow}>
                  <Feather
                    name="navigation-2"
                    size={12}
                    color={colors.mutedForeground}
                  />
                  <Text
                    style={[styles.tripCrowText, { color: colors.mutedForeground }]}
                  >
                    {formatDistance(tripDistanceMeters)} away
                  </Text>
                </View>
              ) : null}
              <Feather
                name="external-link"
                size={14}
                color={colors.mutedForeground}
                style={{ marginLeft: 8 }}
              />
            </Pressable>

            <Text style={[styles.radiusLabel, { color: colors.mutedForeground }]}>
              Wake me this many minutes early
            </Text>
            <View style={styles.radiusRow}>
              {RADIUS_PRESETS.map((p) => {
                const active = p.value === radiusMinutes;
                return (
                  <Pressable
                    key={p.value}
                    onPress={() => setRadiusMinutes(p.value)}
                    style={[
                      styles.radiusChip,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active
                          ? "rgba(167,139,250,0.12)"
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.radiusChipText,
                        {
                          color: active ? colors.primary : colors.mutedForeground,
                        },
                      ]}
                    >
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <PrimaryButton
              label={`Arm alarm · ${formatMinutes(radiusMinutes)} early`}
              onPress={onArm}
              icon={
                <Feather
                  name="bell"
                  size={20}
                  color={colors.primaryForeground}
                />
              }
              style={{ marginTop: 18 }}
              disabled={needsPermission}
            />
            {needsPermission ? (
              <Text
                style={[
                  styles.disabledHint,
                  { color: colors.mutedForeground },
                ]}
              >
                Enable location to arm this alarm.
              </Text>
            ) : null}
          </View>
        ) : (
          <View
            style={[
              styles.hint,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <Feather name="navigation" size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.hintTitle, { color: colors.foreground }]}>
                Pick where to wake up
              </Text>
              <Text style={[styles.hintBody, { color: colors.mutedForeground }]}>
                Search a stop, station, or address — or long-press anywhere on
                the map.
              </Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  bottomGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
  },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
  },
  logoDot: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  brand: {
    fontFamily: "Inter_700Bold",
    fontSize: 20,
    letterSpacing: -0.3,
    flex: 1,
  },
  settingsBtn: { padding: 4 },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    height: 52,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontFamily: "Inter_500Medium",
    fontSize: 16,
    paddingVertical: 0,
  },
  results: {
    marginTop: 8,
    borderWidth: 1,
    maxHeight: 280,
    overflow: "hidden",
  },
  resultItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  resultTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  resultAddr: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    marginTop: 2,
  },
  sheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
  },
  destCard: {
    borderWidth: 1,
    padding: 16,
  },
  destRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  destLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  destName: {
    fontFamily: "Inter_700Bold",
    fontSize: 18,
  },
  destAddr: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    marginTop: 2,
  },
  radiusLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginTop: 18,
    marginBottom: 8,
  },
  radiusRow: {
    flexDirection: "row",
    gap: 8,
  },
  recentSection: {
    marginTop: 12,
  },
  recentHeader: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  recentChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  recentName: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
  },
  recentMeta: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    marginTop: 1,
  },
  labelInput: {
    height: 42,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: "Inter_500Medium",
    fontSize: 14,
    marginTop: 6,
  },
  arriveRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 12,
  },
  timeInput: {
    height: 42,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: "Inter_600SemiBold",
    fontSize: 16,
    letterSpacing: 0.5,
    marginTop: 6,
  },
  leaveByBox: {
    paddingTop: 28,
    minWidth: 100,
    alignItems: "flex-end",
  },
  leaveByLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  leaveByTime: {
    fontFamily: "Inter_700Bold",
    fontSize: 18,
    marginTop: 2,
  },
  leaveByHint: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
    marginTop: 2,
  },
  pinnedRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  pinnedChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
  pinnedIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  pinnedLabel: {
    fontFamily: "Inter_700Bold",
    fontSize: 13,
  },
  pinnedSub: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    marginTop: 1,
  },
  saveRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
  },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
  },
  saveBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
  },
  modeRow: {
    flexDirection: "row",
    gap: 6,
  },
  modeChip: {
    flex: 1,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    gap: 2,
  },
  modeChipText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11,
  },
  tripSummary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    marginTop: 18,
    borderWidth: 1,
  },
  tripIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tripEta: {
    fontFamily: "Inter_700Bold",
    fontSize: 18,
    letterSpacing: -0.3,
  },
  tripMeta: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    marginTop: 2,
  },
  tripCrow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  tripCrowText: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
  },
  radiusChip: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
  },
  radiusChipText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
  },
  disabledHint: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    marginTop: 8,
    textAlign: "center",
  },
  hint: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    padding: 16,
    borderWidth: 1,
  },
  hintTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  hintBody: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    marginTop: 2,
  },
  permBanner: {
    position: "absolute",
    left: 16,
    right: 16,
    padding: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  permTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  permBody: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    marginTop: 2,
  },
  permBtn: {
    paddingHorizontal: 14,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  permBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
  },
  nearestStopCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  nearestStopLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  nearestStopName: {
    fontFamily: "Inter_700Bold",
    fontSize: 15,
    marginTop: 2,
  },
  nearestStopText: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
  },
  nearestStopWalk: {
    fontFamily: "Inter_700Bold",
    fontSize: 14,
  },
  nearestStopHint: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    marginTop: 2,
  },
});
