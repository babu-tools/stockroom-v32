// Project sites on the same github.io host share browser storage. Prefixing avoids
// accidental collisions between apps. It is not an access-control boundary.
export function storageKey(key:string, page=globalThis.location?.href) {
  if (!page) return key;
  const directory=new URL("./",page).pathname;
  return directory==="/"?key:directory+":"+key;
}
