// LSP module tests
import { describe, it, expect, beforeAll } from "vitest";
import {
  initParser,
  isParserInitialized,
  parse,
  parseAST,
  extractFunctions,
  extractTypes,
  extractTests,
  MoonBitLanguageService,
} from "./mod.ts";

// Dynamic import of parser
let parserModule: { parse_to_json: (s: string) => string; parse_to_json_with_errors: (s: string) => string };

beforeAll(async () => {
  // Load parser module
  const parserPath = new URL("../../assets/parser.js", import.meta.url).pathname;
  parserModule = await import(parserPath);
  initParser(parserModule);
});

describe("parser", () => {
  it("should initialize parser", () => {
    expect(isParserInitialized()).toBe(true);
  });

  it("should parse simple function", () => {
    const result = parse(`fn add(a: Int, b: Int) -> Int { a + b }`);

    console.log("AST:", JSON.stringify(result.ast, null, 2));

    expect(result.errors).toHaveLength(0);
    expect(result.ast).toHaveLength(1);
  });

  it("should extract functions", () => {
    const ast = parseAST(`
fn foo() -> Int { 1 }
fn bar(x: String) -> String { x }
`);

    const functions = extractFunctions(ast);
    expect(functions).toHaveLength(2);
    expect(functions[0].name).toBe("foo");
    expect(functions[1].name).toBe("bar");
  });

  it("should extract types", () => {
    const ast = parseAST(`
struct Point { x: Int, y: Int }
enum Color { Red, Green, Blue }
`);

    const types = extractTypes(ast);
    expect(types).toHaveLength(2);
    expect(types[0].name).toBe("Point");
    expect(types[1].name).toBe("Color");
  });

  it("should extract tests", () => {
    const ast = parseAST(`
test "addition" { @test.eq(1 + 1, 2) }
test "subtraction" { @test.eq(2 - 1, 1) }
`);

    const tests = extractTests(ast);
    expect(tests).toHaveLength(2);
    expect(tests[0].name).toBe("addition");
    expect(tests[1].name).toBe("subtraction");
  });

  it("should report parse errors", () => {
    const result = parse(`fn broken(`);

    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe("MoonBitLanguageService", () => {
  it("should provide symbols", async () => {
    const service = new MoonBitLanguageService();

    await service.openDocument("test.mbt", `
fn add(a: Int, b: Int) -> Int { a + b }
struct Point { x: Int, y: Int }
test "my test" { () }
`);

    const symbols = service.getSymbols("test.mbt");
    expect(symbols.length).toBe(3);

    const functionSymbol = symbols.find(s => s.name === "add");
    expect(functionSymbol).toBeDefined();
    expect(functionSymbol?.kind).toBe("Function");

    const typeSymbol = symbols.find(s => s.name === "Point");
    expect(typeSymbol).toBeDefined();
    expect(typeSymbol?.kind).toBe("Type");

    const testSymbol = symbols.find(s => s.name === "my test");
    expect(testSymbol).toBeDefined();
    expect(testSymbol?.kind).toBe("Test");
  });

  // Skipped: moonbitlang/parser doesn't provide accurate location data
  // All nodes have location (1,1)-(1,1), so position-based lookup doesn't work
  it.skip("should provide hover info", async () => {
    const service = new MoonBitLanguageService();

    await service.openDocument("test.mbt", `fn add(a: Int, b: Int) -> Int { a + b }`);

    // Hover over function name
    const hover = service.getHover("test.mbt", { line: 0, character: 5 });

    expect(hover).toBeDefined();
    expect(hover?.contents).toContain("Function");
    expect(hover?.contents).toContain("add");
  });

  it("should provide completions", async () => {
    const service = new MoonBitLanguageService();

    await service.openDocument("test.mbt", `fn myFunc() -> Int { 1 }`);

    const completions = service.getCompletions("test.mbt", { line: 0, character: 0 });

    // Should include keywords
    expect(completions.some(c => c.label === "fn")).toBe(true);
    expect(completions.some(c => c.label === "struct")).toBe(true);

    // Should include document symbols
    expect(completions.some(c => c.label === "myFunc")).toBe(true);

    // Should include snippets
    expect(completions.some(c => c.kind === "Snippet")).toBe(true);
  });

  it("should provide diagnostics for parse errors", async () => {
    const service = new MoonBitLanguageService();

    const diagnostics = await service.openDocument("test.mbt", `fn broken(`);

    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].severity).toBe("Error");
    expect(diagnostics[0].source).toBe("moonbit-parser");
  });
});
