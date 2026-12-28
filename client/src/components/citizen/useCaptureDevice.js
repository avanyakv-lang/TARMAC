import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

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
    if (typeof active.watch === 'string') {
      Geolocation.clearWatch({ id: active.watch }).catch((error) => console.error('Location watch could not be cleared:', error));
    } else if (active.watch !== undefined) navigator.geolocation?.clearWatch(active.watch);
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
      return Promise.resolve();
    }
    update({ camera: 'pending', cameraError: null, stream: null });
    return requestCamera()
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

    const cameraRequest = startCamera();
    if (Capacitor.isNativePlatform()) {
      cameraRequest.finally(() => {
        if (active.session !== session) return;
        Geolocation.requestPermissions()
          .then(({ location }) => {
            if (active.session !== session) return;
            if (location !== 'granted') {
              update({ gpsError: true });
              return;
            }
            return Geolocation.watchPosition({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }, (position, error) => {
              if (active.session !== session) return;
              if (error || !position) {
                update({ gpsError: true });
                return;
              }
              update({ gps: gpsFix(position.coords, position.timestamp), gpsError: false });
            }).then((watch) => {
              if (active.session === session) active.watch = watch;
              else Geolocation.clearWatch({ id: watch }).catch((error) => console.error('Stale location watch could not be cleared:', error));
            });
          }).catch(() => {
            if (active.session === session) update({ gpsError: true });
          });
      });
    } else if (navigator.geolocation) {
      active.watch = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
        if (active.session === session) {
          update({ gps: gpsFix(coords, timestamp), gpsError: false });
        }
      }, () => {
        if (active.session === session) update({ gpsError: true });
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    } else update({ gpsError: true });
  }, [release, startCamera, update]);

  const refreshGps = useCallback(() => new Promise((resolve, reject) => {
    const active = resources.current;
    const session = active.session;
    if (Capacitor.isNativePlatform()) {
      Geolocation.getCurrentPosition({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }).then((position) => {
        if (active.session !== session) {
          reject(new DOMException('Location request was cancelled', 'AbortError'));
          return;
        }
        const gps = gpsFix(position.coords, position.timestamp);
        update({ gps, gpsError: false });
        resolve(gps);
      }).catch((error) => {
        if (active.session === session) update({ gpsError: true });
        reject(normalizeLocationError(error));
      });
      return;
    }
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

function normalizeLocationError(error) {
  if (typeof error?.code === 'number') return error;
  const pluginCode = String(error?.code ?? '');
  const code = pluginCode === 'OS-PLUG-GLOC-0003' ? 1
    : pluginCode === 'OS-PLUG-GLOC-0010' ? 3 : 2;
  return Object.assign(new Error(error?.message || 'Location is unavailable'), { code });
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
