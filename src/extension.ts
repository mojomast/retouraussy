import * as vscode from 'vscode';
import {
  analyzeReturn,
  createEvidencePacketMarkdown,
  ReturnItem,
  suggestBatches,
  DropoffOption,
  RiskLevel
} from './domain';

const STORAGE_KEY = 'retoura.returnItems.v1';

class RetouraStore {
  constructor(private readonly state: vscode.Memento) {}

  getAll(): ReturnItem[] {
    return this.state.get<ReturnItem[]>(STORAGE_KEY, []);
  }

  async saveAll(items: ReturnItem[]): Promise<void> {
    await this.state.update(STORAGE_KEY, items);
  }

  async upsert(item: ReturnItem): Promise<void> {
    const items = this.getAll();
    const idx = items.findIndex(i => i.id === item.id);
    if (idx >= 0) items[idx] = item;
    else items.push(item);
    await this.saveAll(items);
  }

  async remove(id: string): Promise<void> {
    await this.saveAll(this.getAll().filter(i => i.id !== id));
  }
}

class ReturnTreeItem extends vscode.TreeItem {
  constructor(public readonly item: ReturnItem) {
    const analysis = analyzeReturn(item);
    super(`${riskIcon(analysis.risk)} ${item.itemName}`, vscode.TreeItemCollapsibleState.None);
    this.id = item.id;
    this.description = `${analysis.classification.stage} • ${item.retailer}`;
    this.tooltip = `${analysis.classification.nextAction}\nRisk: ${analysis.risk}\nBlockers: ${analysis.classification.blockers.join('; ') || 'none'}`;
    this.contextValue = 'retouraReturnItem';
    this.command = { command: 'retoura.openDashboard', title: 'Open Retoura Dashboard' };
  }
}

class ReturnProvider implements vscode.TreeDataProvider<ReturnTreeItem> {
  private readonly emitter = new vscode.EventEmitter<ReturnTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(private readonly store: RetouraStore) {}

  refresh(): void {
    this.emitter.fire();
  }

  getTreeItem(element: ReturnTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): ReturnTreeItem[] {
    return this.store
      .getAll()
      .sort((a, b) => riskSort(b) - riskSort(a) || a.itemName.localeCompare(b.itemName))
      .map(item => new ReturnTreeItem(item));
  }
}

export function activate(context: vscode.ExtensionContext) {
  const store = new RetouraStore(context.globalState);
  const provider = new ReturnProvider(store);
  context.subscriptions.push(vscode.window.registerTreeDataProvider('retouraReturns', provider));

  context.subscriptions.push(
    vscode.commands.registerCommand('retoura.addReturn', async () => {
      const item = await promptForReturn();
      if (!item) return;
      await store.upsert(item);
      provider.refresh();
      void vscode.window.showInformationMessage(`Retoura added ${item.itemName}`);
    }),
    vscode.commands.registerCommand('retoura.openDashboard', () => openDashboard(context, store)),
    vscode.commands.registerCommand('retoura.refresh', () => provider.refresh()),
    vscode.commands.registerCommand('retoura.seedExample', async () => {
      await store.upsert(exampleReturn());
      provider.refresh();
      void vscode.window.showInformationMessage('Retoura seeded an example household return.');
    }),
    vscode.commands.registerCommand('retoura.exportEvidencePacket', async (treeItem?: ReturnTreeItem) => {
      const item = treeItem?.item ?? (await pickItem(store));
      if (!item) return;
      const doc = await vscode.workspace.openTextDocument({
        language: 'markdown',
        content: createEvidencePacketMarkdown(item)
      });
      await vscode.window.showTextDocument(doc, { preview: false });
    }),
    vscode.commands.registerCommand('retoura.markHandoff', async (treeItem?: ReturnTreeItem) => {
      const item = treeItem?.item ?? (await pickItem(store));
      if (!item) return;
      const tracking = await vscode.window.showInputBox({ prompt: 'Tracking number or receipt reference (optional)' });
      const today = new Date().toISOString().slice(0, 10);
      await store.upsert({
        ...item,
        handoffDate: today,
        evidence: { ...item.evidence, handoffReceipt: true, trackingNumber: tracking || item.evidence?.trackingNumber, timestampedNotes: true }
      });
      provider.refresh();
      void vscode.window.showInformationMessage(`Marked ${item.itemName} handed off.`);
    })
  );
}

export function deactivate() {}

async function promptForReturn(): Promise<ReturnItem | undefined> {
  const retailer = await vscode.window.showInputBox({ prompt: 'Retailer', ignoreFocusOut: true });
  if (!retailer) return undefined;
  const itemName = await vscode.window.showInputBox({ prompt: 'Item name', ignoreFocusOut: true });
  if (!itemName) return undefined;
  const priceRaw = await vscode.window.showInputBox({ prompt: 'Expected refund amount', value: '0', ignoreFocusOut: true });
  const deadline = await vscode.window.showInputBox({ prompt: 'Return deadline (YYYY-MM-DD, optional)', ignoreFocusOut: true });
  const carrier = await vscode.window.showQuickPick(['UPS', 'USPS', 'FedEx', 'Retailer store', 'Other'], { title: 'Carrier / handoff channel' });
  const packaging = await vscode.window.showQuickPick(['original', 'substitute', 'none', 'damaged'], { title: 'Packaging status' });
  const labelType = await vscode.window.showQuickPick(['qr', 'prepaid_label', 'printer_label', 'store_code', 'none'], { title: 'Authorization / label type' });
  return {
    id: `ret-${Date.now()}`,
    retailer,
    itemName,
    price: Number(priceRaw) || 0,
    expectedRefundAmount: Number(priceRaw) || 0,
    deadline: deadline || undefined,
    carrier: carrier === 'Other' ? undefined : carrier,
    packagingStatus: packaging as ReturnItem['packagingStatus'],
    labelType: labelType as ReturnItem['labelType'],
    authorized: labelType !== 'none',
    accessoriesRequired: [],
    accessoriesPresent: [],
    evidence: { authorizationProof: labelType !== 'none', barcodeOrQrScreenshot: labelType === 'qr' }
  };
}

async function pickItem(store: RetouraStore): Promise<ReturnItem | undefined> {
  const picks = store.getAll().map(item => ({ label: item.itemName, description: item.retailer, item }));
  const chosen = await vscode.window.showQuickPick(picks, { title: 'Choose a return' });
  return chosen?.item;
}

function openDashboard(context: vscode.ExtensionContext, store: RetouraStore): void {
  const panel = vscode.window.createWebviewPanel('retouraDashboard', 'Retoura Reverse Logistics Dashboard', vscode.ViewColumn.One, {
    enableScripts: false,
    localResourceRoots: [context.extensionUri]
  });
  panel.webview.html = renderDashboard(store.getAll());
}

function renderDashboard(items: ReturnItem[]): string {
  const analyses = items.map(item => analyzeReturn(item));
  const options: DropoffOption[] = [
    { id: 'ups-counter', carrier: 'UPS', locationName: 'UPS staffed counter', acceptsQr: true, acceptsPrinterLabel: true, acceptsBulky: true },
    { id: 'usps-counter', carrier: 'USPS', locationName: 'USPS counter', acceptsQr: false, acceptsPrinterLabel: true, acceptsBulky: true },
    { id: 'fedex-counter', carrier: 'FedEx', locationName: 'FedEx counter', acceptsQr: true, acceptsPrinterLabel: true, acceptsBulky: true }
  ];
  const batches = suggestBatches(items, options);
  return `<!doctype html>
<html><head><meta charset="UTF-8"><style>
body{font-family:var(--vscode-font-family);padding:18px;color:var(--vscode-foreground);background:var(--vscode-editor-background)}
.card{border:1px solid var(--vscode-panel-border);border-radius:8px;padding:12px;margin:12px 0;background:var(--vscode-sideBar-background)}
.high{border-left:6px solid #e5534b}.medium{border-left:6px solid #e5b84b}.low{border-left:6px solid #45a675}
small{color:var(--vscode-descriptionForeground)} code{background:var(--vscode-textCodeBlock-background);padding:1px 4px;border-radius:3px}
</style></head><body>
<h1>Retoura</h1><p>Local-first reverse-logistics workbench for household returns. Data is stored in VS Code globalState on this machine.</p>
<h2>Active return flow cards</h2>
${analyses.length === 0 ? '<p>No returns yet. Run “Retoura: Add Return” or “Retoura: Seed Example Return”.</p>' : analyses.map(a => `<section class="card ${a.risk}">
<h3>${escapeHtml(a.item.itemName)} <small>${escapeHtml(a.item.retailer)}</small></h3>
<p><b>Stage:</b> <code>${a.classification.stage}</code> &nbsp; <b>Risk:</b> ${a.risk}</p>
<p><b>Next action:</b> ${escapeHtml(a.classification.nextAction)}</p>
<p><b>Packaging:</b> ${a.packaging.score}/100 ${a.packaging.ready ? 'ready' : 'blocked'}</p>
<p><b>Evidence:</b> ${a.evidence.score}/100 ${a.evidence.disputeReady ? 'dispute-ready' : 'needs more proof'}</p>
<p><b>Refund:</b> ${a.refund.risk}${a.refund.expectedEscalationDate ? ` • escalate ${a.refund.expectedEscalationDate}` : ''}</p>
${list('Blockers', a.classification.blockers.concat(a.packaging.blockers))}
${list('Warnings', a.packaging.warnings.concat(a.refund.reasons))}
</section>`).join('')}
<h2>Batching suggestions</h2>
${batches.length === 0 ? '<p>No compatible drop-off batches yet. Add authorized returns with labels/carriers.</p>' : batches.map(b => `<section class="card ${b.urgency}"><b>${escapeHtml(b.locationName)}</b> (${escapeHtml(b.carrier)}) — ${b.itemIds.length} item(s)<p>${escapeHtml(b.rationale)}</p>${list('Warnings', b.warnings)}</section>`).join('')}
</body></html>`;
}

function list(title: string, values: string[]): string {
  const uniq = [...new Set(values.filter(Boolean))];
  if (uniq.length === 0) return '';
  return `<p><b>${title}</b></p><ul>${uniq.map(v => `<li>${escapeHtml(v)}</li>`).join('')}</ul>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}

function riskIcon(risk: RiskLevel): string {
  return risk === 'high' ? '🔴' : risk === 'medium' ? '🟡' : '🟢';
}

function riskSort(item: ReturnItem): number {
  const risk = analyzeReturn(item).risk;
  return risk === 'high' ? 3 : risk === 'medium' ? 2 : 1;
}

function exampleReturn(): ReturnItem {
  const today = new Date();
  const deadline = new Date(today);
  deadline.setDate(today.getDate() + 4);
  return {
    id: 'example-sneakers',
    retailer: 'Example Outfitters',
    itemName: 'Too-small sneakers',
    category: 'shoes',
    price: 89,
    expectedRefundAmount: 89,
    returnReason: 'wrong size',
    authorized: true,
    rmaNumber: 'RMA-EXAMPLE-42',
    deadline: deadline.toISOString().slice(0, 10),
    labelType: 'qr',
    carrier: 'UPS',
    dropoffLocation: 'UPS staffed counter',
    packagingStatus: 'substitute',
    accessoriesRequired: ['left shoe', 'right shoe'],
    accessoriesPresent: ['left shoe', 'right shoe'],
    tagsAttached: true,
    refundEtaDays: 7,
    evidence: { itemConditionPhoto: true, authorizationProof: true, barcodeOrQrScreenshot: true }
  };
}
