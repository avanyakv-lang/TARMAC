import { isAndroidApp } from '../../utils/platform.js';
import { useCallback, useEffect, useRef, useState } from 'react';

const initial = { stream: null, camera: 'idle', gps: null, gpsError: false, bearing: null, gyro: false };

export function useCaptureDevice() {
  const [state, setState] = useState(initial);
  const resources = useRef({ session: 0, camera: 0 });

  const update = useCallback((patch) => setState((current) => ({ ...current, ...patch })), []);

  const stopCamera = useCallback(() => {
    const active = resources.current;
    active.camera += 1;
    active.stream?.getTracks().forEach((track) => track.stop());
    active.stream = null;
  }, []);

  const release = useCallback(() => {
    const active = resources.current;
    active.session += 1;
    stopCamera();
    if (active.watch !== undefined) navigator.geolocation?.clearWatch(active.watch);
    active.watch = undefined;
    active.removeSensors?.();
    active.removeSensors = undefined;
  }, [stopCamera]);

  const startCamera = useCallback(() => {
    stopCamera();
    const active = resources.current;
    const attempt = active.camera;
    if (!navigator.mediaDevices?.getUserMedia) {
      update({ camera: window.isSecureContext ? 'unavailable' : 'insecure', stream: null });
      return;
    }
    update({ camera: 'pending', stream: null });
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } })
      .then((stream) => {
        if (active.camera !== attempt) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        active.stream = stream;
        stream.getVideoTracks().forEach((track) => track.addEventListener('ended', () => {
          if (active.camera === attempt) update({ camera: 'unavailable', stream: null });
        }, { once: true }));
        update({ camera: 'ready', stream });
      })
      .catch(() => {
        if (active.camera === attempt) update({ camera: 'unavailable', stream: null });
      });
  }, [stopCamera, update]);

  const open = useCallback(() => {
    release();
    setState(initial);
    const active = resources.current;
    const session = active.session;
    const orientation = window.DeviceOrientationEvent;
    const motion = window.DeviceMotionEvent;

    const onBearing = (event) => {
      const degrees = event.webkitCompassHeading ?? (event.absolute && Number.isFinite(event.alpha) ? 360 - event.alpha : null);
      if (Number.isFinite(degrees) && degrees >= 0) update({ bearing: degrees % 360 });
    };
    const onMotion = (event) => {
      const rotation = event.rotationRate;
      if (!Number.isFinite(rotation?.alpha) && !Number.isFinite(rotation?.beta) && !Number.isFinite(rotation?.gamma)) return;
      update({ gyro: true });
      window.removeEventListener('devicemotion', onMotion);
    };

    // Keep permission calls in this synchronous click stack for iOS.
    sensorPermission(orientation, true).then((granted) => {
      if (granted && active.session === session) {
        window.addEventListener('deviceorientationabsolute', onBearing);
        window.addEventListener('deviceorientation', onBearing);
      }
    });
    sensorPermission(motion).then((granted) => {
      if (granted && active.session === session) window.addEventListener('devicemotion', onMotion);
    });
    active.removeSensors = () => {
      window.removeEventListener('deviceorientationabsolute', onBearing);
      window.removeEventListener('deviceorientation', onBearing);
      window.removeEventListener('devicemotion', onMotion);
    };

    // The Android permission launcher can only handle one system prompt at a time.
    const cameraRequest = startCamera();
    function trackLocation() {
      if (active.session !== session) return;
      if (navigator.geolocation) {
        active.watch = navigator.geolocation.watchPosition(({ coords }) => {
          if (active.session === session) {
            update({ gps: { lat: coords.latitude, lng: coords.longitude, accuracy_m: coords.accuracy }, gpsError: false });
          }
        }, () => {
          if (active.session === session) update({ gpsError: true, gps: null });
        }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 8000 });
      } else update({ gpsError: true });
    }
    if (isAndroidApp) Promise.resolve(cameraRequest).then(trackLocation);
    else trackLocation();
  }, [release, startCamera, update]);

  const suspendCamera = useCallback(() => {
    stopCamera();
    update({ stream: null, camera: 'idle' });
  }, [stopCamera, update]);

  useEffect(() => release, [release]);

  return { ...state, open, release, startCamera, suspendCamera };
}

function sensorPermission(sensor, absolute) {
  try {
    if (typeof sensor?.requestPermission === 'function') {
      return Promise.resolve(absolute ? sensor.requestPermission(true) : sensor.requestPermission())
        .then((value) => value === 'granted', () => false);
    }
    return Promise.resolve(Boolean(sensor));
  } catch {
    return Promise.resolve(false);
  }
}
