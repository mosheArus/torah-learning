// One drag-to-reorder wiring for every sortable list (playlist rows, the merge
// dialog), on @dnd-kit. Rows move live under the pointer; onReorder gets the
// final id order. The handle keeps row clicks as clicks — dragging arms only
// from the handle.

import type { ReactNode } from "react";
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Icon } from "./icons";

export function SortableList({
  ids,
  onReorder,
  children,
  disabled = false,
}: {
  ids: string[];
  onReorder: (ids: string[]) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (disabled || !over || active.id === over.id) return;
        const oldIndex = ids.indexOf(String(active.id));
        const newIndex = ids.indexOf(String(over.id));
        if (oldIndex < 0 || newIndex < 0) return;
        onReorder(arrayMove(ids, oldIndex, newIndex));
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

export function SortableRow({ id, children, label = "שיעור", disabled = false, move }: {
  id: string; children: ReactNode; label?: string; disabled?: boolean;
  move?: { index: number; total: number; onMove: (delta: number) => void };
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={"flex items-center gap-1 " + (isDragging ? "z-10 opacity-70" : "")}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        disabled={disabled}
        aria-label={`גרירה לשינוי סדר: ${label}`}
        title="גרירה לשינוי סדר"
        className="shrink-0 cursor-grab touch-none rounded p-1 text-(--muted) hover:text-(--foreground)"
      >
        <Icon name="drag" size={15} />
      </button>
      {move && <span className="flex shrink-0 flex-col text-(--muted)">
        {[-1, 1].map(delta => <button key={delta} type="button"
          aria-label={`${delta < 0 ? "העבר למעלה" : "העבר למטה"}: ${label}`}
          title={delta < 0 ? "העבר למעלה" : "העבר למטה"}
          disabled={disabled || (delta < 0 ? move.index === 0 : move.index === move.total - 1)}
          onClick={() => move.onMove(delta)}
          className="rounded px-1.5 text-[15px] leading-5 hover:bg-(--surface-secondary) disabled:opacity-25">{delta < 0 ? "↑" : "↓"}</button>)}
      </span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
