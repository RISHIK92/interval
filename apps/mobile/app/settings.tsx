import { ProfileScreen } from "../components/ProfileScreen";

// Owner, 2026-12-03: /settings is Profile opened on its Settings tab, for the links and
// notifications that land here.
export default function Settings() {
  return <ProfileScreen initial="settings" />;
}
