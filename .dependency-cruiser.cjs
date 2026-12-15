/** 套件依賴方向（規格書 §16.2、CLAUDE.md §6） */
const pkg = (name) => `^packages/${name}/`;
module.exports = {
  forbidden: [
    {
      name: 'leaf-packages-no-internal-deps',
      comment: 'protocol、catalog、ui-tokens 不得依賴其他內部套件',
      severity: 'error',
      from: { path: '^packages/(protocol|catalog|ui-tokens)/' },
      to: { path: '^(packages|apps|tools)/', pathNot: '^packages/$1/' },
    },
    {
      name: 'game-rules-only-protocol-catalog',
      comment: 'game-rules 只能依賴 protocol、catalog',
      severity: 'error',
      from: { path: pkg('game-rules') },
      to: { path: '^(packages|apps|tools)/', pathNot: '^packages/(game-rules|protocol|catalog)/' },
    },
    {
      name: 'clients-no-game-rules',
      comment: '大螢幕與手機不得依賴規則引擎（客戶端不計算規則）',
      severity: 'error',
      from: { path: '^apps/(screen-client|mobile-controller)/' },
      to: { path: '^(packages/game-rules|apps/game-server)/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|node_modules)/' },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    preserveSymlinks: true,
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'types', 'default'],
    },
  },
};
