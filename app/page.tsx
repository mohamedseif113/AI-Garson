import { Kiosk } from "@/components/Kiosk";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ table?: string }>;
}) {
  const params = await searchParams;
  const parsed = Number(params.table);
  const table = Number.isFinite(parsed) && parsed > 0 ? Math.min(40, Math.round(parsed)) : 4;
  return <Kiosk initialTable={table} />;
}
