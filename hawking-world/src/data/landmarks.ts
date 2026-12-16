import type { CameraPose } from '../viewer/pose';

export type SceneId = 'pisa' | 'liberty' | 'eiffel' | 'big-ben' | 'colosseum' | 'tokyo' | 'burj' | 'sydney' | 'giza' | 'fushimi-inari';

export type Landmark = {
  id: SceneId;
  name: string;
  city: string;
  country: string;
  region: string;
  description: string;
  coordinates: { longitude: number; latitude: number; height: number };
  preset: CameraPose;
  minDistance: number;
  maxDistance: number;
};

function preset(longitude: number, latitude: number, height: number, heading: number, pitch: number, distance: number): CameraPose {
  return { target: { longitude, latitude, height }, heading, pitch, distance, roll: 0 };
}

export const LANDMARKS: readonly Landmark[] = [
  { id: 'pisa', name: 'Leaning Tower of Pisa', city: 'Pisa', country: 'Italy', region: 'Europe',
    description: 'A marble bell tower whose famous lean changes with your viewing angle, beside the cathedral of Piazza dei Miracoli.',
    coordinates: { longitude: 10.39658, latitude: 43.72295, height: 0 },
    preset: preset(10.396597, 43.7229345, 81, 270, -14, 240), minDistance: 110, maxDistance: 2500 },
  { id: 'liberty', name: 'Statue of Liberty', city: 'New York', country: 'United States', region: 'North America',
    description: 'Liberty Island, an enduring symbol of welcome, framed by the harbor and the distant Manhattan skyline.',
    coordinates: { longitude: -74.0445, latitude: 40.68925, height: 0 },
    preset: preset(-74.0445, 40.68925, 99, 315, -15, 430), minDistance: 30, maxDistance: 6000 },
  { id: 'eiffel', name: 'Eiffel Tower', city: 'Paris', country: 'France', region: 'Europe',
    description: 'An iron lattice icon rising above the Champ de Mars, with the Seine and the Paris skyline beyond.',
    coordinates: { longitude: 2.2945, latitude: 48.85837, height: 35 },
    preset: preset(2.2945, 48.85837, 215, 310, -16, 900), minDistance: 440, maxDistance: 6500 },
  { id: 'big-ben', name: 'Big Ben / Elizabeth Tower', city: 'London', country: 'United Kingdom', region: 'Europe',
    description: 'The clock tower of the Palace of Westminster, seen across the Thames with Parliament along the waterfront.',
    coordinates: { longitude: -0.1246, latitude: 51.50073, height: 10 },
    preset: preset(-0.1246, 51.50073, 60, 250, -15, 360), minDistance: 180, maxDistance: 5000 },
  { id: 'colosseum', name: 'Colosseum', city: 'Rome', country: 'Italy', region: 'Europe',
    description: 'The ancient amphitheater and its monumental arcades, surrounded by the layered streets of historic Rome.',
    coordinates: { longitude: 12.49223, latitude: 41.89021, height: 25 },
    preset: preset(12.49223, 41.89021, 55, 55, -25, 430), minDistance: 240, maxDistance: 5000 },
  { id: 'tokyo', name: 'Tokyo Tower', city: 'Tokyo', country: 'Japan', region: 'Asia',
    description: 'Tokyo’s red and white broadcast tower, a bold vertical landmark within a dense metropolitan landscape.',
    coordinates: { longitude: 139.74543, latitude: 35.65858, height: 18 },
    preset: preset(139.74543, 35.65858, 195, 25, -17, 920), minDistance: 450, maxDistance: 7000 },
  { id: 'burj', name: 'Burj Khalifa', city: 'Dubai', country: 'United Arab Emirates', region: 'Asia',
    description: 'A slender skyscraper rising over Downtown Dubai, its lake, and the surrounding city.',
    coordinates: { longitude: 55.27438, latitude: 25.1972, height: 5 },
    preset: preset(55.27438, 25.1972, 390, 315, -14, 2600), minDistance: 1200, maxDistance: 12000 },
  { id: 'sydney', name: 'Sydney Opera House', city: 'Sydney', country: 'Australia', region: 'Oceania',
    description: 'Sculptural white shells on Bennelong Point, where the city meets the open water of Sydney Harbour.',
    coordinates: { longitude: 151.2153, latitude: -33.85678, height: 5 },
    preset: preset(151.2153, -33.85678, 35, 225, -19, 560), minDistance: 240, maxDistance: 5500 },
  { id: 'giza', name: 'Pyramids of Giza', city: 'Giza', country: 'Egypt', region: 'Africa',
    description: 'The pyramids of Khufu, Khafre and Menkaure rise above a weathered limestone plateau, beside the Great Sphinx and ancient causeways.',
    coordinates: { longitude: 31.134202, latitude: 29.979235, height: 60 },
    preset: preset(31.132233, 29.97626, 125, 315, -23, 1350), minDistance: 55, maxDistance: 7000 },
  { id: 'fushimi-inari', name: 'Fushimi Inari Shrine Trail', city: 'Kyoto', country: 'Japan', region: 'Asia',
    description: 'Paired vermilion torii tunnels wind from the shrine precinct into the wooded lower slopes of Mount Inari.',
    coordinates: { longitude: 135.77265, latitude: 34.9671, height: 40 },
    preset: preset(135.773799, 34.967857, 59, 58, -12, 105), minDistance: 15, maxDistance: 1800 },
];

export const wrapIndex = (index: number, delta: number, length: number) => (index + delta + length) % length;
