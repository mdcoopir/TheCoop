export const MAX_VACATION_EXPERIENCES = 7;

export function calculateAgeFromBirthDate(
  birthDate: string | Date | null | undefined,
  now = new Date()
): number | null {
  if (!birthDate) return null;
  let year: number;
  let month: number;
  let day: number;

  if (birthDate instanceof Date) {
    if (Number.isNaN(birthDate.getTime())) return null;
    year = birthDate.getUTCFullYear();
    month = birthDate.getUTCMonth() + 1;
    day = birthDate.getUTCDate();
  } else {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate.trim());
    if (!match) return null;
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
  }

  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  const nowDay = now.getUTCDate();

  let age = nowYear - year;
  if (nowMonth < month || (nowMonth === month && nowDay < day)) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

export type ExperienceCategory =
  | "Coastal & Water"
  | "Mountains & Outdoors"
  | "Culture & Entertainment"
  | "Relaxation & Lifestyle";

export type UsRegion =
  | "NORTHEAST"
  | "MIDWEST"
  | "SOUTH"
  | "SOUTHWEST"
  | "MOUNTAIN_WEST"
  | "WEST_COAST"
  | "NON_CONTIGUOUS";

export type AgeBracket = "young_adult" | "prime_adult" | "midlife" | "senior";

export interface VacationExperienceDefinition {
  slug: string;
  name: string;
  tagline: string;
  category: ExperienceCategory;
  imageUrl: string;
  primaryStates: string[];
  cityKeywords: string[];
  propertyTypeHints: string[];
  amenityHints: string[];
  ageWeights: Record<AgeBracket, number>;
  homeRegionWeights: Record<UsRegion, number>;
}

export interface PublicVacationExperience {
  slug: string;
  name: string;
  tagline: string;
  category: ExperienceCategory;
  imageUrl: string;
}

export interface SuggestedPropertyExperience {
  slug: string;
  name: string;
  category: ExperienceCategory;
  reason: string;
  score: number;
}

export interface RecommendedUserExperiences {
  slugs: string[];
  experiences: PublicVacationExperience[];
  source: "AGE_AND_LOCATION" | "AGE_ONLY" | "LOCATION_ONLY" | "NATIONAL_DEFAULT";
  summary: string;
  ageBracket: AgeBracket | null;
  homeRegion: UsRegion | null;
}

/**
 * United States National Catalog of Vacation Experiences (29 distinct experiences).
 */
export const US_VACATION_EXPERIENCES: readonly VacationExperienceDefinition[] = [
  {
    slug: "beachfront-coastal",
    name: "Beachfront & Coastal Escapes",
    tagline: "Sun-soaked Atlantic, Gulf, and Pacific oceanfront retreats.",
    category: "Coastal & Water",
    imageUrl:
      "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["FL", "CA", "HI", "SC", "NC", "AL", "TX", "NJ", "DE", "MD", "VA", "GA", "MS", "RI", "MA"],
    cityKeywords: ["miami", "destin", "malibu", "san diego", "myrtle beach", "outer banks", "hilton head", "gulf shores", "key west", "santa barbara", "virginia beach", "cape may", "galveston", "clearwater", "sarasota", "naples", "panama city"],
    propertyTypeHints: ["villa", "condo", "entire_home"],
    amenityHints: ["pool", "ac"],
    ageWeights: { young_adult: 9, prime_adult: 9, midlife: 8, senior: 9 },
    homeRegionWeights: { NORTHEAST: 10, MIDWEST: 10, SOUTH: 8, SOUTHWEST: 8, MOUNTAIN_WEST: 9, WEST_COAST: 7, NON_CONTIGUOUS: 6 },
  },
  {
    slug: "mountain-cabins",
    name: "Mountain Cabins & Alpine Pines",
    tagline: "Cozy timber cabins surrounded by evergreens and crisp mountain air.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["CO", "AZ", "MT", "WY", "ID", "UT", "TN", "NC", "CA", "WA", "OR", "VT", "NH", "ME", "WV", "NM"],
    cityKeywords: ["flagstaff", "big bear", "gatlinburg", "pigeon forge", "bozeman", "jackson", "breckenridge", "estes park", "asheville", "blue ridge", "ruidoso", "lake arrowhead", "whitefish", "sun valley", "bend"],
    propertyTypeHints: ["cabin"],
    amenityHints: ["hot_tub", "pet_friendly"],
    ageWeights: { young_adult: 7, prime_adult: 9, midlife: 9, senior: 7 },
    homeRegionWeights: { NORTHEAST: 7, MIDWEST: 8, SOUTH: 9, SOUTHWEST: 10, MOUNTAIN_WEST: 9, WEST_COAST: 8, NON_CONTIGUOUS: 7 },
  },
  {
    slug: "ski-snowboard",
    name: "Ski & Snowboard Resorts",
    tagline: "Powder-ready chalets near premier slopes and apres-ski villages.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1551698618-1dfe5d97d256?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["CO", "UT", "WY", "MT", "ID", "CA", "NV", "VT", "NH", "ME", "NY", "NM", "AZ", "WA", "OR", "AK"],
    cityKeywords: ["aspen", "vail", "park city", "breckenridge", "steamboat", "telluride", "jackson hole", "mammoth", "tahoe", "stowe", "killington", "taos", "flagstaff", "big sky", "sun valley", "snowbird"],
    propertyTypeHints: ["cabin", "condo"],
    amenityHints: ["hot_tub"],
    ageWeights: { young_adult: 10, prime_adult: 8, midlife: 6, senior: 3 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 7, SOUTH: 6, SOUTHWEST: 7, MOUNTAIN_WEST: 10, WEST_COAST: 9, NON_CONTIGUOUS: 6 },
  },
  {
    slug: "national-parks",
    name: "National Park Basecamps",
    tagline: "Gateway stays minutes from America's iconic national parks.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["UT", "WY", "MT", "AZ", "CA", "CO", "WA", "OR", "ME", "TN", "NC", "AK", "SD", "NM", "NV", "VA"],
    cityKeywords: ["moab", "springdale", "zion", "grand canyon", "flagstaff", "sedona", "west yellowstone", "estes park", "bar harbor", "gatlinburg", "mariposa", "yosemite", "glacier", "jackson", "joshua tree", "page"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["free_parking", "kitchen"],
    ageWeights: { young_adult: 8, prime_adult: 9, midlife: 10, senior: 9 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 9, SOUTH: 8, SOUTHWEST: 9, MOUNTAIN_WEST: 10, WEST_COAST: 9, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "desert-stargazing",
    name: "Desert Oasis & Stargazing",
    tagline: "Warm canyon sunsets, dark-sky stargazing, and modern desert architecture.",
    category: "Mountains & Outdoors",
    imageUrl: "/images/experiences/desert-stargazing.jpg",
    primaryStates: ["AZ", "NM", "UT", "NV", "CA", "TX"],
    cityKeywords: ["sedona", "scottsdale", "tucson", "phoenix", "joshua tree", "palm springs", "santa fe", "taos", "moab", "st george", "marfa", "terlingua", "flagstaff", "page"],
    propertyTypeHints: ["villa", "entire_home"],
    amenityHints: ["pool", "hot_tub", "ac"],
    ageWeights: { young_adult: 7, prime_adult: 8, midlife: 9, senior: 8 },
    homeRegionWeights: { NORTHEAST: 7, MIDWEST: 8, SOUTH: 6, SOUTHWEST: 10, MOUNTAIN_WEST: 8, WEST_COAST: 9, NON_CONTIGUOUS: 6 },
  },
  {
    slug: "canyon-red-rocks",
    name: "Red Rocks & Canyon Country",
    tagline: "Dramatic sandstone mesas, scenic drives, and Southwest trailheads.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1474044159687-1ee9f3a51722?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["AZ", "UT", "NM", "CO", "NV"],
    cityKeywords: ["sedona", "moab", "kanab", "page", "flagstaff", "st george", "springdale", "grand junction", "durango"],
    propertyTypeHints: ["entire_home", "villa", "cabin"],
    amenityHints: ["hot_tub", "free_parking"],
    ageWeights: { young_adult: 7, prime_adult: 8, midlife: 9, senior: 8 },
    homeRegionWeights: { NORTHEAST: 6, MIDWEST: 7, SOUTH: 6, SOUTHWEST: 10, MOUNTAIN_WEST: 9, WEST_COAST: 8, NON_CONTIGUOUS: 5 },
  },
  {
    slug: "lakefront-boating",
    name: "Lakefront & Boating Getaways",
    tagline: "Private docks, sunset pontoon cruises, and calm waterfront mornings.",
    category: "Coastal & Water",
    imageUrl:
      "https://images.unsplash.com/photo-1439066615861-d1af74d74000?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["MI", "WI", "MN", "MO", "TX", "CA", "NV", "NY", "NH", "ME", "TN", "GA", "SC", "NC", "ID", "AR", "OK", "KY", "AZ"],
    cityKeywords: ["tahoe", "ozarks", "lake havasu", "coeur d alene", "lake george", "finger lakes", "big bear", "traverse city", "lake geneva", "lake lanier", "smith mountain", "flathead", "brainerd", "lake norman", "lake travis"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["kitchen", "free_parking", "pet_friendly"],
    ageWeights: { young_adult: 7, prime_adult: 9, midlife: 9, senior: 8 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 10, SOUTH: 9, SOUTHWEST: 7, MOUNTAIN_WEST: 8, WEST_COAST: 7, NON_CONTIGUOUS: 5 },
  },
  {
    slug: "watersports-boating",
    name: "Watersports & Boating",
    tagline: "Easy access to marinas, boat rentals, jet skiing, wakeboarding, kayaking, and paddleboarding.",
    category: "Coastal & Water",
    imageUrl:
      "https://images.unsplash.com/photo-1540946485063-a40da27545f8?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["FL", "MO", "CA", "TX", "MI", "WI", "MN", "AZ", "NV", "SC", "NC", "TN", "GA", "AL", "HI", "ID", "AR", "NY", "WA"],
    cityKeywords: ["branson", "ozarks", "lake havasu", "tahoe", "destin", "key west", "san diego", "myrtle beach", "gulf shores", "clearwater", "sarasota", "coeur d alene", "lake travis", "lake george", "lake norman", "traverse city", "outer banks", "hilton head", "page"],
    propertyTypeHints: ["condo", "entire_home", "cabin", "villa"],
    amenityHints: ["free_parking", "pool", "ac"],
    ageWeights: { young_adult: 10, prime_adult: 9, midlife: 8, senior: 5 },
    homeRegionWeights: { NORTHEAST: 7, MIDWEST: 9, SOUTH: 9, SOUTHWEST: 8, MOUNTAIN_WEST: 8, WEST_COAST: 9, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "great-lakes",
    name: "Great Lakes Shores & Dunes",
    tagline: "Freshwater beaches, lighthouses, and charming harbor towns.",
    category: "Coastal & Water",
    imageUrl:
      "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["MI", "WI", "MN", "IL", "IN", "OH", "PA", "NY"],
    cityKeywords: ["traverse city", "mackinac", "saugatuck", "door county", "duluth", "petoskey", "south haven", "holland", "put in bay", "erie", "chicago", "milwaukee"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["kitchen", "free_parking"],
    ageWeights: { young_adult: 5, prime_adult: 7, midlife: 8, senior: 8 },
    homeRegionWeights: { NORTHEAST: 6, MIDWEST: 10, SOUTH: 4, SOUTHWEST: 4, MOUNTAIN_WEST: 4, WEST_COAST: 4, NON_CONTIGUOUS: 3 },
  },
  {
    slug: "coastal-new-england",
    name: "Coastal New England & Lighthouses",
    tagline: "Lobster shacks, weathered cedar cottages, and Atlantic harbor views.",
    category: "Coastal & Water",
    imageUrl:
      "https://images.unsplash.com/photo-1500375592092-40eb2168fd21?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["ME", "MA", "RI", "NH", "CT", "VT"],
    cityKeywords: ["cape cod", "nantucket", "martha", "bar harbor", "kennebunkport", "newport", "mystic", "portland", "camden", "provincetown", "portsmouth"],
    propertyTypeHints: ["entire_home", "cabin"],
    amenityHints: ["kitchen", "wifi"],
    ageWeights: { young_adult: 5, prime_adult: 7, midlife: 10, senior: 10 },
    homeRegionWeights: { NORTHEAST: 10, MIDWEST: 7, SOUTH: 6, SOUTHWEST: 5, MOUNTAIN_WEST: 5, WEST_COAST: 6, NON_CONTIGUOUS: 5 },
  },
  {
    slug: "island-tropical",
    name: "Island & Tropical Paradises",
    tagline: "Palm-lined shores in Hawaii, the Florida Keys, and barrier islands.",
    category: "Coastal & Water",
    imageUrl:
      "https://images.unsplash.com/photo-1499793983690-e29da59ef1c2?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["HI", "FL", "SC", "GA", "CA", "MA", "TX"],
    cityKeywords: ["maui", "kauai", "honolulu", "kona", "oahu", "key west", "key largo", "islamorada", "sanibel", "marco island", "catalina", "south padre", "kiawah", "jekyll", "amelia island"],
    propertyTypeHints: ["villa", "condo"],
    amenityHints: ["pool", "ac"],
    ageWeights: { young_adult: 9, prime_adult: 9, midlife: 8, senior: 8 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 8, SOUTH: 7, SOUTHWEST: 8, MOUNTAIN_WEST: 8, WEST_COAST: 10, NON_CONTIGUOUS: 9 },
  },
  {
    slug: "wine-country",
    name: "Wine Country & Vineyard Estates",
    tagline: "Rolling vineyards, tasting rooms, and farm-to-table dinners.",
    category: "Relaxation & Lifestyle",
    imageUrl:
      "https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["CA", "OR", "WA", "NY", "TX", "VA", "AZ", "MI", "NC"],
    cityKeywords: ["napa", "sonoma", "paso robles", "temecula", "santa ynez", "willamette", "walla walla", "fredericksburg", "finger lakes", "charlottesville", "sedona", "cottonwood", "healdsburg"],
    propertyTypeHints: ["villa", "entire_home"],
    amenityHints: ["kitchen", "hot_tub", "pool"],
    ageWeights: { young_adult: 5, prime_adult: 9, midlife: 10, senior: 9 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 7, SOUTH: 7, SOUTHWEST: 8, MOUNTAIN_WEST: 7, WEST_COAST: 10, NON_CONTIGUOUS: 7 },
  },
  {
    slug: "golf-resorts",
    name: "Golf & Resort Fairways",
    tagline: "Championship courses, sunny patios, and resort-style club living.",
    category: "Relaxation & Lifestyle",
    imageUrl:
      "https://images.unsplash.com/photo-1587174486073-ae5e5cff23aa?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["AZ", "FL", "SC", "CA", "NC", "NV", "GA", "HI", "TX", "MI"],
    cityKeywords: ["scottsdale", "phoenix", "palm springs", "palm desert", "hilton head", "myrtle beach", "pinehurst", "naples", "pebble beach", "monterey", "kiawah", "orlando", "las vegas", "mesquite"],
    propertyTypeHints: ["villa", "condo", "entire_home"],
    amenityHints: ["pool", "ac", "free_parking"],
    ageWeights: { young_adult: 3, prime_adult: 6, midlife: 10, senior: 10 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 9, SOUTH: 9, SOUTHWEST: 10, MOUNTAIN_WEST: 7, WEST_COAST: 7, NON_CONTIGUOUS: 6 },
  },
  {
    slug: "theme-parks-family",
    name: "Theme Parks & Family Fun",
    tagline: "Spacious family homes near major attractions, water parks, and boardwalks.",
    category: "Culture & Entertainment",
    imageUrl:
      "https://images.unsplash.com/photo-1513889961551-628c1e5e2ee9?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["FL", "CA", "TN", "TX", "VA", "PA", "OH", "MO", "NJ"],
    cityKeywords: ["orlando", "kissimmee", "anaheim", "san diego", "tampa", "pigeon forge", "branson", "williamsburg", "hershey", "sandusky", "san antonio", "dallas"],
    propertyTypeHints: ["entire_home", "villa"],
    amenityHints: ["pool", "kitchen", "washer_dryer", "ac"],
    ageWeights: { young_adult: 6, prime_adult: 10, midlife: 7, senior: 5 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 9, SOUTH: 10, SOUTHWEST: 7, MOUNTAIN_WEST: 7, WEST_COAST: 8, NON_CONTIGUOUS: 6 },
  },
  {
    slug: "music-nightlife",
    name: "Live Music & Nightlife Cities",
    tagline: "Walkable lofts and stylish stays in America's live-music capitals.",
    category: "Culture & Entertainment",
    imageUrl:
      "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["TN", "TX", "LA", "NV", "NY", "IL", "CA", "FL", "GA", "AZ", "WA"],
    cityKeywords: ["nashville", "austin", "new orleans", "las vegas", "memphis", "miami", "new york", "chicago", "los angeles", "atlanta", "scottsdale", "phoenix", "seattle"],
    propertyTypeHints: ["condo", "private_room", "entire_home"],
    amenityHints: ["wifi", "ac"],
    ageWeights: { young_adult: 10, prime_adult: 8, midlife: 5, senior: 3 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 8, SOUTH: 9, SOUTHWEST: 8, MOUNTAIN_WEST: 7, WEST_COAST: 8, NON_CONTIGUOUS: 7 },
  },
  {
    slug: "historic-cities",
    name: "Historic Cities & Cultural Heritage",
    tagline: "Cobblestone streets, world-class museums, and iconic American architecture.",
    category: "Culture & Entertainment",
    imageUrl:
      "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["MA", "PA", "DC", "VA", "SC", "GA", "LA", "NY", "NM", "FL", "MD", "IL"],
    cityKeywords: ["boston", "philadelphia", "washington", "savannah", "charleston", "new orleans", "santa fe", "st augustine", "williamsburg", "new york", "alexandria", "annapolis", "chicago"],
    propertyTypeHints: ["condo", "entire_home", "private_room"],
    amenityHints: ["wifi", "ac"],
    ageWeights: { young_adult: 6, prime_adult: 7, midlife: 9, senior: 10 },
    homeRegionWeights: { NORTHEAST: 9, MIDWEST: 8, SOUTH: 9, SOUTHWEST: 7, MOUNTAIN_WEST: 7, WEST_COAST: 8, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "southern-charm",
    name: "Southern Charm & Lowcountry",
    tagline: "Live-oak avenues, wraparound porches, and coastal Southern hospitality.",
    category: "Culture & Entertainment",
    imageUrl:
      "https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["SC", "GA", "NC", "TN", "LA", "VA", "KY", "AL", "MS", "TX"],
    cityKeywords: ["charleston", "savannah", "asheville", "nashville", "hilton head", "beaufort", "new orleans", "lexington", "louisville", "natchez", "fairhope"],
    propertyTypeHints: ["entire_home", "villa"],
    amenityHints: ["ac", "kitchen"],
    ageWeights: { young_adult: 5, prime_adult: 7, midlife: 9, senior: 10 },
    homeRegionWeights: { NORTHEAST: 7, MIDWEST: 8, SOUTH: 10, SOUTHWEST: 6, MOUNTAIN_WEST: 5, WEST_COAST: 5, NON_CONTIGUOUS: 5 },
  },
  {
    slug: "autumn-foliage",
    name: "Autumn Foliage & Scenic Drives",
    tagline: "Crisp cider-season escapes framed by fiery fall colors.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1508739773434-c26b3d09e071?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["VT", "NH", "ME", "MA", "NY", "NC", "VA", "TN", "MI", "WI", "CO", "PA", "WV"],
    cityKeywords: ["stowe", "woodstock", "burlington", "north conway", "hudson valley", "catskills", "adirondacks", "asheville", "boone", "shenandoah", "aspen", "flagstaff", "traverse city", "berkshires"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["hot_tub", "kitchen"],
    ageWeights: { young_adult: 5, prime_adult: 7, midlife: 10, senior: 10 },
    homeRegionWeights: { NORTHEAST: 10, MIDWEST: 9, SOUTH: 8, SOUTHWEST: 6, MOUNTAIN_WEST: 6, WEST_COAST: 6, NON_CONTIGUOUS: 6 },
  },
  {
    slug: "blue-ridge-smokies",
    name: "Blue Ridge & Smoky Mountains",
    tagline: "Misty Appalachian overlooks, waterfalls, and fireside cabins.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["NC", "TN", "VA", "GA", "SC", "WV", "KY"],
    cityKeywords: ["asheville", "gatlinburg", "pigeon forge", "boone", "blowing rock", "blue ridge", "helen", "charlottesville", "roanoke", "bryson city", "highlands"],
    propertyTypeHints: ["cabin"],
    amenityHints: ["hot_tub", "pet_friendly", "free_parking"],
    ageWeights: { young_adult: 6, prime_adult: 8, midlife: 9, senior: 8 },
    homeRegionWeights: { NORTHEAST: 7, MIDWEST: 8, SOUTH: 10, SOUTHWEST: 5, MOUNTAIN_WEST: 4, WEST_COAST: 4, NON_CONTIGUOUS: 4 },
  },
  {
    slug: "pacific-northwest-forest",
    name: "Pacific Northwest Forests & Coast",
    tagline: "Emerald evergreens, misty beaches, and artisanal coffee towns.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["WA", "OR", "CA", "ID", "AK"],
    cityKeywords: ["seattle", "portland", "cannon beach", "bend", "hood river", "san juan", "leavenworth", "olympic", "astoria", "mendocino", "big sur", "bellingham"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["hot_tub", "pet_friendly", "ev_charger"],
    ageWeights: { young_adult: 8, prime_adult: 9, midlife: 8, senior: 7 },
    homeRegionWeights: { NORTHEAST: 5, MIDWEST: 6, SOUTH: 5, SOUTHWEST: 7, MOUNTAIN_WEST: 8, WEST_COAST: 10, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "ranch-western",
    name: "Western Ranch & Big Sky Country",
    tagline: "Wide-open plains, horseback trails, and authentic cowboy hospitality.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["MT", "WY", "TX", "CO", "ID", "SD", "NM", "AZ", "OK", "NE", "KS", "ND"],
    cityKeywords: ["bozeman", "jackson", "cody", "fredericksburg", "bandera", "wickenburg", "tucson", "santa fe", "steamboat", "rapid city", "deadwood", "livingston"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["free_parking", "pet_friendly"],
    ageWeights: { young_adult: 6, prime_adult: 7, midlife: 8, senior: 7 },
    homeRegionWeights: { NORTHEAST: 6, MIDWEST: 8, SOUTH: 8, SOUTHWEST: 9, MOUNTAIN_WEST: 10, WEST_COAST: 7, NON_CONTIGUOUS: 5 },
  },
  {
    slug: "river-fishing",
    name: "Fly Fishing & River Retreats",
    tagline: "Streamside lodges for trout fishing, kayaking, and peaceful mornings.",
    category: "Coastal & Water",
    imageUrl:
      "https://images.unsplash.com/photo-1433086966358-54859d0ed716?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["MT", "WY", "ID", "CO", "AK", "OR", "WA", "AR", "MO", "MI", "WI", "MN", "PA", "NY", "NC", "TN"],
    cityKeywords: ["bozeman", "missoula", "livingston", "sun valley", "bend", "mountain home", "branson", "kenai", "anchorage", "juneau", "flagstaff", "durango", "aspen"],
    propertyTypeHints: ["cabin"],
    amenityHints: ["free_parking", "pet_friendly"],
    ageWeights: { young_adult: 5, prime_adult: 7, midlife: 8, senior: 8 },
    homeRegionWeights: { NORTHEAST: 6, MIDWEST: 8, SOUTH: 7, SOUTHWEST: 6, MOUNTAIN_WEST: 9, WEST_COAST: 7, NON_CONTIGUOUS: 9 },
  },
  {
    slug: "wellness-spa",
    name: "Wellness, Hot Springs & Spa",
    tagline: "Restorative retreats with hot tubs, mineral springs, and yoga decks.",
    category: "Relaxation & Lifestyle",
    imageUrl:
      "https://images.unsplash.com/photo-1540555700478-4be289fbecef?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["AZ", "CA", "CO", "NM", "OR", "WA", "FL", "HI", "NY", "VT", "NC", "AR", "ID"],
    cityKeywords: ["sedona", "scottsdale", "tucson", "palm springs", "calistoga", "ojai", "big sur", "glenwood springs", "pagosa springs", "santa fe", "hot springs", "asheville", "saratoga"],
    propertyTypeHints: ["villa", "cabin", "entire_home"],
    amenityHints: ["hot_tub", "pool"],
    ageWeights: { young_adult: 6, prime_adult: 9, midlife: 10, senior: 9 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 7, SOUTH: 7, SOUTHWEST: 9, MOUNTAIN_WEST: 8, WEST_COAST: 9, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "luxury-pool-villas",
    name: "Luxury Pool Villas & Estates",
    tagline: "Resort-caliber private homes with heated pools and outdoor kitchens.",
    category: "Relaxation & Lifestyle",
    imageUrl:
      "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["AZ", "CA", "FL", "HI", "NV", "TX", "SC", "NY", "CO"],
    cityKeywords: ["scottsdale", "paradise valley", "palm springs", "beverly hills", "malibu", "miami", "naples", "hamptons", "aspen", "maui", "las vegas", "austin", "sedona", "phoenix"],
    propertyTypeHints: ["villa"],
    amenityHints: ["pool", "ac", "ev_charger"],
    ageWeights: { young_adult: 7, prime_adult: 9, midlife: 9, senior: 7 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 8, SOUTH: 8, SOUTHWEST: 10, MOUNTAIN_WEST: 7, WEST_COAST: 9, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "culinary-foodie",
    name: "Culinary & Foodie Capitals",
    tagline: "Stay steps from celebrated restaurants, craft breweries, and food halls.",
    category: "Culture & Entertainment",
    imageUrl:
      "https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["NY", "CA", "IL", "LA", "TX", "OR", "WA", "SC", "GA", "PA", "FL", "AZ", "CO", "MA"],
    cityKeywords: ["new york", "san francisco", "chicago", "new orleans", "austin", "portland", "seattle", "charleston", "los angeles", "miami", "philadelphia", "phoenix", "scottsdale", "denver", "boston"],
    propertyTypeHints: ["condo", "entire_home", "private_room"],
    amenityHints: ["kitchen", "wifi"],
    ageWeights: { young_adult: 9, prime_adult: 9, midlife: 8, senior: 7 },
    homeRegionWeights: { NORTHEAST: 9, MIDWEST: 8, SOUTH: 8, SOUTHWEST: 8, MOUNTAIN_WEST: 7, WEST_COAST: 9, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "adventure-hiking",
    name: "Outdoor Adventure & Trailheads",
    tagline: "Active getaways for hiking, mountain biking, climbing, and rafting.",
    category: "Mountains & Outdoors",
    imageUrl:
      "https://images.unsplash.com/photo-1551632811-561732d1e306?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["CO", "UT", "AZ", "CA", "WA", "OR", "MT", "WY", "ID", "NC", "TN", "WV", "NH", "ME", "NM", "AK"],
    cityKeywords: ["moab", "sedona", "bend", "boulder", "flagstaff", "asheville", "bozeman", "bentonville", "durango", "fayetteville", "bellingham", "st george", "tahoe"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["washer_dryer", "free_parking", "pet_friendly"],
    ageWeights: { young_adult: 10, prime_adult: 9, midlife: 7, senior: 4 },
    homeRegionWeights: { NORTHEAST: 7, MIDWEST: 7, SOUTH: 7, SOUTHWEST: 9, MOUNTAIN_WEST: 10, WEST_COAST: 9, NON_CONTIGUOUS: 9 },
  },
  {
    slug: "romantic-escapes",
    name: "Romantic & Honeymoon Hideaways",
    tagline: "Intimate casitas, sunset views, and private hot tubs for two.",
    category: "Relaxation & Lifestyle",
    imageUrl:
      "https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["CA", "HI", "AZ", "SC", "GA", "VT", "ME", "FL", "CO", "NM", "OR", "NC"],
    cityKeywords: ["sedona", "napa", "carmel", "big sur", "maui", "charleston", "savannah", "key west", "santa fe", "stowe", "aspen", "sonoma", "cape cod"],
    propertyTypeHints: ["cabin", "villa", "private_room"],
    amenityHints: ["hot_tub", "pool"],
    ageWeights: { young_adult: 8, prime_adult: 9, midlife: 8, senior: 6 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 8, SOUTH: 8, SOUTHWEST: 8, MOUNTAIN_WEST: 8, WEST_COAST: 8, NON_CONTIGUOUS: 8 },
  },
  {
    slug: "pet-friendly-retreats",
    name: "Pet-Friendly Getaways",
    tagline: "Fenced yards, trail access, and welcoming stays for four-legged companions.",
    category: "Relaxation & Lifestyle",
    imageUrl:
      "https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["CO", "OR", "WA", "CA", "AZ", "NC", "TN", "TX", "MI", "VT", "ME", "FL"],
    cityKeywords: ["flagstaff", "sedona", "asheville", "austin", "portland", "seattle", "san diego", "carmel", "bend", "boulder", "bar harbor", "key west"],
    propertyTypeHints: ["cabin", "entire_home"],
    amenityHints: ["pet_friendly", "free_parking"],
    ageWeights: { young_adult: 7, prime_adult: 8, midlife: 7, senior: 6 },
    homeRegionWeights: { NORTHEAST: 7, MIDWEST: 7, SOUTH: 7, SOUTHWEST: 8, MOUNTAIN_WEST: 9, WEST_COAST: 9, NON_CONTIGUOUS: 6 },
  },
  {
    slug: "remote-work-retreats",
    name: "Workcation & Extended Stays",
    tagline: "Inspiring scenery paired with gigabit Wi-Fi and dedicated workspaces.",
    category: "Relaxation & Lifestyle",
    imageUrl:
      "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1600&q=85",
    primaryStates: ["CA", "CO", "AZ", "TX", "FL", "NC", "WA", "OR", "UT", "TN", "NY", "MA"],
    cityKeywords: ["sedona", "phoenix", "scottsdale", "austin", "denver", "boulder", "san diego", "asheville", "miami", "seattle", "portland", "salt lake city", "nashville", "flagstaff"],
    propertyTypeHints: ["condo", "entire_home"],
    amenityHints: ["wifi", "workspace", "ev_charger"],
    ageWeights: { young_adult: 9, prime_adult: 9, midlife: 6, senior: 2 },
    homeRegionWeights: { NORTHEAST: 8, MIDWEST: 7, SOUTH: 7, SOUTHWEST: 8, MOUNTAIN_WEST: 8, WEST_COAST: 9, NON_CONTIGUOUS: 7 },
  },
];

export const EXPERIENCE_BY_SLUG: ReadonlyMap<string, VacationExperienceDefinition> = new Map(
  US_VACATION_EXPERIENCES.map((exp) => [exp.slug, exp])
);

export const VALID_EXPERIENCE_SLUGS: ReadonlySet<string> = new Set(
  US_VACATION_EXPERIENCES.map((exp) => exp.slug)
);

export function toPublicExperience(
  exp: VacationExperienceDefinition
): PublicVacationExperience {
  return {
    slug: exp.slug,
    name: exp.name,
    tagline: exp.tagline,
    category: exp.category,
    imageUrl: exp.imageUrl,
  };
}

export function getAllPublicExperiences(): PublicVacationExperience[] {
  return US_VACATION_EXPERIENCES.map(toPublicExperience);
}

export function sanitizeExperienceSlugs(
  rawSlugs: readonly string[] | null | undefined
): string[] {
  if (!Array.isArray(rawSlugs)) return [];
  const unique: string[] = [];
  for (const raw of rawSlugs) {
    const slug = raw.trim().toLowerCase();
    if (VALID_EXPERIENCE_SLUGS.has(slug) && !unique.includes(slug)) {
      unique.push(slug);
      if (unique.length >= MAX_VACATION_EXPERIENCES) break;
    }
  }
  return unique;
}

// ---------------------------------------------------------------------------
// US State & Region Normalization
// ---------------------------------------------------------------------------

const STATE_NAME_TO_CODE: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

const STATE_CODE_TO_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(STATE_NAME_TO_CODE).map(([name, code]) => [
    code,
    name.replace(/\b\w/g, (ch) => ch.toUpperCase()),
  ])
);

const STATE_TO_REGION: Record<string, UsRegion> = {
  CT: "NORTHEAST",
  DE: "NORTHEAST",
  MA: "NORTHEAST",
  MD: "NORTHEAST",
  ME: "NORTHEAST",
  NH: "NORTHEAST",
  NJ: "NORTHEAST",
  NY: "NORTHEAST",
  PA: "NORTHEAST",
  RI: "NORTHEAST",
  VT: "NORTHEAST",
  DC: "NORTHEAST",

  IA: "MIDWEST",
  IL: "MIDWEST",
  IN: "MIDWEST",
  KS: "MIDWEST",
  MI: "MIDWEST",
  MN: "MIDWEST",
  MO: "MIDWEST",
  ND: "MIDWEST",
  NE: "MIDWEST",
  OH: "MIDWEST",
  SD: "MIDWEST",
  WI: "MIDWEST",

  AL: "SOUTH",
  AR: "SOUTH",
  FL: "SOUTH",
  GA: "SOUTH",
  KY: "SOUTH",
  LA: "SOUTH",
  MS: "SOUTH",
  NC: "SOUTH",
  SC: "SOUTH",
  TN: "SOUTH",
  VA: "SOUTH",
  WV: "SOUTH",

  AZ: "SOUTHWEST",
  NM: "SOUTHWEST",
  OK: "SOUTHWEST",
  TX: "SOUTHWEST",

  CO: "MOUNTAIN_WEST",
  ID: "MOUNTAIN_WEST",
  MT: "MOUNTAIN_WEST",
  NV: "MOUNTAIN_WEST",
  UT: "MOUNTAIN_WEST",
  WY: "MOUNTAIN_WEST",

  CA: "WEST_COAST",
  OR: "WEST_COAST",
  WA: "WEST_COAST",

  AK: "NON_CONTIGUOUS",
  HI: "NON_CONTIGUOUS",
};

const ZIP_PREFIX_TO_REGION: Record<string, UsRegion> = {
  "0": "NORTHEAST",
  "1": "NORTHEAST",
  "2": "SOUTH",
  "3": "SOUTH",
  "4": "MIDWEST",
  "5": "MIDWEST",
  "6": "MIDWEST",
  "7": "SOUTHWEST",
  "8": "MOUNTAIN_WEST",
  "9": "WEST_COAST",
};

export function normalizeUsStateCode(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (upper.length === 2 && upper in STATE_TO_REGION) return upper;
  const byName = STATE_NAME_TO_CODE[trimmed.toLowerCase()];
  return byName ?? null;
}

export function resolveUsRegion(
  stateProvince?: string | null,
  postalCode?: string | null
): UsRegion | null {
  const code = normalizeUsStateCode(stateProvince);
  if (code && code in STATE_TO_REGION) {
    return STATE_TO_REGION[code]!;
  }
  const zip = postalCode?.trim() ?? "";
  if (/^\d{5}/.test(zip)) {
    // Hawaii (967-968) and Alaska (995-999)
    const prefix3 = Number(zip.slice(0, 3));
    if ((prefix3 >= 967 && prefix3 <= 968) || (prefix3 >= 995 && prefix3 <= 999)) {
      return "NON_CONTIGUOUS";
    }
    // Arizona (850-865) and New Mexico (870-884)
    if ((prefix3 >= 850 && prefix3 <= 865) || (prefix3 >= 870 && prefix3 <= 884)) {
      return "SOUTHWEST";
    }
    const firstDigit = zip[0];
    if (firstDigit && firstDigit in ZIP_PREFIX_TO_REGION) {
      return ZIP_PREFIX_TO_REGION[firstDigit]!;
    }
  }
  return null;
}

export function resolveAgeBracket(age?: number | null): AgeBracket | null {
  if (typeof age !== "number" || !Number.isFinite(age) || age < 18 || age > 120) {
    return null;
  }
  if (age < 30) return "young_adult";
  if (age < 45) return "prime_adult";
  if (age < 65) return "midlife";
  return "senior";
}

// ---------------------------------------------------------------------------
// 1. Property Location-Based Suggestions (max 7)
// ---------------------------------------------------------------------------

export function suggestExperiencesForProperty(input: {
  city?: string | null;
  stateProvince?: string | null;
  propertyType?: string | null;
  amenities?: readonly string[] | null;
}): SuggestedPropertyExperience[] {
  const normalizedCity = (input.city ?? "").trim().toLowerCase();
  const stateCode = normalizeUsStateCode(input.stateProvince);
  const stateName = stateCode ? STATE_CODE_TO_NAME[stateCode] ?? stateCode : null;
  const propertyType = (input.propertyType ?? "").trim().toLowerCase();
  const amenitySet = new Set((input.amenities ?? []).map((a) => a.trim().toLowerCase()));
  const region = resolveUsRegion(input.stateProvince);

  const scored = US_VACATION_EXPERIENCES.map((exp, idx) => {
    let score = 0;
    const reasons: string[] = [];

    if (
      normalizedCity &&
      exp.cityKeywords.some(
        (kw) => normalizedCity.includes(kw) || kw.includes(normalizedCity)
      )
    ) {
      score += 45;
      reasons.push(
        stateCode
          ? `Top match for ${input.city?.trim()}, ${stateCode}`
          : `Top match for ${input.city?.trim()}`
      );
    }

    if (stateCode && exp.primaryStates.includes(stateCode)) {
      const stateRank = exp.primaryStates.indexOf(stateCode);
      // Earlier states in primaryStates indicate stronger iconic fit
      score += Math.max(16, 28 - stateRank * 2);
      if (reasons.length === 0) {
        reasons.push(`Popular across ${stateName}`);
      }
    } else if (region && exp.homeRegionWeights[region] >= 9) {
      score += 8;
    }

    if (propertyType && exp.propertyTypeHints.includes(propertyType)) {
      score += 10;
      if (reasons.length === 0) {
        reasons.push(`Great fit for ${propertyType.replace("_", " ")} listings`);
      }
    }

    const matchedAmenities = exp.amenityHints.filter((a) => amenitySet.has(a));
    if (matchedAmenities.length > 0) {
      score += matchedAmenities.length * 6;
      if (reasons.length === 0) {
        reasons.push(
          `Matches ${matchedAmenities.map((a) => a.replace("_", " ")).join(" & ")}`
        );
      }
    }

    // Gentle national popularity tiebreaker
    const avgAppeal =
      (exp.ageWeights.young_adult +
        exp.ageWeights.prime_adult +
        exp.ageWeights.midlife +
        exp.ageWeights.senior) /
      4;
    score += avgAppeal * 0.5;

    return {
      slug: exp.slug,
      name: exp.name,
      category: exp.category,
      reason: reasons[0] ?? "Popular U.S. vacation experience",
      score: Math.round(score * 10) / 10,
      idx,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  return scored
    .slice(0, MAX_VACATION_EXPERIENCES)
    .map(({ slug, name, category, reason, score }) => ({
      slug,
      name,
      category,
      reason,
      score,
    }));
}

// ---------------------------------------------------------------------------
// 2. Customer Top-7 Defaults Based on Age & Home Address
// ---------------------------------------------------------------------------

const NATIONAL_DEFAULT_SLUGS: readonly string[] = [
  "beachfront-coastal",
  "mountain-cabins",
  "national-parks",
  "desert-stargazing",
  "lakefront-boating",
  "wine-country",
  "historic-cities",
];

export function recommendDefaultExperiencesForUser(input: {
  age?: number | null;
  city?: string | null;
  stateProvince?: string | null;
  postalCode?: string | null;
}): RecommendedUserExperiences {
  const ageBracket = resolveAgeBracket(input.age);
  const homeRegion = resolveUsRegion(input.stateProvince, input.postalCode);
  const homeState = normalizeUsStateCode(input.stateProvince);
  const normalizedCity = (input.city ?? "").trim().toLowerCase();

  if (!ageBracket && !homeRegion) {
    const experiences = NATIONAL_DEFAULT_SLUGS.map((slug) =>
      toPublicExperience(EXPERIENCE_BY_SLUG.get(slug)!)
    );
    return {
      slugs: [...NATIONAL_DEFAULT_SLUGS],
      experiences,
      source: "NATIONAL_DEFAULT",
      summary: "Top 7 U.S. national vacation experiences",
      ageBracket: null,
      homeRegion: null,
    };
  }

  const scored = US_VACATION_EXPERIENCES.map((exp, idx) => {
    let score = 0;

    if (ageBracket) {
      score += exp.ageWeights[ageBracket] * 3.0;
    } else {
      const avgAge =
        (exp.ageWeights.young_adult +
          exp.ageWeights.prime_adult +
          exp.ageWeights.midlife +
          exp.ageWeights.senior) /
        4;
      score += avgAge * 2.0;
    }

    if (homeRegion) {
      score += exp.homeRegionWeights[homeRegion] * 2.5;
    }

    // Small bonus for iconic drivable weekend experiences in their home state
    if (homeState && exp.primaryStates.includes(homeState)) {
      score += 4;
    }

    // Subtle bonus if their home city sits near a distinctive gateway experience
    if (
      normalizedCity &&
      exp.cityKeywords.some(
        (kw) => normalizedCity.includes(kw) || kw.includes(normalizedCity)
      )
    ) {
      score += 2;
    }

    return { exp, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  // Pick top 7 while ensuring at least 3 distinct categories when available
  const chosen: VacationExperienceDefinition[] = [];
  const categoryCount = new Map<ExperienceCategory, number>();

  for (const candidate of scored) {
    if (chosen.length >= MAX_VACATION_EXPERIENCES) break;
    const count = categoryCount.get(candidate.exp.category) ?? 0;
    if (count >= 3 && scored.length > MAX_VACATION_EXPERIENCES) continue;
    chosen.push(candidate.exp);
    categoryCount.set(candidate.exp.category, count + 1);
  }

  // Fill any remaining slots if category cap skipped too many
  if (chosen.length < MAX_VACATION_EXPERIENCES) {
    for (const candidate of scored) {
      if (chosen.length >= MAX_VACATION_EXPERIENCES) break;
      if (!chosen.some((c) => c.slug === candidate.exp.slug)) {
        chosen.push(candidate.exp);
      }
    }
  }

  const locationLabel = [input.city?.trim(), homeState ?? input.stateProvince?.trim()]
    .filter(Boolean)
    .join(", ");

  let source: RecommendedUserExperiences["source"];
  let summary: string;
  if (ageBracket && homeRegion) {
    source = "AGE_AND_LOCATION";
    summary = locationLabel
      ? `Personalized defaults for age ${input.age} in ${locationLabel}`
      : `Personalized defaults for age ${input.age} and your home region`;
  } else if (ageBracket) {
    source = "AGE_ONLY";
    summary = `Personalized defaults for age ${input.age}`;
  } else {
    source = "LOCATION_ONLY";
    summary = locationLabel
      ? `Personalized defaults for travelers from ${locationLabel}`
      : "Personalized defaults for your home region";
  }

  return {
    slugs: chosen.map((e) => e.slug),
    experiences: chosen.map(toPublicExperience),
    source,
    summary,
    ageBracket,
    homeRegion,
  };
}

export function resolveEffectiveUserExperiences(user: {
  age?: number | null;
  city?: string | null;
  stateProvince?: string | null;
  postalCode?: string | null;
  vacationExperiences?: readonly string[] | null;
}): {
  slugs: string[];
  experiences: PublicVacationExperience[];
  isCustomized: boolean;
  summary: string;
} {
  const saved = sanitizeExperienceSlugs(user.vacationExperiences);
  if (saved.length > 0) {
    return {
      slugs: saved,
      experiences: saved.map((slug) => toPublicExperience(EXPERIENCE_BY_SLUG.get(slug)!)),
      isCustomized: true,
      summary: `Your ${saved.length} saved vacation experience${saved.length === 1 ? "" : "s"}`,
    };
  }

  const recommended = recommendDefaultExperiencesForUser(user);
  return {
    slugs: recommended.slugs,
    experiences: recommended.experiences,
    isCustomized: false,
    summary: recommended.summary,
  };
}
