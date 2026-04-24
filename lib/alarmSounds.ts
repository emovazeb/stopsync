import type { AlarmSoundId } from "@/contexts/AlarmContext";

export type AlarmSoundOption = {
  id: AlarmSoundId;
  label: string;
  description: string;
  icon: "bell" | "music" | "volume-2" | "upload";
  /** Bundled require() asset, or null for "custom". */
  asset: number | null;
};

export const ALARM_SOUNDS: AlarmSoundOption[] = [
  {
    id: "buzzer",
    label: "Loud buzzer",
    description: "Two-tone alert — won't let you sleep",
    icon: "volume-2",
    asset: require("@/assets/audio/alarm.wav"),
  },
  {
    id: "chime",
    label: "Gentle chime",
    description: "Soft ding-dong, easy wake",
    icon: "bell",
    asset: require("@/assets/audio/chime.wav"),
  },
  {
    id: "train",
    label: "Train announcement",
    description: "Three-tone station chime",
    icon: "music",
    asset: require("@/assets/audio/train.wav"),
  },
  {
    id: "custom",
    label: "Custom from phone",
    description: "Pick a sound file from your device",
    icon: "upload",
    asset: null,
  },
];

export function getAlarmSound(id: AlarmSoundId): AlarmSoundOption {
  return ALARM_SOUNDS.find((s) => s.id === id) ?? ALARM_SOUNDS[0];
}
