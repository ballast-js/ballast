/** A store that keeps files in memory, for an app's tests */
import type { FileStore } from "./store.js";

export type MemoryStore = FileStore & {
  objects: Map<string, { body: Buffer; contentType: string; lastModified: Date }>;
  /** Stands in for the browser's PUT */
  upload(key: string, file: { contentType: string; size: number }): void;
};

export function memoryStore(prefix = "https://files.test/"): MemoryStore {
  const objects: MemoryStore["objects"] = new Map();
  const put = (key: string, body: Buffer, contentType: string) => {
    objects.set(key, { body, contentType, lastModified: new Date() });
  };

  return {
    objects,
    upload: (key, { contentType, size }) => put(key, Buffer.alloc(size), contentType),
    url: (key) => `${prefix}${key}`,
    keyFromUrl: (url) => (url.startsWith(prefix) ? url.slice(prefix.length) : null),
    presignUpload: async ({ key }) => `${prefix}${key}?signed`,
    head: async (key) => {
      const object = objects.get(key);
      return object ? { contentType: object.contentType, size: object.body.byteLength } : null;
    },
    get: async (key) => {
      const object = objects.get(key);
      if (!object) throw new Error(`Nothing stored at ${key}`);
      return object.body;
    },
    put: async ({ key, body, contentType }) => put(key, body, contentType),
    delete: async (key) => {
      objects.delete(key);
    },
    list: async (listPrefix) =>
      [...objects]
        .filter(([key]) => key.startsWith(listPrefix))
        .map(([key, { lastModified }]) => ({ key, lastModified })),
  };
}
