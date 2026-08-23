import { useCallback, useState } from "react";
import { fetchFeed } from "./bridge-api";
import { getDeviceCoords } from "./location";
import type { RankedEvent } from "./types";

type FeedState =
  | { status: "loading" }
  | { status: "location-denied"; message: string }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "ready"; events: RankedEvent[]; cached: boolean };

export function useFeed(accessToken: string | null, category?: string | null) {
  const [state, setState] = useState<FeedState>({ status: "loading" });

  const reload = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const coords = await getDeviceCoords();
      const response = await fetchFeed(
        {
          lat: coords.lat,
          lng: coords.lng,
          radius_km: 25,
          category: category ?? null,
        },
        accessToken
      );
      if (response.events.length === 0) {
        setState({ status: "empty" });
        return;
      }
      setState({
        status: "ready",
        events: response.events,
        cached: response.cached,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not load the feed.";
      if (message.toLowerCase().includes("location")) {
        setState({ status: "location-denied", message });
        return;
      }
      setState({ status: "error", message });
    }
  }, [accessToken, category]);

  return { state, reload };
}
