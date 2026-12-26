import { gliderFragment, sharedGlider } from './glider-plans.js';

// The last aircraft that flew stays in custom.glider.v1. Opening a link is
// read-only until an edit, and reloading that link resumes its own edits.
const key='custom.glider.draft.v1';
export function designDraft(storage) {
  let saved, transient=false, source;
  function read() {
    if (!transient) {
      try { saved=JSON.parse(storage().getItem(key)); }
      catch { /* keep the last in-memory edit */ }
    }
    return saved;
  }
  function write(record) {
    saved=record;
    try {
      if (record) storage().setItem(key,JSON.stringify(record));
      else storage().removeItem(key);
      transient=false;
    } catch { transient=true; }
  }
  return {
    open(shared) {
      const record=read();
      const incoming=shared && gliderFragment(shared);
      source=incoming || record?.source;
      if (incoming && record?.source!==incoming) return null;
      return sharedGlider(record?.code);
    },
    save(draft) {
      write({code:gliderFragment(draft),source});
      return !transient;
    },
    clear(draft) {
      // A different tab may have saved another design during launch.
      if (read()?.code===gliderFragment(draft)) write(null);
    },
    get transient() { return transient; },
  };
}
