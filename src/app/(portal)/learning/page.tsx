import { ParkedFeature } from "@/components/ui/parked-feature";

export const metadata = { title: "Learning Stories" };

export default function LearningPage() {
  return (
    <ParkedFeature
      title="Learning Stories is paused"
      description="Learning Stories has been switched off for now. Existing stories, photos and records are kept safely and will be available again when the feature returns."
    />
  );
}
