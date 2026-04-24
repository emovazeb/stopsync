import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useKeepAwake } from "expo-keep-awake";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useEffect, useMemo, useRef } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import MapView, { Circle, Marker, Polyline } from "@/components/Map";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "@/components/PrimaryButton";
import {
  radiusMinutesToMeters,
  TRANSPORT_MODES,
  useAlarm,
  type TransportMode,
} from "@/contexts/AlarmContext";
import { useColors } from "@/hooks/useColors";
import { formatDistance, formatEta } from "@/lib/distance";

const MODE_ICON: Record<TransportMode, React.ComponentProps<typeof MaterialCommunityIcons>["name"]> = {
  walk: "walk",
  bus: "bus",
  subway: "subway-variant",
  train: "train",
  car: "car",
};

export default function ActiveScreen() {
  useKeepAwake();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const webInsets = Platform.OS === "web";

  const {
    state,
    currentLocation,
    distanceMeters,
    speedMps,
    disarmAlarm,
    pushBackAlarm,
  } = useAlarm();

  const mapRef = useRef<MapView>(null);

  // Bounce back home if nothing is armed (e.g. user disarmed).
  useEffect(() => {
    if (state.kind === "idle") {
      router.replace("/");
    } else if (state.kind === "triggered") {
      router.replace("/alarm");
    }
  }, [state.kind]);

  const dest = state.kind === "armed" ? state.config.destination : null;
  const baseMinutes =
    state.kind === "armed" ? state.config.radiusMinutes : 0;
  const snoozeMinutes =
    state.kind === "armed" ? state.config.snoozeMinutes ?? 0 : 0;
  const radiusMinutes = baseMinutes + snoozeMinutes;
  const mode: TransportMode =
    state.kind === "armed" ? state.config.mode : "train";
  // Live trigger radius in meters, expanded by current speed (with mode floor).
  const radiusMeters = useMemo(
    () => radiusMinutesToMeters(radiusMinutes, speedMps, mode),
    [radiusMinutes, speedMps, mode],
  );

  // Fit map to current + destination.
  useEffect(() => {
    if (!mapRef.current || !dest || !currentLocation) return;
    mapRef.current.fitToCoordinates(
      [currentLocation, dest.coords],
      {
        edgePadding: { top: 140, right: 60, bottom: 340, left: 60 },
        animated: true,
      },
    );
  }, [dest?.coords.latitude, dest?.coords.longitude, currentLocation?.latitude, currentLocation?.longitude]);

  const initialRegion = useMemo(() => {
    if (currentLocation && dest) {
      return {
        latitude: (currentLocation.latitude + dest.coords.latitude) / 2,
        longitude: (currentLocation.longitude + dest.coords.longitude) / 2,
        latitudeDelta: Math.max(
          Math.abs(currentLocation.latitude - dest.coords.latitude) * 2.2,
          0.02,
        ),
        longitudeDelta: Math.max(
          Math.abs(currentLocation.longitude - dest.coords.longitude) * 2.2,
          0.02,
        ),
      };
    }
    if (dest) {
      return {
        ...dest.coords,
        latitudeDelta: 0.05,
        longitudeDelta: 0.05,
      };
    }
    return null;
  }, [currentLocation, dest]);

  if (!dest || !initialRegion) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  // Use measured speed when moving; fall back to the chosen mode's typical
  // speed and route factor so the ETA is meaningful even when stopped.
  const modeInfo = TRANSPORT_MODES[mode];
  const etaSeconds =
    distanceMeters !== null
      ? speedMps && speedMps > 1
        ? distanceMeters / speedMps
        : (distanceMeters * modeInfo.routeFactor) / modeInfo.speedMps
      : null;

  const speedKmh = speedMps ? Math.max(0, speedMps * 3.6) : 0;
  const movement =
    speedKmh < 2 ? "Stopped" : speedKmh < 8 ? "Walking" : speedKmh < 25 ? "Riding" : "Driving";

  const distanceLabel =
    distanceMeters !== null ? formatDistance(distanceMeters) : "—";

  const withinRadius =
    distanceMeters !== null && distanceMeters <= radiusMeters;

  const topPad = (webInsets ? 67 : insets.top) + 8;
  const bottomPad = (webInsets ? 34 : insets.bottom) + 16;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        showsUserLocation
        userInterfaceStyle="dark"
        showsMyLocationButton={false}
        showsCompass={false}
      >
        <Marker coordinate={dest.coords} pinColor={colors.primary} />
        <Circle
          center={dest.coords}
          radius={radiusMeters}
          strokeColor={colors.primary}
          fillColor="rgba(167,139,250,0.18)"
          strokeWidth={2}
        />
        {currentLocation ? (
          <Polyline
            coordinates={[currentLocation, dest.coords]}
            strokeColor="rgba(167,139,250,0.55)"
            strokeWidth={3}
            lineDashPattern={[8, 8]}
          />
        ) : null}
      </MapView>

      <LinearGradient
        colors={["rgba(10,10,10,0.95)", "rgba(10,10,10,0)"]}
        style={[styles.topGradient, { height: topPad + 170 }]}
        pointerEvents="none"
      />

      {/* Header with status */}
      <View style={[styles.header, { paddingTop: topPad }]}>
        <View
          style={[
            styles.statusPill,
            {
              backgroundColor: "rgba(167,139,250,0.15)",
              borderColor: colors.primary,
            },
          ]}
        >
          <View style={[styles.pulse, { backgroundColor: colors.primary }]} />
          <MaterialCommunityIcons
            name={MODE_ICON[mode]}
            size={14}
            color={colors.primary}
          />
          <Text style={[styles.statusText, { color: colors.primary }]}>
            Armed · By {modeInfo.label.toLowerCase()}
          </Text>
        </View>

        <Text
          numberOfLines={1}
          style={[styles.destName, { color: colors.foreground }]}
        >
          {dest.name}
        </Text>
        <Text
          numberOfLines={1}
          style={[styles.destAddr, { color: colors.mutedForeground }]}
        >
          {dest.address}
        </Text>
      </View>

      <LinearGradient
        colors={["rgba(10,10,10,0)", "rgba(10,10,10,0.95)"]}
        style={[styles.bottomGradient, { height: bottomPad + 340 }]}
        pointerEvents="none"
      />

      <View style={[styles.sheet, { paddingBottom: bottomPad }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          {/* Big distance number */}
          <View style={styles.bigRow}>
            <Text style={[styles.bigDistance, { color: colors.foreground }]}>
              {distanceLabel}
            </Text>
            <Text style={[styles.bigLabel, { color: colors.mutedForeground }]}>
              to {dest.name.length > 22 ? "destination" : dest.name}
            </Text>
          </View>

          <View
            style={[
              styles.statsRow,
              { borderTopColor: colors.border, borderBottomColor: colors.border },
            ]}
          >
            <Stat
              label="ETA"
              value={formatEta(etaSeconds ?? NaN)}
              icon="clock"
            />
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <Stat
              label={movement}
              value={`${speedKmh.toFixed(0)} km/h`}
              icon="activity"
            />
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <Stat
              label="Wake-up"
              value={`${radiusMinutes} min`}
              icon="target"
            />
          </View>

          {state.kind === "armed" && state.config.label ? (
            <View
              style={[
                styles.labelBanner,
                {
                  borderColor: colors.border,
                  borderRadius: 12,
                },
              ]}
            >
              <Feather name="message-circle" size={14} color={colors.primary} />
              <Text
                numberOfLines={2}
                style={[styles.labelBannerText, { color: colors.foreground }]}
              >
                {state.config.label}
              </Text>
            </View>
          ) : null}

          {withinRadius ? (
            <View
              style={[
                styles.readyBanner,
                { backgroundColor: "rgba(167,139,250,0.15)" },
              ]}
            >
              <Ionicons name="notifications" size={18} color={colors.primary} />
              <Text style={[styles.readyText, { color: colors.primary }]}>
                You&apos;re close — waking you now
              </Text>
            </View>
          ) : null}

          {/* Push-back row — manual delay if your train is late */}
          <View style={styles.pushRow}>
            <Pressable
              onPress={() => pushBackAlarm(5)}
              style={({ pressed }) => [
                styles.pushBtn,
                {
                  borderColor: colors.border,
                  backgroundColor: colors.secondary,
                  opacity: pressed ? 0.75 : 1,
                  borderRadius: colors.radius,
                },
              ]}
            >
              <Feather name="clock" size={14} color={colors.primary} />
              <Text style={[styles.pushBtnText, { color: colors.foreground }]}>
                Push back 5 min
              </Text>
            </Pressable>
            {snoozeMinutes > 0 ? (
              <Text style={[styles.pushHint, { color: colors.mutedForeground }]}>
                +{snoozeMinutes} min added
              </Text>
            ) : null}
          </View>

          <PrimaryButton
            label="Cancel alarm"
            variant="destructive"
            icon={<Feather name="x" size={20} color={colors.destructiveForeground} />}
            onPress={async () => {
              await disarmAlarm();
              router.replace("/");
            }}
            style={{ marginTop: 14 }}
          />
        </View>

        <Text style={[styles.tip, { color: colors.mutedForeground }]}>
          Keep AlmostHere open. The screen will stay awake while your alarm is
          armed.
        </Text>
      </View>
    </View>
  );
}

function Stat({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ComponentProps<typeof Feather>["name"];
}) {
  const colors = useColors();
  return (
    <View style={styles.stat}>
      <Feather name={icon} size={14} color={colors.mutedForeground} />
      <Text style={[styles.statValue, { color: colors.foreground }]}>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
        {label}
      </Text>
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
  statusPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 12,
  },
  pulse: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  statusText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    letterSpacing: 0.2,
  },
  destName: {
    fontFamily: "Inter_700Bold",
    fontSize: 22,
    letterSpacing: -0.3,
  },
  destAddr: {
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
  card: {
    borderWidth: 1,
    padding: 18,
  },
  bigRow: {
    alignItems: "center",
    marginBottom: 14,
  },
  bigDistance: {
    fontFamily: "Inter_700Bold",
    fontSize: 56,
    lineHeight: 60,
    letterSpacing: -2,
  },
  bigLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    marginTop: 2,
  },
  statsRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 14,
  },
  stat: {
    flex: 1,
    alignItems: "center",
    gap: 4,
  },
  statValue: {
    fontFamily: "Inter_700Bold",
    fontSize: 16,
  },
  statLabel: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  divider: {
    width: 1,
    marginVertical: 4,
  },
  readyBanner: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
  },
  readyText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  labelBanner: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderWidth: 1,
  },
  labelBannerText: {
    flex: 1,
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  pushRow: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  pushBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
  },
  pushBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
  },
  pushHint: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
  },
  tip: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    textAlign: "center",
    marginTop: 12,
    paddingHorizontal: 12,
  },
});
