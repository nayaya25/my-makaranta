module.exports = {
  moduleFileExtensions: ["js", "json", "ts", "tsx"],
  rootDir: ".",
  testRegex: "(src|prisma)/.*\\.spec\\.ts$",
  transform: { "^.+\\.(t|j)sx?$": ["ts-jest", { tsconfig: "tsconfig.json" }] },
  testEnvironment: "node",
  maxWorkers: 1, // files share one database, and some jobs process every school in it
  testTimeout: 20_000, // PDF rendering and bcrypt are slow on busy runners
};
