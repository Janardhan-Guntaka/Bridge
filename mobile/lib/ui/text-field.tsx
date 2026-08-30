import { StyleSheet, Text, TextInput, View } from "react-native";
import { color, space, type } from "../theme";

type Props = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  autoCapitalize?: "none" | "sentences" | "words";
  keyboardType?: "default" | "email-address" | "phone-pad" | "number-pad";
  editable?: boolean;
  multiline?: boolean;
};

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  autoCapitalize = "sentences",
  keyboardType = "default",
  editable = true,
  multiline,
}: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={color.inkMuted}
        secureTextEntry={secureTextEntry}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        keyboardType={keyboardType}
        editable={editable}
        multiline={multiline}
        accessibilityLabel={label}
        style={[styles.input, multiline && styles.multiline]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: {
    fontFamily: type.bodyBold,
    color: color.ink,
    fontSize: 14,
  },
  input: {
    minHeight: 52,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.surface,
    borderRadius: 14,
    paddingHorizontal: space.md,
    fontFamily: type.body,
    fontSize: 17,
    color: color.ink,
  },
  multiline: {
    minHeight: 96,
    paddingTop: 12,
    textAlignVertical: "top",
  },
});
