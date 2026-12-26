import type { LucideIcon } from "lucide-react";
import {
  Beer,
  Briefcase,
  Building2,
  Bus,
  Church,
  Coffee,
  Dumbbell,
  Fuel,
  GraduationCap,
  Home,
  Hospital,
  Hotel,
  MapPin,
  ShoppingBag,
  ShoppingCart,
  Trees,
  Utensils,
  Warehouse,
} from "lucide-react";
import type { PlaceCategory } from "@/types/contracts";

export type CategoryMeta = {
  value: PlaceCategory;
  label: string;
  Icon: LucideIcon;
};

export const PLACE_CATEGORY_META: readonly CategoryMeta[] = [
  { value: "home", label: "Home", Icon: Home },
  { value: "work", label: "Work", Icon: Briefcase },
  { value: "gym", label: "Gym", Icon: Dumbbell },
  { value: "church", label: "Church", Icon: Church },
  { value: "grocery", label: "Grocery", Icon: ShoppingCart },
  { value: "restaurant", label: "Restaurant", Icon: Utensils },
  { value: "cafe", label: "Cafe", Icon: Coffee },
  { value: "bar", label: "Bar", Icon: Beer },
  { value: "school", label: "School", Icon: GraduationCap },
  { value: "hospital", label: "Medical", Icon: Hospital },
  { value: "park", label: "Park", Icon: Trees },
  { value: "shopping", label: "Shopping", Icon: ShoppingBag },
  { value: "hotel", label: "Hotel", Icon: Hotel },
  { value: "transit", label: "Transit", Icon: Bus },
  { value: "gas", label: "Gas", Icon: Fuel },
  { value: "office", label: "Office", Icon: Building2 },
  { value: "residential", label: "Residential", Icon: Warehouse },
  { value: "place", label: "Place", Icon: MapPin },
] as const;

const byValue = new Map(PLACE_CATEGORY_META.map((m) => [m.value, m]));

export function categoryMetaFor(category: PlaceCategory): CategoryMeta {
  return byValue.get(category) ?? PLACE_CATEGORY_META[PLACE_CATEGORY_META.length - 1]!;
}

export function categoryLabelFor(category: PlaceCategory): string {
  return categoryMetaFor(category).label;
}

export const PLACE_CATEGORIES = PLACE_CATEGORY_META.map(({ value, label }) => ({
  value,
  label,
}));
const NAME_CATEGORY_PATTERNS: readonly [RegExp, PlaceCategory][] = [
  [/\bhome\b/i, "home"],
  [/\bwork\b/i, "work"],
  [/('s\s+(pad|place|apt|apartment|house|crib|spot)|\b(pad|apt|apartment|house|residence|condo)\b)/i, "residential"],
  [/\b(gym|fitness|equinox|crossfit|pilates|yoga|barry'?s|soulcycle|planet fitness)\b/i, "gym"],
  [/\b(cafe|coffee|bakery|starbucks|dunkin|espresso|tea)\b/i, "cafe"],
  [/\b(bar|pub|tavern|brewery|lounge|cocktail|club)\b/i, "bar"],
  [/\b(restaurant|pizza|sushi|burger|taco|deli|diner|bistro|grill|kitchen|steakhouse|ramen)\b/i, "restaurant"],
  [/\b(grocery|market|supermarket|trader joe|whole foods|wegmans|costco)\b/i, "grocery"],
  [/\b(park|garden|beach|trail)\b/i, "park"],
  [/\b(hotel|inn|resort|motel|marriott|hilton|hyatt)\b/i, "hotel"],
  [/\b(church|chapel|synagogue|mosque|temple|cathedral)\b/i, "church"],
  [/\b(school|college|university|campus|academy)\b/i, "school"],
  [/\b(hospital|clinic|medical|doctor|dentist|pharmacy|urgent care|er)\b/i, "hospital"],
  [/\b(office|hq|headquarters|studio)\b/i, "office"],
  [/\b(station|airport|terminal|subway|depot)\b/i, "transit"],
  [/\b(gas|shell|exxon|chevron|bp|mobil)\b/i, "gas"],
  [/\b(mall|shop|store|target|walmart|boutique)\b/i, "shopping"],
];

/**
 * Pick a sensible category when a user renames a stop so a custom personal label
 * (e.g. "Sergio's Pad") never inherits a bogus nearby auto-geocoded category like Medical.
 */
export function inferCategoryForPlaceName(
  name: string,
  existing?: { category?: PlaceCategory; source?: string } | null,
): PlaceCategory {
  const trimmed = name.trim();
  for (const [pattern, cat] of NAME_CATEGORY_PATTERNS) {
    if (pattern.test(trimmed)) return cat;
  }
  if (existing?.source === "override" && existing.category) {
    return existing.category;
  }
  return "place";
}
