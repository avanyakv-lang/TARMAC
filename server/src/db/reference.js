import { readFileSync } from 'node:fs';

function readReference(filename) {
  return JSON.parse(readFileSync(new URL('../data/' + filename, import.meta.url), 'utf8'));
}

export const wards = readReference('bbmpWards.geojson').features;
export const digOnceZones = readReference('digOnceZones.geojson').features;
export const rates = readReference('bbmpRates.json');
export const DEMO_CITIZEN_ID = '10000000-0000-4000-8000-000000000001';

const bengaluruDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function scheduledDate(epoch, offsetDays) {
  return bengaluruDate.format(new Date(Date.parse(epoch) + offsetDays * 86400000));
}
