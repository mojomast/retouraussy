import * as assert from 'assert';
import {
  analyzePackagingReadiness,
  analyzeRefundRisk,
  analyzeReturn,
  classifyReturnStage,
  createEvidencePacketMarkdown,
  ReturnItem,
  scoreEvidencePacket,
  suggestBatches
} from '../domain';

const NOW = new Date('2026-05-01T12:00:00Z');

function baseReturn(overrides: Partial<ReturnItem> = {}): ReturnItem {
  return {
    id: 'r1',
    retailer: 'ShopCo',
    itemName: 'Jacket',
    price: 120,
    expectedRefundAmount: 120,
    authorized: true,
    rmaNumber: 'RMA-1',
    deadline: '2026-05-10',
    labelExpiration: '2026-05-09',
    carrier: 'UPS',
    labelType: 'qr',
    packagingStatus: 'original',
    accessoriesRequired: ['belt'],
    accessoriesPresent: ['belt'],
    tagsAttached: true,
    evidence: {
      itemConditionPhoto: true,
      packedParcelPhoto: true,
      authorizationProof: true,
      barcodeOrQrScreenshot: true
    },
    ...overrides
  };
}

suite('Retoura domain model', () => {
  test('classifies RMA pipeline stage and next blocker', () => {
    const unauthorized = baseReturn({ authorized: false, rmaNumber: undefined, labelType: 'none' });
    const classified = classifyReturnStage(unauthorized);
    assert.strictEqual(classified.stage, 'authorize');
    assert.ok(classified.blockers.some(b => b.includes('not authorized')));

    const ready = classifyReturnStage(baseReturn());
    assert.strictEqual(ready.stage, 'hand_off');
    assert.match(ready.nextAction, /Hand off/);
  });

  test('detects packaging readiness blockers and conservative hazmat warnings', () => {
    const readiness = analyzePackagingReadiness(baseReturn({
      packagingStatus: 'none',
      accessoriesRequired: ['charger', 'manual'],
      accessoriesPresent: ['manual'],
      labelType: 'printer_label',
      printerAccess: false,
      hazmatFlags: ['lithium battery']
    }));
    assert.strictEqual(readiness.ready, false);
    assert.ok(readiness.blockers.some(b => b.includes('No usable package')));
    assert.ok(readiness.blockers.some(b => b.includes('charger')));
    assert.ok(readiness.blockers.some(b => b.includes('Printer label')));
    assert.ok(readiness.warnings.some(w => w.includes('Hazardous')));
  });

  test('scores custody evidence packet and dispute readiness', () => {
    const weak = scoreEvidencePacket(baseReturn({ evidence: { authorizationProof: true } }));
    assert.ok(weak.score < 50);
    assert.strictEqual(weak.disputeReady, false);
    assert.ok(weak.missing.includes('handoff receipt or tracking number'));

    const strong = scoreEvidencePacket(baseReturn({
      handoffDate: '2026-05-02',
      firstScanDate: '2026-05-03',
      evidence: {
        itemConditionPhoto: true,
        packedParcelPhoto: true,
        authorizationProof: true,
        barcodeOrQrScreenshot: true,
        handoffReceipt: true,
        trackingNumber: '1Z999',
        firstCarrierScan: true,
        timestampedNotes: true
      }
    }));
    assert.strictEqual(strong.score, 100);
    assert.strictEqual(strong.disputeReady, true);
  });

  test('calculates refund reconciliation risk and escalation date', () => {
    const late = analyzeRefundRisk(baseReturn({
      handoffDate: '2026-04-15',
      firstScanDate: '2026-04-16',
      refundEtaDays: 7,
      actualRefundAmount: 80,
      evidence: { authorizationProof: true }
    }), NOW);
    assert.strictEqual(late.risk, 'high');
    assert.strictEqual(late.expectedEscalationDate, '2026-04-26');
    assert.strictEqual(late.discrepancyAmount, 40);
    assert.ok(late.reasons.some(r => r.includes('below expected')));
  });

  test('suggests safe batches without incompatible carriers or expired labels', () => {
    const items = [
      baseReturn({ id: 'ups-ready', carrier: 'UPS', deadline: '2026-05-05' }),
      baseReturn({ id: 'fedex-ready', carrier: 'FedEx', deadline: '2026-05-05' }),
      baseReturn({ id: 'expired', carrier: 'UPS', deadline: '2026-04-01' })
    ];
    const batches = suggestBatches(items, [
      { id: 'ups', carrier: 'UPS', locationName: 'UPS Store', acceptsQr: true, acceptsBulky: true },
      { id: 'fedex', carrier: 'FedEx', locationName: 'FedEx Office', acceptsQr: true, acceptsBulky: true }
    ], NOW);
    const ups = batches.find(b => b.carrier === 'UPS');
    assert.deepStrictEqual(ups?.itemIds, ['ups-ready']);
    assert.ok(!ups?.itemIds.includes('expired'));
    assert.ok(!ups?.itemIds.includes('fedex-ready'));
  });

  test('combines stage, readiness, evidence, deadline, and refund risks', () => {
    const analysis = analyzeReturn(baseReturn({ deadline: '2026-05-02', evidence: { authorizationProof: true } }), NOW);
    assert.strictEqual(analysis.deadlineRisk, 'high');
    assert.strictEqual(analysis.risk, 'high');
    assert.ok(analysis.evidence.score < 50);
  });

  test('exports a markdown evidence packet', () => {
    const md = createEvidencePacketMarkdown(baseReturn({ actualRefundAmount: 100 }));
    assert.match(md, /Retoura evidence packet: Jacket/);
    assert.match(md, /Expected refund: \$120\.00/);
    assert.match(md, /Actual refund: \$100\.00/);
  });
});
