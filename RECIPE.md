# VS Code Extension Build Recipe

## Step 1: Scaffold
```bash
cp -r ~/builds/templates/vscode-ext/* ~/builds/<NAME>/
cd ~/builds/<NAME>
# Replace retoura and Reverse logistics for household online returns in package.json, src/extension.ts
```

## Step 2: Implementation
- Implement commands in `src/extension.ts`
- Add tests in `src/test/suite/extension.test.ts`
- Update `package.json` `contributes.commands` for each command

## Step 3: Tests
- Use `@vscode/test-electron` and `mocha`
- `npm test` runs the test suite
- Aim for 3+ tests

## Step 4: Build & Verify
```bash
npm install
npm run compile
npm test
```

## Step 5: README
- Document commands, settings, installation from VSIX
