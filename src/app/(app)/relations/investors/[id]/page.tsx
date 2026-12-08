import RelationOrgPage from "@/components/relations/RelationOrgPage";

export default function InvestorRelationPage({ params }: { params: { id: string } }) {
  return <RelationOrgPage kind="investor" idParam={params.id} />;
}
