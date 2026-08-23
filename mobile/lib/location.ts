import * as Location from "expo-location";

export type Coords = { lat: number; lng: number };

export async function getDeviceCoords(): Promise<Coords> {
  const current = await Location.getForegroundPermissionsAsync();
  let status = current.status;

  if (status !== "granted") {
    const requested = await Location.requestForegroundPermissionsAsync();
    status = requested.status;
  }

  if (status !== "granted") {
    throw new Error("Location permission is required to find nearby Pings.");
  }

  const position = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });

  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
  };
}
