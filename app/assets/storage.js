(() => {
  let opening;
  const empty = () => ({ items: [], boxes: [] });

  function database() {
    opening ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('pocket-wardrobe', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('store');
        request.result.createObjectStore('photos');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return opening;
  }

  async function read(store, key) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function save(state, photoUpdate) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['store', 'photos'], 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('无法保存衣橱数据'));
      tx.objectStore('store').put(state, 'state');
      if (photoUpdate) {
        const photos = tx.objectStore('photos');
        if (photoUpdate.blob) photos.put(photoUpdate.blob, photoUpdate.id);
        else photos.delete(photoUpdate.id);
      }
    });
  }

  async function photoRecord(id) {
    const value = await read('photos', id);
    return value instanceof Blob ? { original: value, cutout: null, useCutout: false } : value;
  }

  async function snapshot() {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['store', 'photos']);
      const photos = new Map();
      const current = tx.objectStore('store').get('state');
      let state;
      current.onsuccess = () => {
        state = current.result ?? empty();
        const store = tx.objectStore('photos');
        for (const { id } of state.items) {
          const request = store.get(id);
          request.onsuccess = () => { if (request.result) photos.set(id, request.result); };
        }
      };
      tx.oncomplete = () => resolve({ state, photos });
      tx.onabort = () => reject(tx.error || new Error('无法读取衣橱备份'));
    });
  }

  async function mergeBackup(merge) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['store', 'photos'], 'readwrite');
      const store = tx.objectStore('store');
      const current = store.get('state');
      let result;
      let error;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(error || tx.error || new Error('无法导入衣橱备份'));
      current.onsuccess = () => {
        try {
          result = merge(current.result ?? empty());
          store.put(result.state, 'state');
          const photos = tx.objectStore('photos');
          for (const [id, photo] of result.photos) photos.put(photo, id);
        } catch (failure) {
          error = failure;
          tx.abort();
        }
      };
    });
  }

  window.WardrobeStorage = {
    load: async () => (await read('store', 'state')) ?? empty(),
    photoRecord,
    photo: async id => {
      const photo = await photoRecord(id);
      return photo?.useCutout ? photo.cutout : photo?.original;
    },
    save,
    snapshot,
    mergeBackup
  };
})();
