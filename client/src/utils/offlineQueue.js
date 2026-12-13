const databaseName = 'tarmac-citizen';
const storeName = 'report-outbox';
let databasePromise;
let flushPromise;

function openQueue() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' });
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          databasePromise = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Offline report queue is blocked'));
    }).catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

async function run(mode, operation) {
  const db = await openQueue();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = operation(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error);
  });
}

export async function readQueue(user) {
  const records = await run('readonly', (store) => store.getAll());
  // Legacy outbox entries were captured under the original demo citizen.
  return records.filter((item) => item.userId === user.id || (!item.userId && user.demo));
}
export const removeQueuedReport = (id) => run('readwrite', (store) => store.delete(id));

export function queueReport(report, userId) {
  return run('readwrite', (store) => store.put({
    id: report.id, userId, created: Date.now(), report: { ...report, offline_queued: true }, error: null,
  }));
}

export function flushReports(user, send, canRetry, onSynced) {
  if (!flushPromise) {
    flushPromise = (async () => {
      const records = await readQueue(user);
      for (const item of records.sort((a, b) => a.created - b.created)) {
        if (!navigator.onLine) break;
        if (item.error) continue;
        try {
          const result = await send(item.report);
          await removeQueuedReport(item.id);
          onSynced(result);
        } catch (error) {
          if (canRetry(error)) break;
          await run('readwrite', (store) => store.put({ ...item, error: error.status || 400, expired: /timestamp is outside/.test(error.message) }));
        }
      }
    })().finally(() => { flushPromise = undefined; });
  }
  return flushPromise;
}
