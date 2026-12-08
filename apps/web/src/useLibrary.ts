import { useEffect, useState } from "react";
import { getLibrary, isLibraryLoaded, refreshLibrary, subscribeLibrary, type LibraryState } from "./api";

export function useLibrary(): LibraryState {
  const [, bump] = useState(0);
  useEffect(() => {
    const unsub = subscribeLibrary(() => bump((n) => n + 1));
    if (!isLibraryLoaded()) refreshLibrary().catch(() => {});
    return unsub;
  }, []);
  return getLibrary();
}
