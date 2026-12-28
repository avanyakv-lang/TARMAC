import '../src/config/env.js';
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createStore } from '../src/db/store.js';

const options = ['file', 'authority', 'name-prop', 'zone-prop', 'code-prop', 'city', 'state', 'country', 'code-prefix'];
const { values } = parseArgs({ options: Object.fromEntries(options.map((name) => [name, { type: 'string' }])) });
for (const name of ['file', 'authority', 'name-prop', 'code-prop', 'city']) {
  if (!values[name]?.trim()) throw new Error('Pass --' + name + ' to import regions.');
}

const collection = JSON.parse(await readFile(values.file, 'utf8'));
if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features) || !collection.features.length) {
  throw new Error('Provide a nonempty GeoJSON FeatureCollection in WGS84.');
}
const codes = new Set();
const regions = collection.features.map(({ properties, geometry }, index) => {
  const value = (key) => String(properties?.[values[key]] ?? '').trim();
  const components = values['code-prop'].split(',').map((key) => String(properties?.[key.trim()] ?? '').trim());
  const sourceCode = components.every(Boolean) ? components.join('-') : '';
  const code = (values['code-prefix'] || '') + sourceCode;
  const name = value('name-prop');
  if (!name || !sourceCode || codes.has(code) || !['Polygon', 'MultiPolygon'].includes(geometry?.type)) {
    throw new Error('Invalid polygon, duplicate code, or missing name/code at feature ' + (index + 1));
  }
  codes.add(code);
  return {
    code, name, authority: values.authority, zone_or_corp: value('zone-prop') || null,
    city: values.city, state: values.state || null, country: values.country || 'IN', geometry,
  };
});
const store = await createStore({ mode: 'postgres' });
try {
  await store.transaction(async (tx) => {
    for (const region of regions) await tx.importRegion(region);
  });
  console.log('Imported ' + regions.length + ' regions.');
} finally {
  await store.close();
}
