# Retoura

Retoura is a TypeScript VS Code extension that turns household online returns into a local reverse-logistics pipeline. It is not a retailer integration, email scraper, carrier API client, or legal/shipping advisor. It stores manually entered return records locally in VS Code `ExtensionContext.globalState` and helps you reason about readiness, custody proof, batching, and refund follow-up.

## What it does

Retoura implements four focused instruments from the tournament spec:

1. **Return stage pipeline / RMA status classifier** — classifies each return from authorization through packaging, label readiness, handoff, carrier scan, refund reconciliation, and close.
2. **Packaging readiness and blocker detection** — flags missing boxes, damaged packaging, missing accessories, printer-label issues, bulky/fragile concerns, and conservative hazmat warnings.
3. **Carrier handoff custody proof checklist** — scores evidence packets with condition photos, packed parcel photos, authorization proof, QR/label screenshots, receipt/tracking proof, first scan, and timestamp notes.
4. **Refund reconciliation and batching suggestions** — computes late/partial refund escalation risk and suggests compatible carrier/location batches without mixing incompatible or expired returns.

## VS Code features

- Activity bar container: **Retoura**
- Tree view: **Return Pipeline**
- Webview dashboard with flow cards, blockers, risk levels, evidence scores, refund escalation dates, and drop-off batching suggestions
- Markdown evidence-packet export for dispute records
- Local state only; no network calls or retailer credentials

## Commands

Open the Command Palette and run:

- `Retoura: Add Return` — create a manual return flow card.
- `Retoura: Open Dashboard` — view pipeline, blockers, evidence, refund, and batching summary.
- `Retoura: Export Evidence Packet` — open a Markdown custody/refund packet for a selected return.
- `Retoura: Mark Handoff Complete` — record handoff date and optional tracking/receipt reference.
- `Retoura: Seed Example Return` — add a sample return for exploration.
- `Retoura: Refresh Returns` — refresh the tree view.

## Example workflow

1. Run `Retoura: Add Return`.
2. Enter retailer, item, refund amount, deadline, carrier, packaging status, and label type.
3. Open the dashboard.
4. Retoura will show the current stage, next action, packaging blockers, evidence gaps, deadline/refund risk, and compatible batch options.
5. At the carrier/store counter, use `Retoura: Mark Handoff Complete` and keep receipt/tracking details.
6. If the refund is late or partial, export the evidence packet and use it as a local checklist for escalation.

## Development

```bash
npm install
npm run compile
npm test
```

`npm test` compiles the extension and runs pure Mocha tests over the compiled domain and manifest tests. It does not launch a real Electron/VS Code test host.

## Project layout

- `src/domain.ts` — pure deterministic Retoura model and analyzers.
- `src/extension.ts` — thin VS Code wrapper: commands, tree view, dashboard, and Memento-backed local storage.
- `src/test/domain.test.ts` — domain logic tests.
- `src/test/suite/extension.test.ts` — package/command/view metadata tests.
- `resources/retoura.svg` — activity bar icon.

## Safety and privacy notes

- Retoura is local-first and stores data in VS Code global state on the current machine.
- It does not connect to retailer accounts, email inboxes, shipping carriers, or cloud services.
- Hazardous-material, lithium battery, liquid, sharp, fragile, bulky, and carrier-policy flags are conservative reminders only. Always verify retailer and carrier rules directly before shipping or transporting restricted goods.
- Evidence packets are generated from user-supplied facts and are not legal advice.
