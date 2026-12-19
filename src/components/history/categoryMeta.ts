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