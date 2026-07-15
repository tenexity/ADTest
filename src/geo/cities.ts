// Geocoded gazetteer for the demo: branch cities, vendor DCs, and the carrier
// hub cities that scan events pass through. In production this is FR-3's cached
// hub lookup table (covers ~95% of scans) plus a geocoding service for the tail.

export interface City {
  city: string;
  state: string;
  lat: number;
  lon: number;
  zip: string;
}

export const CITIES: Record<string, City> = {
  // --- Crestline branches (SE US) ---
  chattanooga: { city: "Chattanooga", state: "TN", lat: 35.045, lon: -85.309, zip: "37402" },
  knoxville: { city: "Knoxville", state: "TN", lat: 35.961, lon: -83.921, zip: "37917" },
  nashville: { city: "Nashville", state: "TN", lat: 36.163, lon: -86.781, zip: "37210" },
  memphis: { city: "Memphis", state: "TN", lat: 35.118, lon: -89.971, zip: "38118" },
  atlanta: { city: "Atlanta", state: "GA", lat: 33.749, lon: -84.388, zip: "30336" },
  augusta: { city: "Augusta", state: "GA", lat: 33.474, lon: -82.01, zip: "30906" },
  birmingham: { city: "Birmingham", state: "AL", lat: 33.521, lon: -86.802, zip: "35203" },
  huntsville: { city: "Huntsville", state: "AL", lat: 34.73, lon: -86.586, zip: "35805" },
  greenville: { city: "Greenville", state: "SC", lat: 34.852, lon: -82.394, zip: "29605" },
  columbia: { city: "Columbia", state: "SC", lat: 34.0, lon: -81.035, zip: "29201" },
  asheville: { city: "Asheville", state: "NC", lat: 35.595, lon: -82.551, zip: "28806" },
  charlotte_br: { city: "Charlotte", state: "NC", lat: 35.227, lon: -80.843, zip: "28206" },

  // --- Vendor distribution centers ---
  easton_pa: { city: "Easton", state: "PA", lat: 40.688, lon: -75.221, zip: "18042" },
  elkhart_in: { city: "Elkhart", state: "IN", lat: 41.682, lon: -85.977, zip: "46514" },
  montgomery_al: { city: "Montgomery", state: "AL", lat: 32.367, lon: -86.3, zip: "36117" },
  middleville_mi: { city: "Middleville", state: "MI", lat: 42.71, lon: -85.464, zip: "49333" },
  apple_valley_mn: { city: "Apple Valley", state: "MN", lat: 44.732, lon: -93.218, zip: "55124" },
  charlotte_nc: { city: "Charlotte", state: "NC", lat: 35.227, lon: -80.843, zip: "28208" },
  north_andover_ma: { city: "North Andover", state: "MA", lat: 42.699, lon: -71.135, zip: "01845" },
  milwaukee_wi: { city: "Milwaukee", state: "WI", lat: 43.039, lon: -87.906, zip: "53209" },
  peculiar_mo: { city: "Peculiar", state: "MO", lat: 38.72, lon: -94.46, zip: "64078" },
  houston_tx: { city: "Houston", state: "TX", lat: 29.76, lon: -95.369, zip: "77032" },
  cranston_ri: { city: "Cranston", state: "RI", lat: 41.78, lon: -71.437, zip: "02910" },
  michigan_city_in: { city: "Michigan City", state: "IN", lat: 41.708, lon: -86.895, zip: "46360" },

  // --- Carrier hubs / sort facilities scans pass through ---
  louisville_ky: { city: "Louisville", state: "KY", lat: 38.253, lon: -85.758, zip: "40209" }, // UPS Worldport
  memphis_hub: { city: "Memphis", state: "TN", lat: 35.056, lon: -89.977, zip: "38194" }, // FedEx SuperHub
  indianapolis_in: { city: "Indianapolis", state: "IN", lat: 39.717, lon: -86.294, zip: "46241" }, // FedEx Express hub
  atlanta_hub: { city: "Atlanta", state: "GA", lat: 33.64, lon: -84.427, zip: "30320" },
  greensboro_nc: { city: "Greensboro", state: "NC", lat: 36.098, lon: -79.937, zip: "27409" },
  nashville_hub: { city: "Nashville", state: "TN", lat: 36.126, lon: -86.678, zip: "37214" },
  dallas_tx: { city: "Dallas", state: "TX", lat: 32.848, lon: -96.851, zip: "75261" },
  chicago_il: { city: "Chicago", state: "IL", lat: 41.978, lon: -87.907, zip: "60666" },
  harrisburg_pa: { city: "Harrisburg", state: "PA", lat: 40.193, lon: -76.763, zip: "17101" },
  jackson_ms: { city: "Jackson", state: "MS", lat: 32.311, lon: -90.075, zip: "39208" },

  // --- A drop-ship job site (destination isn't a branch, PRD §12) ---
  jobsite_ooltewah: { city: "Ooltewah", state: "TN", lat: 35.072, lon: -85.07, zip: "37363" },
};

export function toGeo(key: keyof typeof CITIES) {
  const c = CITIES[key];
  return { city: c.city, state: c.state, lat: c.lat, lon: c.lon };
}
