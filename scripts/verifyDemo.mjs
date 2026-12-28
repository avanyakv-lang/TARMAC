import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const repo = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const port = Number(process.env.TARMAC_QA_PORT || 4176);
const origin = 'http://localhost:' + port;
const temp = await mkdtemp(join(tmpdir(), 'tarmac-qa-'));
const screenshots = process.env.TARMAC_QA_SCREENSHOTS;
const children = [];
const sessions = [];
const frames = [];
const failures = [];
const requests = [];
let fixture;

async function eventually(test, title, attempts = 90) {
  let error;
  for (let i = 0; i < attempts; i++) {
    try { return await test(); } catch (failure) { error = failure; }
    await delay(125);
  }
  throw new Error(title, { cause: error });
}

function launch(file, args, options) {
  const child = spawn(file, args, { windowsHide: true, stdio: 'ignore', ...options });
  children.push(child);
  child.on('error', (error) => failures.push(error.message));
  return child;
}

async function json(path, { body, token, want = 200 } = {}) {
  const response = await fetch(origin + '/api' + path, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    signal: AbortSignal.timeout(12000),
  });
  const result = await response.json();
  assert.equal(response.status, want, path + ': ' + JSON.stringify(result).slice(0, 260));
  return result;
}

function selector(q) { return 'document.querySelector(' + JSON.stringify(q) + ')'; }

async function connect(url) {
  const socket = new WebSocket(url);
  sessions.push(socket);
  await new Promise((resolveOpen, reject) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  let id = 0;
  const send = (method, params = {}) => new Promise((resolveCall, reject) => {
    const callId = ++id;
    const timeout = setTimeout(() => { if (pending.delete(callId)) reject(new Error('Chrome command timed out: ' + method)); }, 8000);
    pending.set(callId, {
      resolveCall(value) { clearTimeout(timeout); resolveCall(value); },
      reject(error) { clearTimeout(timeout); reject(error); },
    });
    socket.send(JSON.stringify({ id: callId, method, params }));
  });
  socket.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data);
    const { method, params } = response;
    if (method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }).catch((error) => failures.push(error.message));
    if (method === 'Runtime.exceptionThrown') failures.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') failures.push(params.args.map((arg) => arg.value ?? arg.description).join(' '));
    if (method === 'Log.entryAdded' && params.entry.level === 'error') failures.push(params.entry.text + ' ' + (params.entry.url ?? ''));
    if (method === 'Network.webSocketFrameReceived' && params.response.opcode === 1) frames.push(JSON.parse(params.response.payloadData));
    if (method === 'Network.responseReceived' && params.response.url.startsWith(origin + '/api/')) {
      const { status, url: requestUrl } = params.response;
      requests.push({ path: new URL(requestUrl).pathname, status });
      if (status >= 400) failures.push('HTTP ' + status + ' ' + requestUrl);
    }
    if (method === 'Network.loadingFailed' && !params.canceled && params.type !== 'Ping') failures.push(params.errorText + ' ' + params.type);
    if (pending.has(response.id)) {
      const { resolveCall, reject } = pending.get(response.id);
      pending.delete(response.id);
      if (response.error) reject(Error(JSON.stringify(response.error)));
      else resolveCall(response.result);
    }
  });
  for (const command of ['Runtime.enable', 'Log.enable', 'Network.enable', 'Page.enable', 'DOM.enable']) await send(command);
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const has = async (label, scope = 'document.body') => eventually(async () => {
    const content = await evaluate(scope + '?.innerText ?? ""');
    assert.ok(content.includes(label), content.slice(-2000));
  }, 'Missing UI text: ' + label);
  const button = (text, scope) => 'Array.from((' + scope + ')?.querySelectorAll("button") ?? []).find(b=>b.innerText.trim() === ' + JSON.stringify(text) + ')';
  const click = async (target) => {
    await eventually(async () => assert.equal(await evaluate('Boolean((' + target + ') && !(' + target + ').disabled)'), true), 'Control unavailable: ' + target);
    await evaluate('(' + target + ').click()');
  };
  const set = (q, value) => evaluate('(() => {const el=' + selector(q) + '; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' + JSON.stringify(value) + '); el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true}));})()');
  const viewport = async (width) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 844 : 1000, deviceScaleFactor: 1, mobile: width === 390 });
    await send('Emulation.setTouchEmulationEnabled', { enabled: width === 390 });
    await delay(150);
  };
  const shot = async (name) => {
    if (!screenshots) return;
    await mkdir(screenshots, { recursive: true });
    const image = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshots, name + '.png'), Buffer.from(image.data, 'base64'));
  };
  const navigate = (path) => send('Page.navigate', { url: origin + path });
  return { send, evaluate, has, click, press: (text, scope = 'document') => click(button(text, scope)), set, viewport, shot, navigate };
}

const dialog = selector('dialog[open]');
const navHome = selector('a[aria-label="TARMAC homepage"]');
const hero = selector('.citizen-report-card');
const govtInspector = selector('#govt-inspector');
const cardWith = (heading, root) => 'Array.from((' + root + ').querySelectorAll("h3")).find(el=>el.innerText.includes(' + JSON.stringify(heading) + '))?.closest("section")';
const hasFrame = (type, verify = () => true) => eventually(() => assert.ok(frames.some((event) => event.type === type && verify(event.data))), 'WebSocket event missing: ' + type);
const noOverflow = async (page) => assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);

async function photograph(page, source, location, scope, submitLabel, receipt) {
  await page.send('Page.bringToFront');
  await page.send('Emulation.setGeolocationOverride', { latitude: location.center_lat, longitude: location.center_lng, accuracy: 4 });
  await page.evaluate('window.qaPhoto = ' + JSON.stringify(source));
  await page.press('Open Live Camera', scope);
  await page.has('CAMERA LOCK ACTIVE', dialog);
  await page.has(location.center_lat.toFixed(5), dialog);
  await eventually(async () => {
    assert.equal(await page.evaluate(`(() => {
      const video = document.querySelector('dialog[open] video');
      if (!video?.videoWidth || video.readyState < 2) return false;
      const frame = document.createElement('canvas');
      frame.width = frame.height = 24;
      const context = frame.getContext('2d');
      context.drawImage(video, 0, 0, 24, 24);
      const pixels = context.getImageData(0, 0, 24, 24).data;
      return pixels.some((channel, index) => index % 4 !== 3 && channel > 64);
    })()`), true);
  }, 'The browser camera fixture has delivered a photo');
  await page.press('Capture photo', dialog);
  await page.press(submitLabel, dialog);
  await page.has(receipt, dialog);
  const photo = await page.evaluate('document.querySelector("dialog img").src');
  await page.press('Done', dialog);
  return photo;
}

async function drag(page, width) {
  await page.viewport(width);
  const slider = selector('dialog input[aria-label="Before and after comparison"]');
  const surface = 'document.querySelector("dialog img").parentElement';
  await page.evaluate(surface + '.scrollIntoView({block:"center",behavior:"instant"})');
  await delay(160);
  const { x, y, w } = await page.evaluate('(() => {const r=' + surface + '.getBoundingClientRect();return {x:r.x,y:r.y+r.height/2,w:r.width};})()');
  const from = { x: Math.round(x + w * .35), y: Math.round(y) };
  const to = { ...from, x: Math.round(x + w * .75) };
  assert.ok(await page.evaluate(surface + '.contains(document.elementFromPoint(' + from.x + ',' + from.y + '))'));
  if (width === 390) {
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...from });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, ...to });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...to });
  }
  await eventually(async () => assert.ok(Number(await page.evaluate(slider + '.value')) >= 70), 'Proof slider drag at ' + width + 'px');
  await page.shot('proof-' + width);
}

try {
  process.env.CORS_ORIGINS = origin;
  const { createApiServer } = await import(pathToFileURL(join(repo, 'server/src/app.js')));
  const { createStore } = await import(pathToFileURL(join(repo, 'server/src/db/store.js')));
  const ledgerFile = join(temp, 'ledger.json');
  const offline = process.env.TARMAC_QA_OFFLINE === '1';
  const store = await createStore({ mode: 'json', mockFile: ledgerFile });
  fixture = await createApiServer({
    store, demoMode: true, seedDemoData: true, jwtSecret: 'tarmac-qa-only-secret',
    agnesOptions: { apiKey: process.env.TARMAC_QA_AGNES_KEY || '', ...(offline && { fetchImpl: async () => { throw Error('offline test'); } }) },
    geocodeOptions: offline ? { fetchImpl: async () => { throw Error('offline test'); } } : { baseUrl: 'https://nominatim.openstreetmap.org' },
    visionOptions: { agnesKey: '', visionUrl: '' }, escrowOptions: { keyId: '', keySecret: '' },
  });
  await new Promise((resolveListen) => fixture.server.listen(0, 'localhost', resolveListen));
  const target = 'http://localhost:' + fixture.server.address().port;

  // The demo's existing open tenders are standard or starter work. Add a separate corridor for the gate check.
  const corridor = await store.insert('clusters', { center_lat: 12.956, center_lng: 77.643, elevation_type: 'ground',
    road_name: 'Domlur corridor QA', ward_name: 'Domlur', priority: 'high', corridor_escalated: true, report_count: 6, status: 'tender_open' });
  await store.insert('tenders', { cluster_id: corridor.id, title: 'Domlur corridor QA', repair_type: 'full_road_resurfacing',
    repair_scope: 'Mill and replace the wearing course.', estimated_area_m2: 120, budget_min: 222000, budget_max: 239760, base_timeline_days: 6 });

  const config = join(temp, 'preview.mjs');
  await writeFile(config, 'export default ' + JSON.stringify({ preview: { proxy: { '/api': { target }, '/ws': { target: target.replace('http:', 'ws:'), ws: true } } } }));
  launch(process.execPath, [join(repo, 'node_modules/vite/bin/vite.js'), 'preview', '--strictPort', '--port', String(port), '--config', config], { cwd: join(repo, 'client') });
  const health = await eventually(() => json('/health'), 'Local preview startup');
  assert.equal(health.provider_status.wards_loaded, 225);
  assert.equal(health.provider_details.supplemental_wards_loaded, 369);

  const chrome = process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
  const profile = join(temp, 'chrome');
  launch(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank']);
  const chromePort = await eventually(async () => {
    const value = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0];
    assert.match(value, /^\d+$/);
    return value;
  }, 'Chrome startup');
  const cdpOrigin = 'http://127.0.0.1:' + chromePort;
  const tab = (await (await fetch(cdpOrigin + '/json/list')).json()).find(({ type }) => type === 'page');
  const citizen = await connect(tab.webSocketDebuggerUrl);
  const govTab = await (await fetch(cdpOrigin + '/json/new?about:blank', { method: 'PUT' })).json();
  const govt = await connect(govTab.webSocketDebuggerUrl);

  // Use photographic fixture frames through the normal video/capture path and a browser GPS override.
  await citizen.send('Browser.grantPermissions', { origin, permissions: ['geolocation', 'videoCapture'] });
  await citizen.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.origin === ${JSON.stringify(origin)}) {
    navigator.mediaDevices.getUserMedia = async () => {
      const image = new Image();
      image.src = '/images/' + window.qaPhoto;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const stream = canvas.captureStream(20);
      const timer = setInterval(() => {
        if (stream.getVideoTracks()[0].readyState === 'ended') { clearInterval(timer); return; }
        context.drawImage(image, 0, 0);
      }, 50);
      return stream;
    };
  }` });

  for (const width of [1440, 390]) {
    await citizen.viewport(width);
    await citizen.navigate('/');
    await citizen.has('369 GBA + 225 BBMP Wards');
    await citizen.has('Closed-Loop Civic');
    await eventually(async () => assert.ok(await citizen.evaluate(selector('img[src="/images/bengaluru-aerial.jpg"]') + '.naturalWidth > 0')), 'Landing hero image');
    assert.equal(await citizen.evaluate('document.querySelector("[aria-labelledby=loop-heading] ol").children.length'), 7);
    await noOverflow(citizen);
    await citizen.shot('landing-' + width);
    for (const [name, path, heading, role] of [
      ['Citizen PWA', '/citizen', 'Report a road issue', 'citizen'],
      ['GBA / BBMP Command', '/govt', '369 ward boundaries loaded', 'govt'],
      ['Contractor Portal', '/contractor', 'Live marketplace', 'contractor'],
    ]) {
      const before = requests.filter(({path: p}) => p === '/api/auth/demo-login').length;
      await citizen.click(selector('button[aria-label="Launch ' + name + '"]'));
      if (role !== 'govt') await citizen.press('Continue with Demo Account');
      await citizen.has(heading);
      assert.equal(await citizen.evaluate('location.pathname'), path);
      const storage = role === 'govt' ? 'sessionStorage.getItem("tarmac.govt.session")' : 'localStorage.getItem("tarmac.account.session")';
      assert.ok(await citizen.evaluate('Boolean(JSON.parse(' + storage + ')?.token)'));
      assert.ok(requests.filter(({path: p}) => p === '/api/auth/demo-login').length > before);
      await noOverflow(citizen);
      await citizen.evaluate('document.querySelectorAll("[aria-label=\\"Dismiss notification\\"]").forEach(button=>button.click())');
      await delay(300);
      await citizen.shot(role + '-' + width);
      await citizen.click(navHome);
      await citizen.has('369 GBA + 225 BBMP Wards');
    }
  }
  console.log('PASS all four routes, six portal launches, hero and seven-stage flow at both widths');

  await govt.viewport(1440);
  await govt.navigate('/govt');
  await govt.has('Live System Status · Connected');
  await govt.has('369 ward boundaries loaded');
  const photoGallery = selector('[aria-label="Citizen photo gallery"]');
  const photoStrip = selector('[aria-label="Citizen photo preview"]');
  const photoTab = (count) => 'Citizen Photos (' + count + ')';
  const clusterButton = (name) => 'Array.from(document.querySelectorAll("ul button")).find(button => button.innerText.includes(' + JSON.stringify(name) + '))';
  const photoButton = (scope) => scope + '?.querySelector("[data-photo-id]")';
  const pressKey = async (key, code) => {
    await govt.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code });
    await govt.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
  };
  for (const width of [1440, 390]) {
    await govt.viewport(width);
    for (const dark of [false, true]) {
      const themeSwitch = selector('button[aria-label="Switch to ' + (dark ? 'dark' : 'light') + ' mode"]');
      if (await govt.evaluate('Boolean(' + themeSwitch + ')')) await govt.click(themeSwitch);
      assert.equal(await govt.evaluate('document.documentElement.classList.contains("dark")'), dark);
      for (const [road, count] of [['Koramangala 80ft', 6], ['Indiranagar 100ft', 4], ['Whitefield ITPL', 2]]) {
        await govt.click(clusterButton(road));
        await govt.has(road, govtInspector);
        await govt.has(count + ' photos', clusterButton(road));
        await govt.press(count > 4 ? '+' + (count - 4) + ' more · View all' : 'View all', photoStrip);
        await govt.has(photoTab(count), govtInspector);
        const images = photoGallery + '?.querySelectorAll("img")';
        await eventually(async () => {
          assert.equal(await govt.evaluate(images + '.length'), count);
          await govt.evaluate('Array.from(' + images + ').forEach(image => image.loading = "eager")');
          assert.equal(await govt.evaluate('Array.from(' + images + ').filter(image => image.naturalWidth > 0).length'), count);
          assert.equal(await govt.evaluate(photoStrip + '.querySelectorAll("img").length'), Math.min(count, 4));
        }, 'All citizen photo thumbnails render on ' + road);
        await noOverflow(govt);
        const opener = photoButton(photoStrip);
        await govt.evaluate(opener + '.focus()');
        await govt.click(opener);
        await govt.has('1 of ' + count, dialog);
        assert.equal(await govt.evaluate(dialog + '.matches(":modal")'), true);
        assert.ok(await govt.evaluate('(() => {const modal = ' + dialog + ';const bounds = modal.getBoundingClientRect();return bounds.width <= innerWidth && modal.scrollWidth <= modal.clientWidth && [...modal.querySelectorAll("button")].every(button=>button.getBoundingClientRect().bottom<=innerHeight);})()'));
        assert.equal(await govt.evaluate('getComputedStyle(' + dialog + '.querySelector("img")).objectFit'), 'contain');
        await govt.has('Aarav Sharma', dialog);
        await govt.press('Next', dialog);
        await govt.has('2 of ' + count, dialog);
        await pressKey('ArrowLeft', 37);
        await govt.has('1 of ' + count, dialog);
        await pressKey('ArrowRight', 39);
        await govt.has('2 of ' + count, dialog);
        await govt.press('Previous', dialog);
        await govt.has('1 of ' + count, dialog);
        await pressKey('Escape', 27);
        await eventually(async () => assert.equal(await govt.evaluate('Boolean(' + dialog + ')'), false), 'Escape closes the lightbox');
        assert.equal(await govt.evaluate('document.activeElement === ' + opener), true);
        await govt.click(photoButton(photoGallery));
        await govt.press('Close', dialog);
      }
    }
  }
  await govt.viewport(1440);
  await govt.click(selector('button[aria-label="Switch to light mode"]'));
  await govt.click(clusterButton('Koramangala 80ft'));
  await govt.press(photoTab(6), govtInspector);
  console.log('PASS citizen photo counts and grids across three clusters, both themes and viewports, plus button and keyboard lightbox navigation');
  await govt.set('select[aria-label="Ward boundaries"]', 'bbmp');
  await govt.has('225 ward boundaries loaded');
  await govt.set('select[aria-label="Ward boundaries"]', 'gba');
  await govt.press('Add Dig-Once Utility Zone');
  assert.ok(await govt.evaluate(dialog + '.matches(":modal")'));
  const fields = { agency:'Metro QA', work_type:'QA trench', scheduled_date:'2030-01-20', advice:'Coordinate before repaving', lat:'12.94', lng:'77.65', radius:'90' };
  for (const [name, value] of Object.entries(fields)) await govt.set('dialog [name=' + name + ']', value);
  await govt.press('Save utility zone');
  await govt.has('Delete Metro QA', dialog);
  assert.ok((await json('/geo/dig-once')).features.some(({properties}) => properties.agency === 'Metro QA'));
  await govt.press('Delete Metro QA');
  await eventually(async () => assert.equal(await govt.evaluate(dialog + '.innerText.includes("Delete Metro QA")'), false), 'Deleted zone disappears');
  await govt.press('Close', dialog);
  assert.equal((await json('/geo/dig-once')).features.length, 2);
  console.log('PASS live GBA/BBMP layers and Dig-Once editor');

  const original = (await json('/clusters?view=summary')).find(({ road_name }) => road_name.includes('Koramangala 80ft'));
  await citizen.send('Page.bringToFront');
  await citizen.navigate('/citizen');
  await citizen.press('Continue with Demo Account');
  await citizen.has('Report a road issue');
  await citizen.press('ಕನ್ನಡ');
  await citizen.has('ನಮ್ಮ ರಸ್ತೆಗಳು.');
  await citizen.press('EN');
  await citizen.has('Your streets.');
  const photo = await photograph(citizen, 'citizen-street-camera.jpg', original, hero, 'Submit report', 'Merged into 40m Cluster (+1 Upvote)');
  const clustered = await json('/clusters/' + original.id);
  assert.equal(clustered.report_count, 7);
  assert.equal(clustered.corridor_escalated, true);
  assert.ok(clustered.dig_once_conflict);
  assert.equal(clustered.geocode_source, offline ? 'fallback' : 'live');
  if (!offline) assert.ok(clustered.road_name && !clustered.road_name.includes('Sony World'));
  await hasFrame('REPORT_CREATED', ({cluster_id}) => cluster_id === original.id);
  await govt.has('7 upvotes');
  await govt.has(photoTab(7), govtInspector);
  const [latestPhoto] = await json('/clusters/' + original.id + '/reports');
  assert.match(latestPhoto.watermark_hash, /^[A-F0-9]{12}$/);
  await eventually(async () => {
    assert.equal(await govt.evaluate(photoButton(photoGallery) + '?.dataset.photoId'), latestPhoto.id);
    assert.ok(await govt.evaluate(photoButton(photoGallery) + '?.querySelector("img").naturalWidth > 0'));
  }, 'Latest citizen capture is the first photo without reloading /govt');
  await govt.has('Verified capture', photoGallery);
  await govt.press('Agnes AI Brief', govtInspector);
  console.log('PASS browser camera report appears first in the open government gallery over WebSockets');
  const citizenAuth = await json('/auth/demo-login', { body: { role: 'citizen' } });
  const flyover = await json('/reports', { token: citizenAuth.token, want: 201, body: { elevation_type: 'flyover', defect_type: 'pothole', severity: 'low', estimated_area_m2: 1,
    capture: { lat: original.center_lat, lng: original.center_lng, camera_locked: true, captured_at: new Date().toISOString(), image_data_url: photo } } });
  assert.notEqual(flyover.cluster.id, original.id);
  assert.equal(flyover.cluster.elevation_type, 'flyover');
  console.log('PASS camera and GPS report, geocoder ' + clustered.geocode_source + ', 40m merge, elevation split and government live update');

  await govt.send('Page.bringToFront');
  await govt.press('Fast-Forward +49h (SLA Escalation)');
  await govt.has('Auto-Escalated to Zonal Commissioner');
  await govt.has('Auto-Upgraded to Full Road Resurfacing');
  await hasFrame('SLA_ESCALATED', ({cluster_id}) => cluster_id === original.id);
  await govt.press('Analyze', govtInspector);
  await govt.has('BBMP rate-card estimate');
  for (let retry = 0; !offline && retry < 2; retry++) {
    if ((await json('/health')).provider_status.weather === 'live') break;
    const completed = requests.filter(({ path }) => path === '/api/clusters/' + original.id + '/analyze').length;
    await govt.press('Refresh Brief', govtInspector);
    await eventually(() => assert.ok(requests.filter(({ path }) => path === '/api/clusters/' + original.id + '/analyze').length > completed), 'Forecast refresh response');
  }
  const { ai_brief: brief } = await json('/clusters/' + original.id);
  assert.equal(brief.repair_type, 'cold_mix_patch');
  assert.equal(brief.suggested_budget_max, Number((brief.estimated_area_m2 * brief.unit_rate_inr * 1.08).toFixed(2)));
  assert.equal(brief.monsoon_buffer_days, (brief.weather_advisory.match(/\d{4}-\d{2}-\d{2}/g) ?? []).length);
  assert.equal((await json('/health')).provider_status.weather, offline ? 'fallback' : 'live');
  await govt.has(brief.rate_card_formula);
  await govt.press('Human Sign-Off: Approve & Publish Micro-Tender', govtInspector);
  const tender = await eventually(async () => {
    const info = await json('/clusters/' + original.id);
    assert.equal(info.tender?.status, 'open');
    return info.tender;
  }, 'Published tender');
  console.log('PASS SLA pulse, corridor, Dig-Once mitigation, grounded budget, and forecast buffer of ' + brief.monsoon_buffer_days + ' days');

  await citizen.send('Page.bringToFront');
  await citizen.navigate('/contractor');
  await citizen.press('Continue with Demo Account');
  await citizen.has('Tier-2 access required');
  assert.ok(await citizen.evaluate('Boolean(' + selector('button[aria-label="Corridor Resurfacing (Tier 2+)"]') + ')'));
  await eventually(async () => assert.ok(await citizen.evaluate('Boolean(' + selector('svg[aria-label="Trust Score 70 out of 100"]') + ')')), 'Tier 1 trust gauge');
  await citizen.press('Deccan Roadways Pvt Ltd');
  await eventually(async () => assert.ok(await citizen.evaluate('Boolean(' + selector('svg[aria-label="Trust Score 91 out of 100"]') + ')')), 'Tier 2 trust gauge');
  assert.equal(await citizen.evaluate('document.body.innerText.includes("Tier-2 access required")'), false);
  const listing = cardWith(clustered.road_name, selector('[aria-labelledby=marketplace]'));
  await citizen.press('Prepare bid', listing);
  await citizen.set('dialog input[type=number]', '100');
  await citizen.has('Low-Ball Abandonment Risk Flagged', dialog);
  await citizen.set('dialog input[type=number]', String(tender.budget_max));
  await citizen.has('97.75 / 100', dialog);
  await citizen.press('Submit bid', dialog);
  await hasFrame('BID_PLACED', ({tender_id}) => tender_id === tender.id);
  await govt.press('Bids (60/25/15)', govtInspector);
  await govt.has('Deccan Roadways Pvt Ltd', govtInspector);
  await govt.press('Award Tender & Release 30% Mobilization', govtInspector);
  await hasFrame('ESCROW_RELEASED', ({tender_id,stage}) => tender_id === tender.id && stage === 'mobilization_30');
  console.log('PASS tier switching, risk warning, live 60/25/15 bid and 30% mobilization');

  const jobs = selector('[aria-labelledby=contractor-jobs]');
  await citizen.press('Open proof studio', cardWith(clustered.road_name, jobs));
  await citizen.press('Upload photos', dialog);
  await citizen.press('Use job location for demo', dialog);
  for (const [index, name] of ['citizen-street-camera.jpg','citizen-warranty-camera.jpg'].entries()) {
    const { root } = await citizen.send('DOM.getDocument');
    const { nodeIds } = await citizen.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'dialog input[type=file]' });
    await citizen.send('DOM.setFileInputFiles', { nodeId: nodeIds[index], files: [join(repo, 'client/public/images', name)] });
    await delay(150);
  }
  await citizen.press('Verify and submit proof', dialog);
  await citizen.has('Proof verified · Pending Ward Engineer approval', dialog);
  const submitted = await json('/clusters/' + original.id);
  const confidence = submitted.milestones.find(({stage}) => stage === 'completion_50').bg_match_confidence;
  assert.ok(confidence > .75);
  await drag(citizen, 390);
  await drag(citizen, 1440);
  await citizen.press('Close', dialog);
  await govt.press('Escrow & Proof', govtInspector);
  await govt.press('Approve Proof & Release 50% Completion', govtInspector);
  await hasFrame('ESCROW_RELEASED', ({tender_id,stage}) => tender_id === tender.id && stage === 'completion_50');
  const held = await json('/clusters/' + original.id);
  assert.equal(held.status, 'warranty_hold');
  assert.equal(Date.parse(held.warranty.warranty_ends_at) - Date.parse(held.warranty.started_at), 60 * 86400000);
  await govt.has('Warranty hold', govtInspector);
  await govt.press('Jump to Day 50 (Warranty Audit)');
  await hasFrame('WARRANTY_TRIGGERED', ({tender_id}) => tender_id === tender.id);
  console.log('PASS real multipart match ' + (confidence * 100).toFixed(1) + '%, touch and mouse, 50% release and Day-50 unlock');

  await citizen.viewport(390);
  await citizen.navigate('/citizen#citizen-warranty');
  await citizen.press('Continue with Demo Account');
  const audit = cardWith(clustered.road_name, selector('#citizen-warranty'));
  await photograph(citizen, 'citizen-warranty-camera.jpg', held, audit, 'Submit warranty photo', '20% Warranty Payout Released');
  await citizen.has('increased to 94/100');
  await hasFrame('ESCROW_RELEASED', ({tender_id,stage}) => tender_id === tender.id && stage === 'warranty_20');
  const completed = await json('/clusters/' + original.id);
  assert.equal(completed.status, 'closed');
  assert.deepEqual(completed.milestones.map(({status}) => status), ['released','released','released']);
  await citizen.navigate('/contractor');
  await citizen.press('Continue with Demo Account');
  await citizen.press('Deccan Roadways Pvt Ltd');
  await eventually(async () => assert.ok(await citizen.evaluate('Boolean(' + selector('svg[aria-label="Trust Score 94 out of 100"]') + ')')), 'Updated contractor trust');

  await json('/demo/reset', { token: citizenAuth.token, body: {}, want: 403 });
  await govt.press('Reset Demo Data');
  await govt.has('5 fresh clusters restored');
  await hasFrame('DEMO_RESET', ({cluster_count}) => cluster_count === 5);
  await citizen.has('Indiranagar 100ft Road');
  await eventually(async () => assert.ok(await citizen.evaluate('Boolean(' + selector('svg[aria-label="Trust Score 91 out of 100"]') + ')')), 'Reset propagated to contractor');
  const disk = JSON.parse(await readFile(ledgerFile, 'utf8'));
  assert.equal(Object.keys(disk.clusters).length, 5);
  assert.equal(Object.keys(disk.reports).length, 17);
  assert.equal(Object.keys(disk.milestones).length, 6);
  assert.equal(Object.keys(disk.dig_once_zones).length, 2);
  assert.equal(disk.clusters[original.id].sla_escalated, false);
  assert.equal(disk.clusters[original.id].status, 'pending_review');
  assert.equal(disk.clusters[original.id].ai_brief?.summary, undefined);
  assert.deepEqual(failures, []);
  console.log('PASS final 20% release, Trust 91 → 94, protected reset, fresh JSON ledger, and zero browser console or network errors');
} finally {
  sessions.forEach((session) => session.close());
  for (const child of children.reverse()) {
    if (child.pid && child.exitCode === null) {
      const exited = new Promise((resolveExit) => child.once('exit', resolveExit));
      child.kill();
      await Promise.race([exited, delay(1800)]);
    }
  }
  if (fixture) await fixture.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 }).catch((error) => console.warn(basename(temp) + ': ' + error.code));
}
