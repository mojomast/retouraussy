import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

suite('Extension manifest', () => {
  const manifestPath = path.resolve(__dirname, '../../../package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  test('declares Retoura commands', () => {
    const commands = manifest.contributes.commands.map((c: { command: string }) => c.command);
    for (const expected of [
      'retoura.addReturn',
      'retoura.openDashboard',
      'retoura.exportEvidencePacket',
      'retoura.markHandoff',
      'retoura.seedExample',
      'retoura.refresh'
    ]) {
      assert.ok(commands.includes(expected), `missing ${expected}`);
    }
  });

  test('uses VS Code extension form factor with local state friendly activation', () => {
    assert.strictEqual(manifest.main, './out/extension.js');
    assert.ok(manifest.activationEvents.includes('onView:retouraReturns'));
    assert.ok(manifest.contributes.views.retoura.some((v: { id: string }) => v.id === 'retouraReturns'));
  });
});
