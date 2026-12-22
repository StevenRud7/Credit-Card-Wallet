import { Screen } from "@/ui/screen";
import { EmptyState } from "@/ui/states";

/** Temporary screen body while a feature is being built. */
export function Placeholder({ title }: { title: string }) {
  return (
    <Screen>
      <EmptyState
        icon={{ ios: "hammer", android: "construction" }}
        title={title}
        message="Coming in this phase."
      />
    </Screen>
  );
}
