export type ReturnStage =
  | 'decide'
  | 'authorize'
  | 'gather_components'
  | 'pack'
  | 'label_ready'
  | 'hand_off'
  | 'verify_scan'
  | 'reconcile_refund'
  | 'closed';

export type RiskLevel = 'low' | 'medium' | 'high';
export type PackagingStatus = 'original' | 'substitute' | 'none' | 'damaged';
export type LabelType = 'qr' | 'prepaid_label' | 'printer_label' | 'store_code' | 'none';

export interface EvidencePacket {
  itemConditionPhoto?: boolean;
  packedParcelPhoto?: boolean;
  authorizationProof?: boolean;
  barcodeOrQrScreenshot?: boolean;
  handoffReceipt?: boolean;
  trackingNumber?: string;
  firstCarrierScan?: boolean;
  timestampedNotes?: boolean;
}

export interface ReturnItem {
  id: string;
  retailer: string;
  itemName: string;
  category?: string;
  price: number;
  purchaseDate?: string;
  returnReason?: string;
  householdOwner?: string;
  desiredOutcome?: 'refund' | 'exchange' | 'store_credit' | 'donate' | 'repair';
  authorized?: boolean;
  rmaNumber?: string;
  deadline?: string;
  labelExpiration?: string;
  carrier?: string;
  dropoffLocation?: string;
  labelType?: LabelType;
  receiptRequired?: boolean;
  packagingStatus?: PackagingStatus;
  accessoriesRequired?: string[];
  accessoriesPresent?: string[];
  tagsAttached?: boolean;
  printerAccess?: boolean;
  hazmatFlags?: string[];
  bulky?: boolean;
  fragile?: boolean;
  handoffDate?: string;
  firstScanDate?: string;
  retailerReceivedDate?: string;
  expectedRefundAmount?: number;
  actualRefundAmount?: number;
  refundIssuedDate?: string;
  refundEtaDays?: number;
  escalationDate?: string;
  evidence?: EvidencePacket;
  closed?: boolean;
}

export interface StageClassification {
  stage: ReturnStage;
  nextAction: string;
  blockers: string[];
  stageComplete: ReturnStage[];
}

export interface PackagingReadiness {
  ready: boolean;
  score: number;
  blockers: string[];
  warnings: string[];
}

export interface EvidenceScore {
  score: number;
  missing: string[];
  strengths: string[];
  disputeReady: boolean;
}

export interface RefundRisk {
  risk: RiskLevel;
  reasons: string[];
  expectedEscalationDate?: string;
  discrepancyAmount: number;
}

export interface FlowAnalysis {
  item: ReturnItem;
  classification: StageClassification;
  packaging: PackagingReadiness;
  evidence: EvidenceScore;
  refund: RefundRisk;
  risk: RiskLevel;
  deadlineRisk: RiskLevel;
  carrierMismatchRisk: RiskLevel;
}

export interface DropoffOption {
  id: string;
  carrier: string;
  locationName: string;
  acceptsQr?: boolean;
  acceptsPrinterLabel?: boolean;
  acceptsBulky?: boolean;
  hoursNote?: string;
  compatibleItemIds?: string[];
}

export interface BatchSuggestion {
  carrier: string;
  locationName: string;
  itemIds: string[];
  urgency: RiskLevel;
  warnings: string[];
  rationale: string;
}

const STAGES: ReturnStage[] = [
  'decide',
  'authorize',
  'gather_components',
  'pack',
  'label_ready',
  'hand_off',
  'verify_scan',
  'reconcile_refund',
  'closed'
];

export function daysUntil(dateIso: string, now: Date = new Date()): number {
  const target = new Date(`${dateIso}T23:59:59Z`).getTime();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).getTime();
  return Math.ceil((target - today) / 86_400_000);
}

export function classifyReturnStage(item: ReturnItem): StageClassification {
  const blockers: string[] = [];
  let stage: ReturnStage = 'decide';
  let nextAction = 'Decide whether the refund or exchange is worth the effort.';

  if (!item.authorized && !item.rmaNumber) {
    stage = 'authorize';
    nextAction = 'Request or record retailer authorization, RMA, QR code, or label.';
    blockers.push('Return is not authorized yet.');
  } else {
    const packaging = analyzePackagingReadiness(item);
    if (!packaging.ready) {
      stage = 'gather_components';
      nextAction = packaging.blockers[0] ?? 'Gather missing return components.';
      blockers.push(...packaging.blockers);
    } else if (!item.evidence?.packedParcelPhoto) {
      stage = 'pack';
      nextAction = 'Pack the item and photograph the packed parcel.';
      blockers.push('Packed parcel photo is missing.');
    } else if (!hasUsableLabel(item)) {
      stage = 'label_ready';
      nextAction = 'Make the QR code, store code, or shipping label available before leaving.';
      blockers.push('No usable QR code, store code, or return label is recorded.');
    } else if (!item.handoffDate) {
      stage = 'hand_off';
      nextAction = 'Hand off at a compatible carrier/location and capture receipt or tracking proof.';
    } else if (!item.firstScanDate) {
      stage = 'verify_scan';
      nextAction = 'Check for first carrier scan or add tracking confirmation.';
      if (!item.evidence?.handoffReceipt && !item.evidence?.trackingNumber) {
        blockers.push('Handoff occurred without receipt or tracking proof.');
      }
    } else if (!item.refundIssuedDate && item.actualRefundAmount === undefined) {
      stage = 'reconcile_refund';
      nextAction = 'Watch refund ETA and escalate if it becomes late or partial.';
    } else if (item.closed) {
      stage = 'closed';
      nextAction = 'Return is closed; keep the custody packet for records.';
    } else {
      stage = 'reconcile_refund';
      nextAction = 'Confirm final refund amount and close with notes.';
    }
  }

  return { stage, nextAction, blockers, stageComplete: STAGES.slice(0, STAGES.indexOf(stage)) };
}

export function analyzePackagingReadiness(item: ReturnItem): PackagingReadiness {
  const blockers: string[] = [];
  const warnings: string[] = [];
  let score = 100;

  if (!item.packagingStatus || item.packagingStatus === 'none') {
    blockers.push('No usable package or box is recorded.');
    score -= 35;
  } else if (item.packagingStatus === 'damaged') {
    blockers.push('Packaging is damaged; choose a safe substitute before handoff.');
    score -= 30;
  } else if (item.packagingStatus === 'substitute') {
    warnings.push('Using substitute packaging; photograph packed condition.');
    score -= 5;
  }

  const required = item.accessoriesRequired ?? [];
  const present = new Set(item.accessoriesPresent ?? []);
  for (const accessory of required) {
    if (!present.has(accessory)) {
      blockers.push(`Missing required accessory: ${accessory}.`);
      score -= 15;
    }
  }

  if (item.tagsAttached === false) {
    warnings.push('Tags are not attached; retailer may reject or reduce refund.');
    score -= 10;
  }
  if (item.labelType === 'printer_label' && !item.printerAccess) {
    blockers.push('Printer label is required but printer access is not available.');
    score -= 25;
  }
  if ((item.hazmatFlags ?? []).length > 0) {
    warnings.push('Hazardous/restricted flag present; verify retailer and carrier rules before transport.');
    score -= 15;
  }
  if (item.fragile) {
    warnings.push('Fragile item; add cushioning and photograph packed state.');
    score -= 5;
  }
  if (item.bulky) {
    warnings.push('Bulky return; avoid lockers/drop boxes unless confirmed compatible.');
    score -= 5;
  }

  score = Math.max(0, Math.min(100, score));
  return { ready: blockers.length === 0, score, blockers, warnings };
}

export function scoreEvidencePacket(item: ReturnItem): EvidenceScore {
  const e = item.evidence ?? {};
  const checks: Array<[string, boolean, string]> = [
    ['item condition photo', !!e.itemConditionPhoto, 'Documents pre-pack condition'],
    ['packed parcel photo', !!e.packedParcelPhoto, 'Documents packaging and contents'],
    ['authorization/RMA proof', !!(e.authorizationProof || item.rmaNumber), 'Links parcel to retailer authorization'],
    ['barcode or QR screenshot', !!e.barcodeOrQrScreenshot || item.labelType === 'prepaid_label', 'Preserves label/QR state before handoff'],
    ['handoff receipt or tracking number', !!(e.handoffReceipt || e.trackingNumber), 'Shows custody transfer'],
    ['first carrier scan', !!(e.firstCarrierScan || item.firstScanDate), 'Shows carrier movement'],
    ['timestamped notes', !!e.timestampedNotes || !!item.handoffDate, 'Anchors timeline for disputes']
  ];
  const missing: string[] = [];
  const strengths: string[] = [];
  let points = 0;
  for (const [name, ok, strength] of checks) {
    if (ok) {
      points += 1;
      strengths.push(strength);
    } else {
      missing.push(name);
    }
  }
  const score = Math.round((points / checks.length) * 100);
  const coreReady = !!e.itemConditionPhoto && !!(e.packedParcelPhoto) && !!(e.authorizationProof || item.rmaNumber) && !!(e.handoffReceipt || e.trackingNumber);
  return { score, missing, strengths, disputeReady: coreReady && score >= 60 };
}

export function analyzeRefundRisk(item: ReturnItem, now: Date = new Date()): RefundRisk {
  const reasons: string[] = [];
  const expected = item.expectedRefundAmount ?? item.price;
  const actual = item.actualRefundAmount;
  let discrepancyAmount = actual === undefined ? 0 : Math.max(0, expected - actual);
  let risk: RiskLevel = 'low';

  const baseDate = item.firstScanDate ?? item.retailerReceivedDate ?? item.handoffDate;
  const etaDays = item.refundEtaDays ?? 7;
  const expectedEscalationDate = item.escalationDate ?? (baseDate ? addDays(baseDate, etaDays + 3) : undefined);

  if (!baseDate && (item.handoffDate || classifyReturnStage(item).stage === 'reconcile_refund')) {
    reasons.push('Refund timeline has no first scan or received date.');
    risk = maxRisk(risk, 'medium');
  }
  if (expectedEscalationDate && daysUntil(expectedEscalationDate, now) < 0 && !item.refundIssuedDate) {
    reasons.push('Refund is past escalation date without an issued refund.');
    risk = maxRisk(risk, 'high');
  } else if (expectedEscalationDate && daysUntil(expectedEscalationDate, now) <= 2 && !item.refundIssuedDate) {
    reasons.push('Refund escalation date is approaching.');
    risk = maxRisk(risk, 'medium');
  }
  if (actual !== undefined && discrepancyAmount > 0.01) {
    reasons.push(`Actual refund is ${money(discrepancyAmount)} below expected.`);
    risk = maxRisk(risk, discrepancyAmount / Math.max(expected, 1) > 0.15 ? 'high' : 'medium');
  }
  if (!scoreEvidencePacket(item).disputeReady && risk !== 'low') {
    reasons.push('Evidence packet is not dispute-ready.');
    risk = maxRisk(risk, 'medium');
  }
  return { risk, reasons, expectedEscalationDate, discrepancyAmount };
}

export function analyzeReturn(item: ReturnItem, now: Date = new Date()): FlowAnalysis {
  const classification = classifyReturnStage(item);
  const packaging = analyzePackagingReadiness(item);
  const evidence = scoreEvidencePacket(item);
  const refund = analyzeRefundRisk(item, now);
  const deadlineRisk = analyzeDeadlineRisk(item, now);
  const carrierMismatchRisk = analyzeCarrierMismatchRisk(item);
  const componentRisks: RiskLevel[] = [
    deadlineRisk,
    carrierMismatchRisk,
    refund.risk,
    packaging.ready ? 'low' : 'medium',
    evidence.score < 40 ? 'medium' : 'low'
  ];
  const risk = componentRisks.reduce(maxRisk, 'low' as RiskLevel);
  return { item, classification, packaging, evidence, refund, risk, deadlineRisk, carrierMismatchRisk };
}

export function suggestBatches(items: ReturnItem[], options: DropoffOption[], now: Date = new Date()): BatchSuggestion[] {
  const active = items.filter(i => !i.closed && classifyReturnStage(i).stage !== 'closed' && hasUsableLabel(i));
  const suggestions: BatchSuggestion[] = [];
  for (const option of options) {
    const compatible = active.filter(item => isCompatible(item, option, now));
    if (compatible.length === 0) continue;
    const risks = compatible.map(i => analyzeDeadlineRisk(i, now));
    const urgency = risks.reduce(maxRisk, 'low' as RiskLevel);
    const warnings = compatible.flatMap(item => {
      const w: string[] = [];
      const buffer = minDaysToDeadline(item, now);
      if (buffer <= 2) w.push(`${item.itemName} has only ${buffer} day(s) of deadline buffer.`);
      if ((item.hazmatFlags ?? []).length > 0) w.push(`${item.itemName} has restricted-material flags; verify policy before batching.`);
      if (item.receiptRequired) w.push(`${item.itemName} requires a receipt; prefer staffed counter.`);
      return w;
    });
    suggestions.push({
      carrier: option.carrier,
      locationName: option.locationName,
      itemIds: compatible.map(i => i.id),
      urgency,
      warnings,
      rationale: `Compatible ${option.carrier} drop-off for ${compatible.length} return(s), sorted by deadline and custody needs.`
    });
  }
  return suggestions.sort((a, b) => riskRank(b.urgency) - riskRank(a.urgency) || b.itemIds.length - a.itemIds.length);
}

export function createEvidencePacketMarkdown(item: ReturnItem): string {
  const analysis = analyzeReturn(item);
  const lines = [
    `# Retoura evidence packet: ${item.itemName}`,
    `- Retailer: ${item.retailer}`,
    `- RMA: ${item.rmaNumber ?? 'not recorded'}`,
    `- Carrier: ${item.carrier ?? 'not recorded'}`,
    `- Stage: ${analysis.classification.stage}`,
    `- Evidence score: ${analysis.evidence.score}/100`,
    `- Dispute ready: ${analysis.evidence.disputeReady ? 'yes' : 'no'}`,
    `- Expected refund: ${money(item.expectedRefundAmount ?? item.price)}`,
    `- Actual refund: ${item.actualRefundAmount === undefined ? 'not recorded' : money(item.actualRefundAmount)}`,
    `- Escalation date: ${analysis.refund.expectedEscalationDate ?? 'not calculated'}`,
    '',
    '## Missing evidence',
    ...(analysis.evidence.missing.length ? analysis.evidence.missing.map(m => `- ${m}`) : ['- none']),
    '',
    '## Blockers',
    ...(analysis.classification.blockers.length ? analysis.classification.blockers.map(b => `- ${b}`) : ['- none'])
  ];
  return lines.join('\n');
}

function hasUsableLabel(item: ReturnItem): boolean {
  return !!item.rmaNumber || !!item.authorized || (!!item.labelType && item.labelType !== 'none');
}

function analyzeDeadlineRisk(item: ReturnItem, now: Date): RiskLevel {
  const days = minDaysToDeadline(item, now);
  if (days === Number.POSITIVE_INFINITY) return 'low';
  if (days < 0) return 'high';
  if (days <= 2) return 'high';
  if (days <= 5) return 'medium';
  return 'low';
}

function analyzeCarrierMismatchRisk(item: ReturnItem): RiskLevel {
  if (!item.carrier) return 'low';
  if (item.dropoffLocation && !item.dropoffLocation.toLowerCase().includes(item.carrier.toLowerCase())) return 'medium';
  return 'low';
}

function minDaysToDeadline(item: ReturnItem, now: Date): number {
  const dates = [item.deadline, item.labelExpiration].filter(Boolean) as string[];
  if (dates.length === 0) return Number.POSITIVE_INFINITY;
  return Math.min(...dates.map(d => daysUntil(d, now)));
}

function isCompatible(item: ReturnItem, option: DropoffOption, now: Date): boolean {
  if (item.carrier && item.carrier.toLowerCase() !== option.carrier.toLowerCase()) return false;
  if (option.compatibleItemIds && !option.compatibleItemIds.includes(item.id)) return false;
  if (item.labelType === 'qr' && option.acceptsQr === false) return false;
  if (item.labelType === 'printer_label' && option.acceptsPrinterLabel === false) return false;
  if (item.bulky && option.acceptsBulky === false) return false;
  if (minDaysToDeadline(item, now) < 0) return false;
  return true;
}

function maxRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return riskRank(a) >= riskRank(b) ? a : b;
}

function riskRank(r: RiskLevel): number {
  return r === 'high' ? 3 : r === 'medium' ? 2 : 1;
}

function addDays(dateIso: string, days: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}
