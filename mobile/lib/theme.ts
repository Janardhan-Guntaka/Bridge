export const color = {
  mist: "#D7E2DC",
  paper: "#F3F6F4",
  ink: "#1A1F2C",
  inkMuted: "#5B6573",
  flare: "#E23B2E",
  sodium: "#D4A017",
  radio: "#1F8A80",
  surface: "#FFFFFF",
  caution: "#B7791F",
  low: "#C53030",
  line: "#C5D0CB",
  invited: "#1F8A80",
} as const;

export const space = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radius = {
  card: 18,
  pill: 999,
  fuse: 3,
} as const;

export const type = {
  display: "Fraunces_700Bold",
  body: "AtkinsonHyperlegible_400Regular",
  bodyBold: "AtkinsonHyperlegible_700Bold",
  mono: "IBMPlexMono_500Medium",
  monoBold: "IBMPlexMono_700Bold",
} as const;

export const PING_CATEGORIES = [
  { id: "coffee", label: "Coffee", emoji: "☕" },
  { id: "study", label: "Study", emoji: "📚" },
  { id: "food", label: "Food", emoji: "🍜" },
  { id: "sports", label: "Sports", emoji: "🏀" },
  { id: "walk", label: "Walk", emoji: "🚶" },
  { id: "music", label: "Music", emoji: "🎧" },
  { id: "games", label: "Games", emoji: "🎮" },
  { id: "hang", label: "Hang", emoji: "🌙" },
] as const;

export const DURATIONS_MINUTES = [15, 30, 45, 60, 90, 120, 180, 240] as const;

export const INTERESTS = [
  "coffee",
  "study",
  "food",
  "sports",
  "walk",
  "music",
  "games",
  "hang",
  "art",
  "film",
] as const;
