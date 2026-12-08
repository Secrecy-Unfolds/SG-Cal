import RelationOrgPage from "@/components/relations/RelationOrgPage";

export default function GovernmentRelationPage({ params }: { params: { id: string } }) {
  return <RelationOrgPage kind="government" idParam={params.id} />;
}
