import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatTtl, fuseColor, fuseFraction } from "../format";
import { color, radius, type } from "../theme";

type Props = {
  startsAt: string;
  expiresAt: string;
};

export function FuseBar({ startsAt, expiresAt }: Props) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const fraction = fuseFraction(startsAt, expiresAt, now);
  const tint = fuseColor(expiresAt, now);
  const label = formatTtl(expiresAt, now);

  return (
    <View
      accessible
      accessibilityRole="timer"
      accessibilityLabel={`${label} remaining`}
      style={styles.wrap}
    >
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            { width: `${Math.round(fraction * 100)}%`, backgroundColor: tint },
          ]}
        />
      </View>
      <Text style={[styles.label, { color: tint }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  track: {
    height: 8,
    borderRadius: radius.fuse,
    backgroundColor: color.line,
    overflow: "hidden",
  },
  fill: {
    height: 8,
    borderRadius: radius.fuse,
  },
  label: {
    fontFamily: type.monoBold,
    fontSize: 13,
    letterSpacing: 0.4,
  },
});
