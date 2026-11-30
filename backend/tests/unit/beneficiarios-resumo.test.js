const { percentuaisInteiros } = require('../../src/services/beneficiarios');

test('percentuais inteiros somam 100 pelo maior resto; tudo zero continua zero', () => {
  expect(percentuaisInteiros([1, 1, 1])).toEqual([34, 33, 33]);
  expect(percentuaisInteiros([2, 1, 0])).toEqual([67, 33, 0]);
  expect(percentuaisInteiros([0, 0, 0])).toEqual([0, 0, 0]);
  expect(percentuaisInteiros([5, 0, 5]).reduce((a, b) => a + b)).toBe(100);
});
