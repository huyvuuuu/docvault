// IndexedDB docvault-sync, một object store kv
// openDatabase: mở (tạo store lần đầu)
// Small IndexedDB key-value store. A FileSystemDirectoryHandle can only be kept in IndexedDB.
const databaseName = "docvault-sync";
const storeName = "kv";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// run: mở DB, chạy một thao tác trong transaction, đóng DB
// Đổi callback onsuccess/onerror thành Promise
async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(database.transaction(storeName, mode).objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

// kvGet, kvSet, kvDelete
export const kvGet = <T>(key: string) => run<T | undefined>("readonly", (store) => store.get(key));
export const kvSet = (key: string, value: unknown) => run("readwrite", (store) => store.put(value, key));
export const kvDelete = (key: string) => run("readwrite", (store) => store.delete(key));
