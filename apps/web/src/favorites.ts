// Favorites are shared between all views through the library refresh. A series
// uses the same source key as its metadata; a lesson uses its stable uid.

import { getLibrary, postJson, refreshLibrary, type CatalogLesson, type Video } from "./api";
import { notify, notifyError } from "./ui/notify";
import type { RowAction } from "./ui/icons";

export type FavoriteType = "series" | "lesson";

export function catalogSeriesFavoriteKey(sectionTitle: string, seriesTitle: string) {
  return `catalog:${sectionTitle}||${seriesTitle}`;
}

export function localSeriesFavoriteKey(seriesTitle: string) {
  return `local:${seriesTitle}`;
}

export function playlistFavoriteKey(playlistId: number) {
  return `playlist:${playlistId}`;
}

export function lessonFavoriteKey(lesson: CatalogLesson | Video) {
  // A uid is registered before either catalog or local lessons reach the UI.
  // The fallback lets an older, partially loaded response remain usable.
  if (lesson.uid) return lesson.uid;
  return "id" in lesson ? `local-file:${lesson.id}` : `catalog-url:${lesson.url}`;
}

export function isFavorite(type: FavoriteType, key: string) {
  const favorites = getLibrary().favorites;
  return (type === "series" ? favorites.series : favorites.lessons).includes(key);
}

export function favoritesFirst<T>(items: readonly T[], keyFor: (item: T) => string, type: FavoriteType) {
  return items
    .map((item, index) => ({ item, index, favorite: isFavorite(type, keyFor(item)) }))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.index - b.index)
    .map(({ item }) => item);
}

export async function toggleFavorite(type: FavoriteType, key: string) {
  const favorite = !isFavorite(type, key);
  try {
    await postJson("/api/favorites", { type, key, favorite });
    await refreshLibrary();
    notify(favorite ? "נוסף למועדפים" : "הוסר מהמועדפים");
  } catch (error) {
    notifyError(error instanceof Error ? error.message : "עדכון המועדפים נכשל");
  }
}

export function favoriteAction(type: FavoriteType, key: string): RowAction {
  const active = isFavorite(type, key);
  return {
    label: active ? "הסר מהמועדפים" : "הוסף למועדפים",
    icon: "star",
    active,
    favorite: true,
    run: () => toggleFavorite(type, key),
  };
}
