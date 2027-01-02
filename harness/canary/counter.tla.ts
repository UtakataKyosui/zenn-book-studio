// わざと性質を破るモデル。TLA-ts が違反を見つけられることを確かめます（harness/tla-ts-check.mjs）。
let count = 0;

export const increment = () => {
  count += 1;
};

export const small = () => count < 3;
