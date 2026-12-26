"use server";

import { requireAdmin } from "@/lib/auth";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { addAnnotation, removeAnnotation, saveReadingProgress, type Annotation } from "@/lib/admin/reading";

export async function saveReadingProgressAction(referenceId: number, contentHash: string, progress: number) {
  const epoch = currentDataEpoch();
  await requireAdmin();
  return !dataWriteRejection(epoch) && saveReadingProgress(referenceId, contentHash, progress);
}

export async function addAnnotationAction(referenceId: number, annotation: Omit<Annotation, "id">) {
  const epoch = currentDataEpoch();
  await requireAdmin();
  return dataWriteRejection(epoch) ? null : addAnnotation(referenceId, annotation);
}

export async function removeAnnotationAction(referenceId: number, id: number) {
  const epoch = currentDataEpoch();
  await requireAdmin();
  return !dataWriteRejection(epoch) && removeAnnotation(referenceId, id);
}
