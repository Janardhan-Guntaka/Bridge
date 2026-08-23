import { Pressable, StyleSheet, Text } from "react-native";
import { color, type } from "../theme";

type Props = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: "primary" | "ghost" | "danger";
  accessibilityHint?: string;
};

export function Button({
  label,
  onPress,
  disabled,
  variant = "primary",
  accessibilityHint,
}: Props) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.base,
        variant === "ghost" && styles.ghost,
        variant === "danger" && styles.danger,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.label,
          variant === "ghost" && styles.ghostLabel,
          variant === "danger" && styles.dangerLabel,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: color.ink,
    minHeight: 52,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  ghost: {
    backgroundColor: "transparent",
    borderWidth: 1.5,
    borderColor: color.ink,
  },
  danger: { backgroundColor: color.flare },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.85 },
  label: {
    fontFamily: type.bodyBold,
    color: color.paper,
    fontSize: 17,
  },
  ghostLabel: { color: color.ink },
  dangerLabel: { color: color.paper },
});
