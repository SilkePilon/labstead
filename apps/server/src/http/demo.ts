const closed =
  /^(login|access\.(save|invite|agent|remove|password|forget|code|expect|answer)|plugins\.(add|upload|accept|decline|remove)|connections|discovery\.scan|imports|push|settings\.apply)(\.|$)/;

export const demoBlocks = (name: string) => closed.test(name);
