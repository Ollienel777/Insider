import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DrillPrintScreen } from "@/components/drill/drill-print";
import { findBuilding } from "@/lib/building";

// The printable drill plan (issue #34, SPEC §2 beat 7). Like the Drill screen,
// the building's CoStar record comes with the page and the floor is loaded,
// and the drill run, in the browser (SPEC §4.5).
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const building = await findBuilding(id);
  return { title: building ? `Drill plan · ${building.name}` : "Drill plan" };
}

export default async function DrillPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const building = await findBuilding(id);
  if (!building) notFound();
  return <DrillPrintScreen building={building} heistMode={process.env.HEIST_MODE} />;
}
