/** Allowed values for catalog records. They mirror the CHECK constraints in the database schema. Pure data: safe in forms and tests. */
export const HOTEL_CATEGORIES = ["luxury", "resort", "standard", "guest_house", "budget"] as const;
export const VEHICLE_TYPES = ["sedan", "suv", "prado", "land_cruiser", "hiace", "coaster", "grand_cabin", "jeep_4x4", "other"] as const;
export const PRICING_MODELS = ["per_day", "per_trip", "per_km", "custom_quote"] as const;
export const SERVICE_CATEGORIES = ["breakfast", "lunch", "dinner", "guide", "sightseeing", "adventure", "airport_transfer", "bonfire", "other"] as const;
export const SERVICE_UNITS = ["per_person", "per_day", "per_trip", "per_unit"] as const;
