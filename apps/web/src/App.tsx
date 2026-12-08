import { useLearningSync } from './learning/useLearningSync';
import { lazy, Suspense, useMemo, useState } from "react";
import { SearchField, Input, Spinner, Toast } from "@heroui/react";
import { Sidebar } from "./components/Sidebar";
import { isLibraryLoaded } from "./api";
import { useLibrary } from "./useLibrary";
import { go, useRoute } from "./useRoute";
import { toggleTheme } from "./theme";
import { DialogHost } from "./ui/dialogs";
import { PlayerDock } from "./player/PlayerDock";
import { ManageView } from "./views/ManageView";
import { NotebookView } from "./views/NotebookView";
import { CatalogSectionView, CatalogSeriesView } from "./views/CatalogViews";
import { SearchView } from "./views/SearchView";
import { VideosView } from "./views/VideosView";
import { VideoLessonsView } from "./views/VideoLessonsView";
import { PlaylistView } from "./views/PlaylistView";
import { PlanView } from "./views/PlanView";
import { TracksView } from "./views/TracksView";
import { HomeView } from "./views/HomeView";
import { MyVoiceView } from "./myVoice/MyVoiceView";

const HelpView = lazy(() => import('./help/HelpView').then(m => ({ default: m.HelpView })));
const StudyAidsView = lazy(() => import('./aids/StudyAidsView').then(m => ({ default: m.StudyAidsView })));

const KnowledgeView = lazy(() => import('./knowledge/KnowledgeView').then(m => ({ default: m.KnowledgeView })));

function ViewOutlet() {
  const route = useRoute();

  switch (route.view) {
    case "section":
      return <CatalogSectionView sectionIndex={route.sectionIndex} />;
    case "series":
      return <CatalogSeriesView sectionIndex={route.sectionIndex} seriesIndex={route.seriesIndex} />;
    case "search":
      return <SearchView query={route.query} />;
    case "home":
      return <HomeView />;
    case "plan":
      return <PlanView />;
    case "tracks":
      return <TracksView />;
    case "videos":
      return <VideosView />;
    case "video-lessons":
      return <VideoLessonsView seriesIndex={route.seriesIndex} />;
    case "playlist":
      return <PlaylistView playlistId={route.playlistId} openPicker={route.openPicker} />;
    case "notes":
      return <NotebookView />;
    case "voice":
      return <MyVoiceView />;
    case "knowledge":
      return <Suspense fallback={<p className="p-8" role="status">טוען את מפת הידע…</p>}><KnowledgeView initialNodeId={route.nodeId} /></Suspense>;
    case "help":
      return <Suspense fallback={<p role="status" className="p-8">טוען מדריך…</p>}><HelpView initialTopic={route.topic} /></Suspense>;
    case "aids":
      return <Suspense fallback={<p role="status" className="p-8">טוען עזרים…</p>}><StudyAidsView initialAidId={route.aidId} /></Suspense>;
    case "manage":
      return <ManageView />;
    default:
      return <HomeView />;
  }
}

export default function App() {
  useLearningSync();
  const library = useLibrary();
  const loaded = isLibraryLoaded();
  const [query, setQuery] = useState("");

  const submitSearch = useMemo(
    () => () => {
      const q = query.trim();
      if (q) go({ view: "search", query: q });
    },
    [query]
  );

  return (
    <div className="flex h-full">
      <Sidebar catalog={library.catalog} onToggleTheme={toggleTheme} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-(--separator) px-6 py-3">
          <SearchField
            aria-label="חיפוש"
            value={query}
            onChange={setQuery}
            onSubmit={submitSearch}
            className="w-full max-w-md"
          >
            <Input placeholder="חיפוש בשיעורים ובתמלולים…" />
          </SearchField>
          {!loaded && <Spinner size="sm" aria-label="טוען" />}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ViewOutlet />
        </div>
        <PlayerDock />
      </main>
      <DialogHost />
      <Toast.Provider placement="bottom" />
    </div>
  );
}
