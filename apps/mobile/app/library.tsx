import { useLocalSearchParams } from "expo-router";
import { isTab, LibraryScreen } from "../components/LibraryScreen";

// Owner, 2026-12-03: Library, opened from Profile (ADR-0064), on Saved unless a link
// names its tab (`?tab=audio`, as the web's /library takes it).
export default function LibraryRoute() {
  const { tab } = useLocalSearchParams();
  return (
    <LibraryScreen
      initial={typeof tab === "string" && isTab(tab) ? tab : "saved"}
    />
  );
}
