import { redirect } from "next/navigation";

// Owner, 2026-12-04: /home is another way to the home page, which lives at /.
export default function HomeAlias(): never {
  redirect("/");
}
