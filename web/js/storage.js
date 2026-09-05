import { validateSession } from './session.js';
let database;
function open() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('korpis-writing-desk', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sessions');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Close other Korpis tabs and reload.'));
    request.onsuccess = () => resolve(request.result);
  }).catch((error) => { database = undefined; throw error; });
  return database;
}
export async function loadSession() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = db.transaction('sessions').objectStore('sessions').get('current');
    request.onsuccess = () => {
      try { resolve(request.result ? validateSession(request.result) : null); } catch (error) { reject(error); }
    };
    request.onerror = () => reject(request.error);
  });
}
export async function saveSession(session) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('sessions', 'readwrite');
    transaction.objectStore('sessions').put(session, 'current');
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Save cancelled.'));
  });
}
