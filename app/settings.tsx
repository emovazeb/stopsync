import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { router } from "expo-router";
import React from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  TRANSPORT_MODE_ORDER,
  TRANSPORT_MODES,
  useAlarm,
  type TransportMode,
} from "@/contexts/AlarmContext";
import { useColors } from "@/hooks/useColors";
import { ALARM_SOUNDS } from "@/lib/alarmSounds";

const RADIUS_OPTIONS = [
  { label: "Snug · 1 minute", value: 1 },
  { label: "Balanced · 2 minutes", value: 2 },
  { label: "Early · 5 minutes", value: 5 },
  { label: "Super early · 10 minutes", value: 10 },
];

const MODE_ICON: Record<TransportMode, React.ComponentProps<typeof MaterialCommunityIcons>["name"]> = {
  walk: "walk",
  bus: "bus",
  subway: "subway-variant",
  train: "train",
  car: "car",
};

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const webInsets = Platform.OS === "web";
  const { preferences, updatePreferences, locationPermission } = useAlarm();

  const topPad = (webInsets ? 67 : insets.top) + 8;
  const bottomPad = (webInsets ? 34 : insets.bottom) + 24;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad }]}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={styles.backBtn}
        >
          <Feather name="chevron-down" size={26} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Settings</Text>
        <View style={{ width: 26 }} />
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: bottomPad,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          Default travel mode
        </Text>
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
          {TRANSPORT_MODE_ORDER.map((m, i) => {
            const info = TRANSPORT_MODES[m];
            const active = m === preferences.defaultMode;
            return (
              <Pressable
                key={m}
                onPress={() => updatePreferences({ defaultMode: m })}
                style={({ pressed }) => [
                  styles.row,
                  i !== TRANSPORT_MODE_ORDER.length - 1 && {
                    borderBottomColor: colors.border,
                    borderBottomWidth: 1,
                  },
                  pressed && { backgroundColor: colors.secondary },
                ]}
              >
                <MaterialCommunityIcons
                  name={MODE_ICON[m]}
                  size={22}
                  color={active ? colors.primary : colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.rowLabel,
                    { color: colors.foreground, flex: 1 },
                  ]}
                >
                  {info.label}
                </Text>
                {active ? (
                  <Feather name="check" size={20} color={colors.primary} />
                ) : (
                  <View style={{ width: 20 }} />
                )}
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          Default wake-up time
        </Text>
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
          {RADIUS_OPTIONS.map((opt, i) => {
            const active = opt.value === preferences.defaultRadiusMinutes;
            return (
              <Pressable
                key={opt.value}
                onPress={() =>
                  updatePreferences({ defaultRadiusMinutes: opt.value })
                }
                style={({ pressed }) => [
                  styles.row,
                  i !== RADIUS_OPTIONS.length - 1 && {
                    borderBottomColor: colors.border,
                    borderBottomWidth: 1,
                  },
                  pressed && { backgroundColor: colors.secondary },
                ]}
              >
                <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                  {opt.label}
                </Text>
                {active ? (
                  <Feather name="check" size={20} color={colors.primary} />
                ) : (
                  <View style={{ width: 20 }} />
                )}
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          Alarm
        </Text>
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
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                Vibration
              </Text>
              <Text style={[styles.rowSub, { color: colors.mutedForeground }]}>
                Strong vibration pattern when you arrive
              </Text>
            </View>
            <Switch
              value={preferences.vibrationEnabled}
              onValueChange={(v) => updatePreferences({ vibrationEnabled: v })}
              trackColor={{ false: colors.secondary, true: colors.primary }}
              thumbColor="#ffffff"
            />
          </View>
        </View>

        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          Alarm sound
        </Text>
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
          {ALARM_SOUNDS.map((sound, i) => {
            const active = sound.id === preferences.alarmSoundId;
            const isCustom = sound.id === "custom";
            return (
              <Pressable
                key={sound.id}
                onPress={async () => {
                  if (!isCustom) {
                    updatePreferences({ alarmSoundId: sound.id });
                    return;
                  }
                  try {
                    const result = await DocumentPicker.getDocumentAsync({
                      type: "audio/*",
                      copyToCacheDirectory: true,
                      multiple: false,
                    });
                    if (result.canceled || !result.assets?.[0]) return;
                    updatePreferences({
                      alarmSoundId: "custom",
                      customSoundUri: result.assets[0].uri,
                    });
                  } catch (e) {
                    Alert.alert(
                      "Couldn't pick file",
                      "Please try a different audio file.",
                    );
                  }
                }}
                style={({ pressed }) => [
                  styles.row,
                  i !== ALARM_SOUNDS.length - 1 && {
                    borderBottomColor: colors.border,
                    borderBottomWidth: 1,
                  },
                  pressed && { backgroundColor: colors.secondary },
                ]}
              >
                <Feather
                  name={sound.icon}
                  size={20}
                  color={active ? colors.primary : colors.mutedForeground}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                    {sound.label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowSub, { color: colors.mutedForeground }]}
                  >
                    {isCustom && preferences.customSoundUri
                      ? decodeURIComponent(
                          preferences.customSoundUri.split("/").pop() ?? "",
                        ) || sound.description
                      : sound.description}
                  </Text>
                </View>
                {active ? (
                  <Feather name="check" size={20} color={colors.primary} />
                ) : (
                  <View style={{ width: 20 }} />
                )}
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          Location
        </Text>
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
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                Permission
              </Text>
              <Text style={[styles.rowSub, { color: colors.mutedForeground }]}>
                AlmostHere only tracks your location while an alarm is armed.
              </Text>
            </View>
            <View
              style={[
                styles.badge,
                {
                  backgroundColor:
                    locationPermission === "granted"
                      ? "rgba(167,139,250,0.15)"
                      : "rgba(255,59,48,0.12)",
                },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  {
                    color:
                      locationPermission === "granted"
                        ? colors.primary
                        : colors.destructive,
                  },
                ]}
              >
                {locationPermission === "granted" ? "Granted" : "Needed"}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.footerTitle, { color: colors.foreground }]}>
            AlmostHere
          </Text>
          <Text style={[styles.footerBody, { color: colors.mutedForeground }]}>
            Never miss your stop. Set a destination, get on with your trip, and
            we&apos;ll wake you when you&apos;re close.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  backBtn: { padding: 4 },
  title: {
    flex: 1,
    textAlign: "center",
    fontFamily: "Inter_700Bold",
    fontSize: 18,
  },
  sectionLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginTop: 18,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  card: {
    borderWidth: 1,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  rowSub: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    marginTop: 2,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
  },
  footer: {
    marginTop: 32,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  footerTitle: {
    fontFamily: "Inter_700Bold",
    fontSize: 15,
    marginBottom: 4,
  },
  footerBody: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
});
