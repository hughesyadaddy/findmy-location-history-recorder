CATEGORY_LABELS: dict[str, str] = {
    "home": "Home",
    "work": "Work",
    "gym": "Gym",
    "church": "Church",
    "grocery": "Grocery",
    "restaurant": "Restaurant",
    "cafe": "Cafe",
    "bar": "Bar",
    "school": "School",
    "hospital": "Medical",
    "park": "Park",
    "shopping": "Shopping",
    "hotel": "Hotel",
    "transit": "Transit",
    "gas": "Gas",
    "office": "Office",
    "residential": "Residential",
    "place": "Place",
    "dining": "Restaurant",
    "other": "Place",
}


def label_for(category: str) -> str:
    return CATEGORY_LABELS.get(category, category.replace("_", " ").title())


def confidence_band(score: float) -> str:
    if score >= 0.8:
        return "high"
    if score >= 0.65:
        return "medium"
    return "low"