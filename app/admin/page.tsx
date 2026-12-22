import { AdminPanel } from "@/components/AdminPanel";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Menü Yönetimi | Konuma Gel",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminPanel />;
}
