import crypto from "node:crypto";

export type OperationType = "Embed" | "Extract" | "Analyze";

export interface OperationRecord {
  id: string;
  timestamp: string;
  type: OperationType;
  filename: string;
  mode: string;
  dimensions: string;
  payloadBytes: number | null;
  psnrDb: number | null;
  suitabilityScore: number | null;
  sha256: string | null;
  durationMs: number;
  status: "Success" | "Error";
}

export interface AggregateStats {
  totalOperations: number;
  embedCount: number;
  extractCount: number;
  analyzeCount: number;
  averageSuitability: number | null;
  meanPsnrDb: number | null;
}

const MAX_HISTORY = 100;
const operations: OperationRecord[] = [];

export function recordOperation(
  entry: Omit<OperationRecord, "id" | "timestamp">
): OperationRecord {
  const record: OperationRecord = {
    id: crypto.randomUUID().slice(0, 8).toUpperCase(),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  operations.unshift(record);
  if (operations.length > MAX_HISTORY) {
    operations.length = MAX_HISTORY;
  }
  return record;
}

export function getOperations(): OperationRecord[] {
  return [...operations];
}

export function clearOperations(): void {
  operations.length = 0;
}

export function getAggregateStats(): AggregateStats {
  let embedCount = 0;
  let extractCount = 0;
  let analyzeCount = 0;
  let suitabilitySum = 0;
  let suitabilityCount = 0;
  let psnrSum = 0;
  let psnrCount = 0;

  for (const op of operations) {
    if (op.type === "Embed") embedCount++;
    else if (op.type === "Extract") extractCount++;
    else if (op.type === "Analyze") analyzeCount++;

    if (op.suitabilityScore !== null) {
      suitabilitySum += op.suitabilityScore;
      suitabilityCount++;
    }
    if (op.psnrDb !== null) {
      psnrSum += op.psnrDb;
      psnrCount++;
    }
  }

  return {
    totalOperations: operations.length,
    embedCount,
    extractCount,
    analyzeCount,
    averageSuitability:
      suitabilityCount > 0
        ? Number((suitabilitySum / suitabilityCount).toFixed(1))
        : null,
    meanPsnrDb:
      psnrCount > 0 ? Number((psnrSum / psnrCount).toFixed(2)) : null,
  };
}
