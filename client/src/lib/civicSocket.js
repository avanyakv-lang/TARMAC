import { useEffect, useRef, useState } from 'react';

const observers = new Set();
let socket;
let retry;
let delay = 1000;
let connected = false;

function notifyState(value) {
  connected = value;
  for (const observer of observers) observer.state(value);
}

function connect() {
  if (socket || retry || !observers.size || !navigator.onLine) return;
  const url = new URL('/ws', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const current = new WebSocket(url);
  socket = current;
  current.onopen = () => {
    delay = 1000;
    notifyState(true);
    for (const observer of observers) observer.open();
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
    notifyState(false);
    if (observers.size && navigator.onLine) {
      retry = setTimeout(() => { retry = undefined; connect(); }, delay);
      delay = Math.min(delay * 2, 15000);
    }
  };
}

function subscribe(observer) {
  const first = !observers.size;
  observers.add(observer);
  observer.state(connected);
  if (first) {
    window.addEventListener('online', connect);
    queueMicrotask(connect);
  }
  return () => {
    observers.delete(observer);
    if (observers.size) return;
    window.removeEventListener('online', connect);
    clearTimeout(retry);
    retry = undefined;
    if (socket) {
      const closing = socket;
      closing.onmessage = null;
      closing.onclose = null;
      if (closing.readyState === WebSocket.CONNECTING) closing.onopen = () => closing.close();
      else closing.close();
      socket = undefined;
    }
    delay = 1000;
    connected = false;
  };
}

export function useCivicSocket({ onEvent, onConnect } = {}) {
  const [live, setLive] = useState(connected);
  const callbacks = useRef(null);

  useEffect(() => {
    callbacks.current = { onEvent, onConnect };
  }, [onEvent, onConnect]);
  useEffect(() => subscribe({
    state: setLive,
    open: () => callbacks.current?.onConnect?.(),
    message: (event) => callbacks.current?.onEvent?.(event),
  }), []);
  return live;
}
