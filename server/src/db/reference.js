import { readFileSync } from 'node:fs';

function readReference(filename) {
  return JSON.parse(readFileSync(new URL('../data/' + filename, import.meta.url), 'utf8'));
}

export const wards = readReference('bbmpWards.geojson').features;
export const digOnceZones = readReference('digOnceZones.geojson').features;
export const rates = readReference('bbmpRates.json');
export const DEMO_CITIZEN_ID = '10000000-0000-4000-8000-000000000001';
