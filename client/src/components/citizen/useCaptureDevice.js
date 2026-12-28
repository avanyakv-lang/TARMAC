import { isAndroidApp } from '../../utils/platform.js';
import { useCallback, useEffect, useRef, useState } from 'react';

const initial = { stream: null, camera: 'idle', cameraError: null, gps: null, gpsError: false, bearing: null, gyro: false };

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
      const cameraError = window.isSecureContext ? 'cameraUnavailable' : 'cameraSecure';
      update({ camera: window.isSecureContext ? 'unavailable' : 'insecure', cameraError, stream: null });
      return;
    }
    update({ camera: 'pending', cameraError: null, stream: null });
    requestCamera()
      .then((stream) => {
        if (active.camera !== attempt) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (stream.getVideoTracks().length === 0) {
          stream.getTracks().forEach((track) => track.stop());
          update({ camera: 'unavailable', cameraError: 'cameraNotFound', stream: null });
          return;
        }
        active.stream = stream;
        stream.getVideoTracks().forEach((track) => track.addEventListener('ended', () => {
          if (active.camera === attempt) update({ camera: 'unavailable', cameraError: 'cameraEnded', stream: null });
        }, { once: true }));
        update({ camera: 'ready', stream });
      })
      .catch((error) => {
        if (active.camera === attempt) update({
          camera: window.isSecureContext ? 'unavailable' : 'insecure',
          cameraError: cameraErrorKey(error),
          stream: null,
        });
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
        active.watch = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
          if (active.session === session) {
            update({ gps: gpsFix(coords, timestamp), gpsError: false });
          }
        }, () => {
          if (active.session === session) update({ gpsError: true, gps: null });
        }, { enableHighAccuracy: true, maximumAge: isAndroidApp ? 5000 : 0, timeout: isAndroidApp ? 8000 : 15000 });
      } else update({ gpsError: true });
    }
    if (isAndroidApp) Promise.resolve(cameraRequest).then(trackLocation);
    else trackLocation();
  }, [release, startCamera, update]);

  const refreshGps = useCallback(() => new Promise((resolve, reject) => {
    const active = resources.current;
    const session = active.session;
    if (!navigator.geolocation) {
      update({ gpsError: true });
      reject(Object.assign(new Error('Geolocation is unavailable'), { code: 2 }));
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords, timestamp }) => {
      if (active.session !== session) {
        reject(new DOMException('Location request was cancelled', 'AbortError'));
        return;
      }
      const gps = gpsFix(coords, timestamp);
      update({ gps, gpsError: false });
      resolve(gps);
    }, (error) => {
      if (active.session === session) update({ gpsError: true });
      reject(error);
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }), [update]);

  const suspendCamera = useCallback(() => {
    stopCamera();
    update({ stream: null, camera: 'idle' });
  }, [stopCamera, update]);

  useEffect(() => release, [release]);

  return { ...state, open, release, refreshGps, startCamera, suspendCamera };
}

async function requestCamera() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (error) {
    if (error?.name !== 'OverconstrainedError' && error?.name !== 'ConstraintNotSatisfiedError') throw error;
    return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
  }
}

function cameraErrorKey(error) {
  if (!window.isSecureContext || error?.name === 'SecurityError') return 'cameraSecure';
  if (error?.name === 'NotAllowedError') return 'cameraPermission';
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') return 'cameraNotFound';
  if (error?.name === 'NotReadableError' || error?.name === 'AbortError') return 'cameraBusy';
  return 'cameraUnavailable';
}

function gpsFix(coords, timestamp) {
  return {
    lat: coords.latitude,
    lng: coords.longitude,
    accuracy_m: coords.accuracy,
    captured_at: new Date(Number.isFinite(timestamp) ? timestamp : Date.now()).toISOString(),
  };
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
