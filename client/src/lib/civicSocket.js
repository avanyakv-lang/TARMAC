import { isAndroidApp } from '../utils/platform.js';
import { useEffect, useRef, useState } from 'react';
import { api } from './citizenApi.js';

const observers = new Set();
const pollMs = 5000;
let mode = 'offline';
let socket;
let poll;
let retry;
let retryDelay = 1000;
let probe;

function publishMode(next) {
  if (mode === next) return;
  mode = next;
  for (const observer of observers) observer.state(next);
}

function refreshObservers() {
  for (const observer of observers) observer.refresh();
}

function startPolling() {
  if (!observers.size || !navigator.onLine || poll) return;
  publishMode('polling');
  refreshObservers();
  poll = window.setInterval(refreshObservers, pollMs);
}

function stopPolling() {
  window.clearInterval(poll);
  poll = undefined;
}

function stopSocket() {
  if (!socket) return;
  const closing = socket;
  socket = undefined;
  closing.onmessage = null;
  closing.onclose = null;
  if (closing.readyState === WebSocket.CONNECTING) closing.onopen = () => closing.close();
  else closing.close();
}

function socketFailed() {
  startPolling();
  // A deployed endpoint that rejects upgrades stays on polling. Keep recovering
  // the local dev connection after a backend restart.
  if (import.meta.env.DEV && observers.size && navigator.onLine) {
    retry = window.setTimeout(() => { retry = undefined; openSocket(); }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 15000);
  }
}

function openSocket() {
  if (!observers.size || !navigator.onLine || socket) return;
  const url = new URL('/ws', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  let current;
  try { current = new WebSocket(url); }
  catch { socketFailed(); return; }
  socket = current;
  current.onopen = () => {
    retryDelay = 1000;
    stopPolling();
    publishMode('websocket');
    refreshObservers();
  };
  current.onmessage = ({ data }) => {
    if (typeof data !== 'string') return;
    let event;
    try { event = JSON.parse(data); } catch { return; }
    if (typeof event?.type !== 'string') return;
    for (const observer of observers) observer.message(event);
  };
  current.onclose = () => {
    socket = undefined;
    socketFailed();
  };
}

async function connect() {
  if (!observers.size || !navigator.onLine || socket || probe || poll || retry) return;
  if (isAndroidApp) {
    startPolling();
    return;
  }
  if (import.meta.env.DEV) {
    openSocket();
    return;
  }

  // Check capability before opening a socket so a serverless deployment never
  // generates a rejected upgrade in the browser console.
  const controller = new AbortController();
  probe = controller;
  try {
    const health = await api('/health', { signal: controller.signal, timeout: 5000 });
    if (controller.signal.aborted) return;
    if (health.realtime_transport === 'websocket') openSocket();
    else startPolling();
  } catch {
    if (!controller.signal.aborted) startPolling();
  } finally {
    if (probe === controller) probe = undefined;
  }
}

function disconnect() {
  probe?.abort();
  probe = undefined;
  window.clearTimeout(retry);
  retry = undefined;
  retryDelay = 1000;
  stopPolling();
  stopSocket();
  publishMode('offline');
}

function subscribe(observer) {
  const first = !observers.size;
  observers.add(observer);
  observer.state(mode);
  if (first) {
    window.addEventListener('online', connect);
    window.addEventListener('offline', disconnect);
    queueMicrotask(connect);
  }
  return () => {
    observers.delete(observer);
    if (observers.size) return;
    window.removeEventListener('online', connect);
    window.removeEventListener('offline', disconnect);
    disconnect();
  };
}

export function useCivicSocket({ onEvent, onConnect } = {}) {
  const [transport, setTransport] = useState(mode);
  const callbacks = useRef(null);
  useEffect(() => {
    callbacks.current = { onEvent, onConnect };
  }, [onEvent, onConnect]);
  useEffect(() => subscribe({
    state: setTransport,
    refresh: () => callbacks.current?.onConnect?.(),
    message: (event) => callbacks.current?.onEvent?.(event),
  }), []);
  return transport;
}
