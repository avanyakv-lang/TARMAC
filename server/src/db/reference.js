import { readFileSync } from 'node:fs';
import '../config/env.js';

function readReference(filename) {
  try {
    return JSON.parse(readFileSync(new URL('../data/' + filename, import.meta.url), 'utf8'));
  } catch (error) {
    error.initStage = 'load_reference_data';
    error.code ??= 'INVALID_REFERENCE_DATA';
    throw error;
  }
}

function optionalReference(filename) {
  try {
    return readReference(filename);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { features: [] };
  }
}

function loadOfficeContacts() {
  const filename = process.env.WARD_CONTACTS_FILE?.trim();
  if (!filename) return [];
  try {
    return JSON.parse(readFileSync(filename, 'utf8'));
  } catch {
    console.warn('Optional ward office contacts could not be loaded');
    return [];
  }
}
const contacts = loadOfficeContacts();
const officeDirectory = new Map((Array.isArray(contacts) ? contacts : []).filter((entry) => entry && typeof entry.ward_name === 'string')
  .map((entry) => [Number(entry.ward_no) + ':' + entry.ward_name.trim().toLowerCase(), entry]));
const clean = (value) => typeof value === 'string' && value.trim() ? value.trim() : null;

const source = readReference('bbmpWards.geojson');
export const wardLayer = { ...source, features: source.features.map((feature) => {
  const ward = feature.properties;
  const office = officeDirectory.get(ward.ward_no + ':' + ward.ward_name.toLowerCase());
  const properties = { ...ward, ward_system: 'BBMP-2023' };
  if (office) Object.assign(properties, {
    mla_name: clean(office.mla_name) ?? ward.mla_name, ward_engineer: clean(office.ward_engineer) ?? ward.ward_engineer,
    office_contact: {
      office_name: clean(office.office_name), address: clean(office.address),
      phone: clean(office.office_phone), email: clean(office.office_email), source: clean(office.source),
    },
  });
  return { ...feature, properties };
}) };
export const wards = wardLayer.features;
export const additionalWardLayer = optionalReference('gbaWards.geojson');
export const additionalWards = additionalWardLayer.features;
const bbmpIndex = boundsIndex(wards);
const gbaIndex = boundsIndex(additionalWards);

export function wardCandidates(lat, lng, additional = false) {
  const index = additional ? gbaIndex : bbmpIndex;
  return index.filter(({ minX, minY, maxX, maxY }) => lng >= minX && lng <= maxX && lat >= minY && lat <= maxY)
    .map(({ feature }) => feature);
}

function boundsIndex(features) {
  return features.map((feature) => {
    const depth = feature.geometry.type === 'MultiPolygon' ? 2 : 1;
    const positions = feature.geometry.coordinates.flat(depth);
    const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const [x, y] of positions) {
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
    }
    return { feature, ...bounds };
  });
}

export const digOnceZones = readReference('digOnceZones.geojson').features;
export const rates = readReference('bbmpRates.json');
export const DEMO_CITIZEN_ID = '10000000-0000-4000-8000-000000000001';

const bengaluruDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function scheduledDate(epoch, offsetDays) {
  return bengaluruDate.format(new Date(Date.parse(epoch) + offsetDays * 86400000));
}
