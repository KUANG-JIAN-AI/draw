// Online aggregates keep live monitoring independent of the recording length.
export function accumulator() {
  let n = 0, hits = 0, valid = 0, sum = 0, latency = 0, first, last;
  let errors = 0, absolute = 0, squared = 0, previous, steps = 0, movement = 0;
  return {
    add(p) {
      first ??= p.time;
      last = p.time;
      n++;
      hits += Number(p.detected);
      latency += p.ms;
      if (p.cm != null) {
        sum += p.cm;
        valid++;
        if (p.actual > 0) {
          const e = p.cm - p.actual;
          errors++;
          absolute += Math.abs(e);
          squared += e * e;
        }
      }
      if (previous && p.x != null && p.time - previous.time < 500) {
        movement += (p.x - previous.x) ** 2 + (p.y - previous.y) ** 2;
        steps++;
      }
      previous = p.x != null ? p : null;
    },
    read() {
      return {
        n, valid, seconds: (last - first) / 1000,
        fps: last > first ? (n - 1) * 1000 / (last - first) : null,
        rate: n ? hits * 100 / n : null, ms: n ? latency / n : null,
        cm: valid ? sum / valid : null, mae: errors ? absolute / errors : null,
        rmse: errors ? Math.sqrt(squared / errors) : null,
        motion: steps ? Math.sqrt(movement / steps) : null,
      };
    },
  };
}

export function openArchive() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("airdraw-experiments", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("runs", { keyPath: "id" });
      request.result.createObjectStore("chunks");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      function read(store, range) {
        return new Promise((resolve, reject) => {
          const query = db.transaction(store).objectStore(store).getAll(range);
          query.onsuccess = () => resolve(query.result);
          query.onerror = () => reject(query.error);
        });
      }
      resolve({
        list: () => read("runs"),
        load: async id => (await read("chunks", IDBKeyRange.bound([id, 0], [id, Infinity]))).flat(),
        save(run, offset, points) {
          return new Promise((resolve, reject) => {
            const tx = db.transaction(["runs", "chunks"], "readwrite");
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
            tx.objectStore("runs").put(run);
            if (points.length) tx.objectStore("chunks").put(points, [run.id, offset]);
          });
        },
      });
    };
  });
}
