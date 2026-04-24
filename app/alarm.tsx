import { Feather } from "@expo/vector-icons";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { router } from "expo-router";
import React, { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAlarm } from "@/contexts/AlarmContext";
import { useColors } from "@/hooks/useColors";
import { getAlarmSound } from "@/lib/alarmSounds";

const VIBRATION_PATTERN = Platform.OS === "android"
  ? [0, 800, 400, 800, 400, 800, 400]
  : [0, 800, 400, 800];

export default function AlarmScreen() {
  useKeepAwake();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const webInsets = Platform.OS === "web";

  const { state, preferences, acknowledgeTrigger } = useAlarm();

  const flash = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  const soundOption = getAlarmSound(preferences.alarmSoundId);
  const audioSource =
    soundOption.id === "custom" && preferences.customSoundUri
      ? { uri: preferences.customSoundUri }
      : (soundOption.asset ?? require("@/assets/audio/alarm.wav"));
  const player = useAudioPlayer(audioSource);

  // Start alarm: loud sound (bypassing silent), vibration loop + flashing + pulse.
  useEffect(() => {
    if (state.kind !== "triggered") return;

    let cancelled = false;
    if (Platform.OS !== "web") {
      setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        interruptionMode: "doNotMix",
      })
        .catch(() => {})
        .finally(() => {
          if (cancelled) return;
          try {
            player.loop = true;
            player.volume = 1;
            player.seekTo(0);
            player.play();
          } catch {}
        });
    } else {
      try {
        player.loop = true;
        player.volume = 1;
        player.play();
      } catch {}
    }

    if (preferences.vibrationEnabled && Platform.OS !== "web") {
      Vibration.vibrate(VIBRATION_PATTERN, true);
    }

    const hapticInterval = Platform.OS !== "web"
      ? setInterval(() => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
            () => {},
          );
        }, 1200)
      : null;

    const flashLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(flash, {
          toValue: 1,
          duration: 160,
          easing: Easing.linear,
          useNativeDriver: false,
        }),
        Animated.timing(flash, {
          toValue: 0,
          duration: 160,
          easing: Easing.linear,
          useNativeDriver: false,
        }),
      ]),
    );
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );

    flashLoop.start();
    pulseLoop.start();

    return () => {
      cancelled = true;
      Vibration.cancel();
      if (hapticInterval) clearInterval(hapticInterval);
      flashLoop.stop();
      pulseLoop.stop();
      try {
        player.pause();
      } catch {}
    };
  }, [state.kind, preferences.vibrationEnabled, flash, pulse, player]);

  useEffect(() => {
    if (state.kind === "idle") {
      router.replace("/");
    }
  }, [state.kind]);

  if (state.kind !== "triggered") {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  const destination = state.config.destination;

  const bgColor = flash.interpolate({
    inputRange: [0, 1],
    outputRange: [colors.background, colors.primary],
  });

  const pulseScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.18],
  });

  const pulseOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0],
  });

  const topPad = (webInsets ? 67 : insets.top) + 24;
  const bottomPad = (webInsets ? 34 : insets.bottom) + 24;

  const stop = async () => {
    Vibration.cancel();
    try {
      player.pause();
    } catch {}
    await acknowledgeTrigger();
    router.replace("/");
  };

  return (
    <Animated.View style={[styles.container, { backgroundColor: bgColor }]}>
      <View style={[styles.inner, { paddingTop: topPad, paddingBottom: bottomPad }]}>
        <View style={styles.center}>
          <View style={styles.iconWrap}>
            <Animated.View
              style={[
                styles.pulseRing,
                {
                  borderColor: colors.primary,
                  opacity: pulseOpacity,
                  transform: [{ scale: pulseScale }],
                },
              ]}
            />
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: colors.primary },
              ]}
            >
              <Feather
                name="bell"
                size={56}
                color={colors.primaryForeground}
              />
            </View>
          </View>

          <Text style={[styles.kicker, { color: colors.primary }]}>
            You&apos;re here
          </Text>
          <Text style={[styles.title, { color: colors.foreground }]}>
            Wake up
          </Text>
          {state.config.label ? (
            <Text
              numberOfLines={3}
              style={[styles.customLabel, { color: colors.primary }]}
            >
              {state.config.label}
            </Text>
          ) : null}
          <Text
            numberOfLines={2}
            style={[styles.destination, { color: colors.foreground }]}
          >
            {destination.name}
          </Text>
          <Text
            numberOfLines={2}
            style={[styles.address, { color: colors.mutedForeground }]}
          >
            {destination.address}
          </Text>
        </View>

        <Pressable
          onPress={stop}
          style={({ pressed }) => [
            styles.stopBtn,
            {
              backgroundColor: colors.foreground,
              borderRadius: colors.radius + 4,
              opacity: pressed ? 0.9 : 1,
              transform: [{ scale: pressed ? 0.98 : 1 }],
            },
          ]}
        >
          <Feather name="check" size={28} color={colors.background} />
          <Text style={[styles.stopText, { color: colors.background }]}>
            I&apos;m awake — stop alarm
          </Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: "space-between",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  iconWrap: {
    width: 160,
    height: 160,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 32,
  },
  pulseRing: {
    position: "absolute",
    width: 160,
    height: 160,
    borderRadius: 999,
    borderWidth: 3,
  },
  iconCircle: {
    width: 140,
    height: 140,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  kicker: {
    fontFamily: "Inter_700Bold",
    fontSize: 13,
    letterSpacing: 3,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  title: {
    fontFamily: "Inter_700Bold",
    fontSize: 88,
    letterSpacing: -3,
    lineHeight: 92,
    marginBottom: 16,
    textTransform: "uppercase",
  },
  customLabel: {
    fontFamily: "Inter_700Bold",
    fontSize: 20,
    textAlign: "center",
    paddingHorizontal: 16,
    marginBottom: 12,
    marginTop: -4,
  },
  destination: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 22,
    textAlign: "center",
    paddingHorizontal: 16,
  },
  address: {
    fontFamily: "Inter_400Regular",
    fontSize: 14,
    textAlign: "center",
    marginTop: 6,
    paddingHorizontal: 24,
  },
  stopBtn: {
    height: 84,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 12,
  },
  stopText: {
    fontFamily: "Inter_700Bold",
    fontSize: 20,
    letterSpacing: -0.3,
  },
});
