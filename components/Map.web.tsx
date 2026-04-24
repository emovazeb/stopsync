import React, { forwardRef, useImperativeHandle } from "react";
import { StyleSheet, Text, View } from "react-native";

type Region = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

type MapViewProps = {
  style?: object;
  initialRegion?: Region;
  showsUserLocation?: boolean;
  showsMyLocationButton?: boolean;
  showsCompass?: boolean;
  userInterfaceStyle?: "light" | "dark";
  onLongPress?: (e: { nativeEvent: { coordinate: { latitude: number; longitude: number } } }) => void;
  children?: React.ReactNode;
};

type MapRef = {
  animateToRegion: (region: Region, duration?: number) => void;
  fitToCoordinates: (
    coords: Array<{ latitude: number; longitude: number }>,
    options?: object,
  ) => void;
};

const MapView = forwardRef<MapRef, MapViewProps>((props, ref) => {
  useImperativeHandle(ref, () => ({
    animateToRegion: () => {},
    fitToCoordinates: () => {},
  }));

  return (
    <View style={[styles.container, props.style]}>
      <View style={styles.grid} pointerEvents="none" />
      <View style={styles.center}>
        <Text style={styles.title}>Map preview</Text>
        <Text style={styles.sub}>
          The live map and GPS tracking are only available on iOS and Android.
        </Text>
        <Text style={styles.sub}>
          Open this project in Expo Go on your phone to try it.
        </Text>
      </View>
      {props.children}
    </View>
  );
});
MapView.displayName = "MapView";

export function Marker(_props: object) {
  return null;
}

export function Circle(_props: object) {
  return null;
}

export function Polyline(_props: object) {
  return null;
}

export { MapView };
export default MapView;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0f1511",
    alignItems: "center",
    justifyContent: "flex-start",
    paddingTop: 320,
  },
  grid: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#0a0a0a",
    opacity: 0.85,
  },
  center: {
    alignItems: "center",
    paddingHorizontal: 24,
    gap: 6,
  },
  title: {
    color: "#a78bfa",
    fontFamily: "Inter_700Bold",
    fontSize: 20,
    marginBottom: 4,
  },
  sub: {
    color: "#8a8a8a",
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    textAlign: "center",
  },
});
